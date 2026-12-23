// Online matches without a server of our own. One player's browser hosts: it runs the match,
// gathers everyone's commands and sends out the full list for each tick. Every other browser
// runs the same tick with the same list, so only commands cross the network. The host also
// sends a checksum now and then, and a guest that has drifted asks for the whole state.
//
// Nothing here knows how messages travel. peer.ts connects the links.

import { BUILDABLE, RESOURCES, SOLDIERS, SPELLS, UPGRADES } from '../sim/balance';
import { botCommands, type Skill } from '../sim/bot';
import { createGame, step, type Command, type GameState } from '../sim/game';
import { NODES, type Team } from '../sim/map';

export interface Link {
  send(text: string): void;
  close(): void;
  onMessage: (text: string) => void;
  onClose: () => void;
}

export const SEAT_TEAMS: Team[] = ['good', 'good', 'evil', 'evil'];
export interface Lobby {
  code: string;
  seats: Array<{ name: string; here: boolean } | null>;
  /** Computer players take the empty seats. */
  fill: boolean;
  skill: Skill;
  playing: boolean;
}
export interface Match { state: GameState; me: number; names: string[] }

type ToHost =
  | { t: 'hello'; name: string; token: string }
  | { t: 'seat'; seat: number }
  | { t: 'cmd'; list: unknown[] }
  | { t: 'resync' }
  | { t: 'ping' };
type ToGuest =
  | { t: 'lobby'; lobby: Lobby; you: number }
  | { t: 'start'; state: GameState; me: number; names: string[] }
  | { t: 'state'; state: GameState }
  | { t: 'tick'; n: number; c: Command[] }
  | { t: 'sum'; n: number; h: number }
  | { t: 'no'; why: string };

const CHECK_EVERY = 40; // ticks
const MAX_COMMANDS = 20; // from one guest for one tick
const MAX_TEXT = 20_000; // characters in one message from a guest

export const cleanName = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} ._'-]/gu, '').trim().slice(0, 16) || 'Player';

/** Guests can send anything, so rebuild each command from checked parts. */
export function cleanCommand(raw: unknown, player: number): Command | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const c = raw as Record<string, unknown>;
  const num = (k: string) => (typeof c[k] === 'number' && Number.isFinite(c[k]) ? (c[k] as number) : null);
  const one = <T extends string>(k: string, list: readonly T[]) => list.find((v) => v === c[k]) ?? null;
  const [x, z] = [num('x'), num('z')];
  switch (c.type) {
    case 'stop': case 'recall': case 'trainWorker': return { player, type: c.type };
    case 'move': return x === null || z === null ? null : { player, type: 'move', x, z };
    case 'attack': { const target = num('target'); return target === null ? null : { player, type: 'attack', target }; }
    case 'gather': { const node = num('node'); return node === null || !Number.isInteger(node) || !NODES[node] ? null : { player, type: 'gather', node }; }
    case 'assignWorker': { const job = one('job', RESOURCES); return job && { player, type: 'assignWorker', job }; }
    case 'build': { const kind = one('kind', BUILDABLE); return !kind || x === null || z === null ? null : { player, type: 'build', kind, x, z }; }
    case 'upgrade': { const kind = one('kind', Object.keys(UPGRADES) as Array<keyof typeof UPGRADES>); return kind && { player, type: 'upgrade', kind }; }
    case 'learn': { const spell = one('spell', Object.keys(SPELLS) as Array<keyof typeof SPELLS>); return spell && { player, type: 'learn', spell }; }
    case 'cast': { const spell = one('spell', Object.keys(SPELLS) as Array<keyof typeof SPELLS>); return !spell || x === null || z === null ? null : { player, type: 'cast', spell, x, z }; }
  }
  const building = num('building');
  if (building === null) return null;
  const unit = one('unit', Object.keys(SOLDIERS) as Array<keyof typeof SOLDIERS>);
  if (c.type === 'train') return unit && { player, type: 'train', building, unit };
  if (c.type === 'repeat') return { player, type: 'repeat', building, unit };
  if (c.type === 'setLane') { const lane = one('lane', ['top', 'bottom'] as const); return lane && { player, type: 'setLane', building, lane }; }
  return null;
}

/** A short number that differs when two copies of a match have drifted apart. */
export function checksum(s: GameState): number {
  let h = 2166136261;
  const add = (v: number) => { h = Math.imul(h ^ Math.round(v * 50), 16777619); };
  add(s.tick);
  for (const u of s.units) { add(u.id); add(u.x); add(u.z); add(u.hp); }
  for (const b of s.buildings) { add(b.id); add(b.hp); add(b.built); }
  for (const t of ['good', 'evil'] as const) { add(s.stock[t].food); add(s.stock[t].wood); add(s.stock[t].gold); }
  for (const p of s.players) { add(p.xp); add(p.mana); }
  return h >>> 0;
}

/** The page puts names from the state into its text, so a state from a stranger may only hold plain words. */
export function plainWords(v: unknown): boolean {
  if (typeof v === 'string') return /^[a-zA-Z]{0,24}$/.test(v);
  if (typeof v !== 'object' || v === null) return true;
  return Object.entries(v).every(([k, x]) => /^\w{1,24}$/.test(k) && plainWords(x));
}

const parse = (text: string): Record<string, unknown> | null => {
  try {
    const m: unknown = JSON.parse(text);
    return typeof m === 'object' && m !== null ? (m as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

interface Guest { link: Link; token: string; seat: number; heard: number; sent: Command[] }

export class HostRoom {
  readonly lobby: Lobby;
  match: Match | null = null;
  /** Called whenever the lobby changes. */
  onChange = () => {};
  private guests: Guest[] = [];
  private tokens: Array<string | null> = [null, null, null, null];
  private hostSeat = 0;
  private seatOfPlayer: number[] = [];

  constructor(code: string, name: string) {
    this.lobby = { code, seats: [{ name: cleanName(name), here: true }, null, null, null], fill: true, skill: 'easy', playing: false };
  }

  get mySeat() { return this.hostSeat; }

  addLink(link: Link, now = Date.now()) {
    let guest: Guest | null = null;
    link.onMessage = (text) => {
      const m = text.length > MAX_TEXT ? null : (parse(text) as ToHost | null);
      if (!m) return;
      if (guest) guest.heard = Date.now();
      if (m.t === 'hello' && !guest) guest = this.welcome(link, m, now);
      else if (m.t === 'seat' && guest) this.move(guest, m.seat);
      else if (m.t === 'resync' && guest && this.match) this.tell(guest, { t: 'state', state: this.match.state });
      else if (m.t === 'cmd' && guest && this.match && Array.isArray(m.list)) {
        const player = this.seatOfPlayer.indexOf(guest.seat);
        for (const raw of m.list) {
          const c = guest.sent.length < MAX_COMMANDS && player >= 0 ? cleanCommand(raw, player) : null;
          if (c) guest.sent.push(c);
        }
      }
    };
    link.onClose = () => { if (guest) this.leave(guest); };
  }

  private welcome(link: Link, m: { name: string; token: string }, now: number): Guest | null {
    const token = String(m.token).slice(0, 64);
    const known = token ? this.tokens.indexOf(token) : -1;
    const seats = this.lobby.seats;
    const refuse = (why: string) => { link.send(JSON.stringify({ t: 'no', why } satisfies ToGuest)); return null; };
    let seat = known;
    if (seat < 0) {
      if (this.lobby.playing) return refuse('That match has already started');
      // Sit on the side with fewer people, so the match can always start.
      const people = (t: Team) => seats.filter((s, i) => s && SEAT_TEAMS[i] === t).length;
      const side: Team = people('evil') < people('good') ? 'evil' : 'good';
      seat = seats.findIndex((s, i) => !s && SEAT_TEAMS[i] === side);
      if (seat < 0) seat = seats.indexOf(null);
      if (seat < 0) return refuse('That room is full');
    }
    // The same person coming back replaces their old connection.
    const old = this.guests.find((g) => g.token === token);
    if (old) { this.guests = this.guests.filter((g) => g !== old); old.link.onClose = () => {}; old.link.close(); }
    const guest = { link, token, seat, heard: now, sent: [] };
    this.guests.push(guest);
    this.tokens[seat] = token;
    seats[seat] = { name: cleanName(m.name), here: true };
    this.changed();
    if (this.match) this.tellStart(guest);
    return guest;
  }

  private leave(g: Guest) {
    if (!this.guests.includes(g)) return;
    this.guests = this.guests.filter((x) => x !== g);
    // During a match the seat is kept, so they can come back.
    if (this.lobby.playing) this.lobby.seats[g.seat]!.here = false;
    else { this.lobby.seats[g.seat] = null; this.tokens[g.seat] = null; }
    this.changed();
  }

  /** Drop guests that have gone quiet. Guests ping once a second. */
  sweep(now = Date.now(), limit = 10_000) {
    for (const g of [...this.guests]) if (now - g.heard > limit) { this.leave(g); g.link.close(); }
  }

  private move(g: Guest | null, seat: number) {
    const from = g ? g.seat : this.hostSeat;
    if (this.lobby.playing || !Number.isInteger(seat) || seat < 0 || seat > 3 || this.lobby.seats[seat]) return;
    this.lobby.seats[seat] = this.lobby.seats[from];
    this.lobby.seats[from] = null;
    this.tokens[seat] = this.tokens[from];
    this.tokens[from] = null;
    if (g) g.seat = seat;
    else this.hostSeat = seat;
    this.changed();
  }
  takeSeat(seat: number) { this.move(null, seat); }
  set(options: Partial<Pick<Lobby, 'fill' | 'skill'>>) {
    if (this.lobby.playing) return;
    Object.assign(this.lobby, options);
    this.changed();
  }

  /** Why the match can't start yet, or null. */
  startProblem(): string | null {
    const people = (t: Team) => this.lobby.seats.some((s, i) => s && SEAT_TEAMS[i] === t);
    return this.lobby.fill || (people('good') && people('evil')) ? null : 'Each side needs a player when computer players are off';
  }

  start() {
    if (this.lobby.playing || this.startProblem()) return;
    // Empty seats either get a computer player or stay out of the match entirely.
    this.seatOfPlayer = [0, 1, 2, 3].filter((i) => this.lobby.seats[i] || this.lobby.fill);
    const names = this.seatOfPlayer.map((i) => this.lobby.seats[i]?.name ?? 'Computer');
    this.lobby.playing = true;
    this.match = { state: createGame(this.seatOfPlayer.map((i) => SEAT_TEAMS[i])), me: this.seatOfPlayer.indexOf(this.hostSeat), names };
    this.changed();
    for (const g of this.guests) this.tellStart(g);
  }

  /** Run one tick with the host's own commands and everything the guests sent. */
  tick(mine: Command[]) {
    const m = this.match;
    if (!m) return;
    const c = [...mine];
    for (const g of this.guests) c.push(...g.sent.splice(0));
    if (this.lobby.fill) {
      this.seatOfPlayer.forEach((seat, player) => {
        if (!this.lobby.seats[seat]?.here) c.push(...botCommands(m.state, player, this.lobby.skill));
      });
    }
    step(m.state, c);
    const n = m.state.tick;
    for (const g of this.guests) {
      this.tell(g, { t: 'tick', n, c });
      if (n % CHECK_EVERY === 0) this.tell(g, { t: 'sum', n, h: checksum(m.state) });
    }
  }

  /** Everyone goes back to the room. */
  finish() {
    this.match = null;
    this.lobby.playing = false;
    this.lobby.seats.forEach((s, i) => { if (s && !s.here) { this.lobby.seats[i] = null; this.tokens[i] = null; } });
    this.changed();
  }

  close() { for (const g of this.guests) g.link.close(); this.guests = []; }

  private tell(g: Guest, m: ToGuest) { g.link.send(JSON.stringify(m)); }
  private tellStart(g: Guest) {
    const m = this.match!;
    this.tell(g, { t: 'start', state: m.state, me: this.seatOfPlayer.indexOf(g.seat), names: m.names });
  }
  private changed() {
    for (const g of this.guests) this.tell(g, { t: 'lobby', lobby: this.lobby, you: g.seat });
    this.onChange();
  }
}

/** Ticks a guest keeps in hand, so small network hiccups don't show. */
const CUSHION = 2;

export class GuestRoom {
  lobby: Lobby | null = null;
  mySeat = -1;
  match: Match | null = null;
  onChange = () => {};
  /** A match started, or was handed over whole after a reconnect. */
  onStart = () => {};
  onRefused = (_why: string) => {};
  onClose = () => {};
  heard = Date.now();
  private queue: Array<Extract<ToGuest, { t: 'tick' | 'sum' | 'state' }>> = [];
  private asked = false;

  constructor(private link: Link, name: string, token: string) {
    link.onMessage = (text) => this.receive(text);
    link.onClose = () => this.onClose();
    this.tell({ t: 'hello', name, token });
  }

  private receive(text: string) {
    this.heard = Date.now();
    const m = parse(text) as ToGuest | null;
    if (!m) return;
    if (m.t === 'lobby') {
      const { lobby } = m;
      if (!Array.isArray(lobby?.seats)) return;
      this.lobby = {
        code: cleanName(lobby.code), fill: !!lobby.fill, skill: lobby.skill === 'normal' ? 'normal' : 'easy', playing: !!lobby.playing,
        seats: [0, 1, 2, 3].map((i) => { const s = lobby.seats[i]; return s ? { name: cleanName(s.name), here: !!s.here } : null; }),
      };
      this.mySeat = Number(m.you);
      if (!lobby.playing) { this.match = null; this.queue = []; }
      this.onChange();
    } else if (m.t === 'start') {
      if (!plainWords(m.state) || !Array.isArray(m.names)) return;
      this.queue = [];
      this.asked = false;
      this.match = { state: m.state, me: Number(m.me), names: m.names.map(cleanName) };
      this.onStart();
    } else if (m.t === 'no') this.onRefused(cleanName(m.why) === 'Player' ? 'The room said no' : String(m.why).slice(0, 80));
    else if (m.t === 'tick' || m.t === 'sum' || (m.t === 'state' && plainWords(m.state))) this.queue.push(m);
  }

  /** Call once per tick. Runs what has arrived, calling `after` for each tick it ran. */
  advance(after: () => void) {
    // Normally one tick. More when we have fallen behind, such as after a hidden tab.
    const waiting = this.queue.filter((m) => m.t === 'tick').length;
    let runs = waiting <= CUSHION ? 0 : waiting > CUSHION + 6 ? Math.min(60, waiting - CUSHION) : 1;
    // A finished match sends no more ticks, so don't hold the last ones back.
    if (waiting && Date.now() - this.heard > 300) runs = 1;
    while (this.queue.length && this.match) {
      const m = this.queue[0];
      if (m.t === 'tick') {
        if (runs <= 0) return;
        runs--;
        this.queue.shift();
        if (m.n <= this.match.state.tick) continue; // already part of a state we were given
        if (m.n !== this.match.state.tick + 1) { this.resync(); continue; }
        step(this.match.state, m.c);
        after();
      } else {
        this.queue.shift();
        if (m.t === 'state') { this.match.state = m.state; this.asked = false; }
        else if (m.n === this.match.state.tick && m.h !== checksum(this.match.state)) this.resync();
      }
    }
  }

  private resync() {
    if (this.asked) return;
    this.asked = true;
    this.tell({ t: 'resync' });
  }

  send(list: Command[]) { if (list.length) this.tell({ t: 'cmd', list }); }
  takeSeat(seat: number) { this.tell({ t: 'seat', seat }); }
  ping() { this.tell({ t: 'ping' }); }
  close() { this.link.onClose = () => {}; this.link.close(); }
  private tell(m: ToHost) { this.link.send(JSON.stringify(m)); }
}

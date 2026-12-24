// Online matches without a server of our own. One player's browser hosts: it runs the match,
// gathers everyone's commands and sends out the full list for each tick. Every other browser
// runs the same tick with the same list, so only commands cross the network. The host also
// sends a checksum now and then, and a guest that has drifted asks for the whole state.
//
// Nothing here knows how messages travel. peer.ts connects the links. check.ts decides what is
// let in: either side may be a stranger with a changed copy of the game.

import { botCommands, type Skill } from '../sim/bot';
import { createGame, step, type Command, type GameState } from '../sim/game';
import type { Team } from '../sim/map';
import { draft, type WardenId } from '../sim/wardens';
import { cleanCommand, cleanName, cleanWarden, isGameState } from './check';

export interface Link {
  send(text: string): void;
  close(): void;
  onMessage: (text: string) => void;
  onClose: () => void;
}

export const SEAT_TEAMS: Team[] = ['good', 'good', 'evil', 'evil'];
export interface Lobby {
  code: string;
  /** Who sits where, and the warden they chose. Null is a surprise, drawn when the match starts. */
  seats: Array<{ name: string; here: boolean; warden: WardenId | null } | null>;
  /** Computer players take the empty seats. */
  fill: boolean;
  skill: Skill;
  playing: boolean;
}
export interface Match { state: GameState; me: number; names: string[] }

type ToHost =
  | { t: 'hello'; name: string; token: string; v: number }
  | { t: 'seat'; seat: number }
  | { t: 'warden'; warden: WardenId | null }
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

/** Raise this whenever the rules or messages change. Two versions can't play one match. */
export const VERSION = 9;
const CHECK_EVERY = 40; // ticks
const MAX_COMMANDS = 20; // from one guest for one tick
const MAX_TEXT = 20_000; // characters in one message from a guest
const MAX_STATE_TEXT = 4_000_000; // characters in one message from the host
/** Messages a guest may send per second, and how many may arrive at once after a pause. Playing takes about five. */
const RATE = 40;
const BURST = 240;
const RESYNC_EVERY = 40; // ticks between whole states sent to one guest
const MAX_LINKS = 12; // connections to one room, seated or not
const HELLO_SECONDS = 10; // to say who you are
const TOKEN = /^[\w-]{16,64}$/;

/** A short number that differs when two copies of a match have drifted apart. */
export function checksum(s: GameState): number {
  let h = 2166136261;
  const add = (v: number) => { h = Math.imul(h ^ Math.round(v * 50), 16777619); };
  add(s.tick);
  for (const u of s.units) { add(u.id); add(u.x); add(u.z); add(u.hp); }
  for (const b of s.buildings) { add(b.id); add(b.hp); add(b.built); }
  for (const t of ['good', 'evil'] as const) { add(s.stock[t].food); add(s.stock[t].wood); add(s.stock[t].gold); add(s.gems[t]); }
  add(s.bosses);
  for (const p of s.players) { add(p.xp); add(p.mana); }
  for (const m of [...s.shots, ...s.zones]) { add(m.id); add(m.x); add(m.z); add(m.left); add(m.wait); }
  return h >>> 0;
}

/** A state without the last tick's events, which have already been shown. */
const quiet = (s: GameState): GameState => ({ ...s, events: [] });

const parse = (text: string): Record<string, unknown> | null => {
  try {
    const m: unknown = JSON.parse(text);
    return typeof m === 'object' && m !== null ? (m as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

interface Guest {
  link: Link; token: string; seat: number; heard: number; sent: Command[];
  /** They asked for the whole state, and the tick they last got it. */
  wantsState: boolean; stateAt: number;
}

export class HostRoom {
  readonly lobby: Lobby;
  match: Match | null = null;
  /** Called whenever the lobby changes. */
  onChange = () => {};
  private guests: Guest[] = [];
  private tokens: Array<string | null> = [null, null, null, null];
  /** Every open connection, with when it opened. Those that never say hello are dropped. */
  private links = new Map<Link, number>();
  private banned = new Set<string>();
  private hostSeat = 0;
  private seatOfPlayer: number[] = [];

  constructor(code: string, name: string) {
    this.lobby = { code, seats: [{ name: cleanName(name), here: true, warden: null }, null, null, null], fill: true, skill: 'easy', playing: false };
  }

  get mySeat() { return this.hostSeat; }

  addLink(link: Link, now = Date.now()) {
    if (this.links.size >= MAX_LINKS) return link.close();
    this.links.set(link, now);
    let guest: Guest | null = null;
    let allowance = BURST;
    let last = now;
    link.onMessage = (text) => {
      if (!this.links.has(link)) return;
      const time = Date.now();
      allowance = Math.min(BURST, allowance + Math.max(0, time - last) / 1000 * RATE) - 1;
      last = time;
      if (allowance < 0) return this.drop(link);
      const m = text.length > MAX_TEXT ? null : (parse(text) as ToHost | null);
      if (!m) return;
      if (guest) guest.heard = time;
      if (m.t === 'hello' && !guest) guest = this.welcome(link, m, time);
      else if (m.t === 'seat' && guest) this.move(guest, m.seat);
      else if (m.t === 'warden' && guest) this.choose(guest, m.warden);
      else if (m.t === 'resync' && guest) guest.wantsState = true;
      else if (m.t === 'cmd' && guest && this.match && Array.isArray(m.list)) this.queue(guest, m.list);
    };
    link.onClose = () => { this.links.delete(link); if (guest) this.leave(guest); };
  }

  private queue(guest: Guest, list: unknown[]) {
    const player = this.seatOfPlayer.indexOf(guest.seat);
    if (player < 0) return;
    for (const raw of list.slice(0, MAX_COMMANDS)) {
      const c = cleanCommand(raw, player);
      if (!c) continue;
      // Only the last walk of a tick counts, and finding a way is slow, so forget the earlier ones.
      if (c.type === 'move') guest.sent = guest.sent.filter((o) => o.type !== 'move');
      if (guest.sent.length < MAX_COMMANDS) guest.sent.push(c);
    }
  }

  private drop(link: Link) {
    link.close();
    // Closing may not report back, so do it here. Doing it twice is harmless.
    link.onClose();
    this.links.delete(link);
  }

  private welcome(link: Link, m: Extract<ToHost, { t: 'hello' }>, now: number): Guest | null {
    const { token } = m;
    const seats = this.lobby.seats;
    const refuse = (why: string) => { link.send(JSON.stringify({ t: 'no', why } satisfies ToGuest)); return null; };
    if (m.v !== VERSION) return refuse('Your page and the host\'s are different versions. Both reload and try again');
    if (typeof token !== 'string' || !TOKEN.test(token)) return refuse('Reload the page to join this room');
    if (this.banned.has(token)) return refuse('The host removed you from this room');
    let seat = this.tokens.indexOf(token);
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
    if (old) { this.guests = this.guests.filter((g) => g !== old); this.drop(old.link); }
    const guest: Guest = { link, token, seat, heard: now, sent: [], wantsState: false, stateAt: -RESYNC_EVERY };
    this.guests.push(guest);
    this.tokens[seat] = token;
    seats[seat] = { name: cleanName(m.name), here: true, warden: seats[seat]?.warden ?? null };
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

  /** Drop guests that have gone quiet, and connections that never became guests. Guests ping once a second. */
  sweep(now = Date.now(), limit = 10_000) {
    for (const g of [...this.guests]) if (now - g.heard > limit) this.drop(g.link);
    for (const [link, since] of [...this.links]) {
      if (now - since > HELLO_SECONDS * 1000 && !this.guests.some((g) => g.link === link)) this.drop(link);
    }
  }

  /** The host sends someone out of the room and doesn't let them back in. */
  remove(seat: number) {
    const g = this.guests.find((x) => x.seat === seat);
    if (!g || this.lobby.playing) return;
    this.banned.add(g.token);
    this.tell(g, { t: 'no', why: 'The host removed you from this room' });
    this.leave(g);
  }

  private move(g: Guest | null, seat: number) {
    const from = g ? g.seat : this.hostSeat;
    if (this.lobby.playing || (g && !this.guests.includes(g)) || !Number.isInteger(seat) || seat < 0 || seat > 3 || this.lobby.seats[seat]) return;
    this.lobby.seats[seat] = this.lobby.seats[from];
    this.lobby.seats[from] = null;
    this.tokens[seat] = this.tokens[from];
    this.tokens[from] = null;
    if (g) g.seat = seat;
    else this.hostSeat = seat;
    this.changed();
  }
  takeSeat(seat: number) { this.move(null, seat); }
  /** Two people can't play the same warden. The first to choose has it. */
  private choose(g: Guest | null, raw: unknown) {
    const warden = cleanWarden(raw);
    const mine = this.lobby.seats[g ? g.seat : this.hostSeat];
    if (this.lobby.playing || !mine || (g && !this.guests.includes(g)) || (warden && this.lobby.seats.some((s) => s !== mine && s?.warden === warden))) return;
    mine.warden = warden;
    this.changed();
  }
  chooseWarden(warden: WardenId | null) { this.choose(null, warden); }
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
    const wardens = draft(this.seatOfPlayer.map((i) => this.lobby.seats[i]?.warden ?? null));
    this.match = { state: createGame(this.seatOfPlayer.map((i) => SEAT_TEAMS[i]), wardens), me: this.seatOfPlayer.indexOf(this.hostSeat), names };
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
    // Guests clean what they are sent, so everyone must run the cleaned list to stay the same.
    const clean = c.flatMap((raw) => cleanCommand(raw, raw.player) ?? []);
    step(m.state, clean);
    const n = m.state.tick;
    for (const g of this.guests) {
      this.tell(g, { t: 'tick', n, c: clean });
      if (n % CHECK_EVERY === 0) this.tell(g, { t: 'sum', n, h: checksum(m.state) });
      if (g.wantsState && n - g.stateAt >= RESYNC_EVERY) {
        g.wantsState = false;
        g.stateAt = n;
        this.tell(g, { t: 'state', state: quiet(m.state) });
      }
    }
  }

  /** Everyone goes back to the room. */
  finish() {
    this.match = null;
    this.lobby.playing = false;
    this.lobby.seats.forEach((s, i) => { if (s && !s.here) { this.lobby.seats[i] = null; this.tokens[i] = null; } });
    this.changed();
  }

  close() { const all = [...this.links.keys()]; this.guests = []; this.links.clear(); for (const l of all) l.close(); }

  private tell(g: Guest, m: ToGuest) { g.link.send(JSON.stringify(m)); }
  private tellStart(g: Guest) {
    const m = this.match!;
    this.tell(g, { t: 'start', state: quiet(m.state), me: this.seatOfPlayer.indexOf(g.seat), names: m.names });
  }
  private changed() {
    for (const g of this.guests) this.tell(g, { t: 'lobby', lobby: this.lobby, you: g.seat });
    this.onChange();
  }
}

/** A guest this far behind is hopeless, or is being flooded. Five minutes of ticks. */
const MAX_QUEUE = 6000;
const MAX_TICK_COMMANDS = 400;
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
    this.tell({ t: 'hello', name, token, v: VERSION });
  }

  private receive(text: string) {
    this.heard = Date.now();
    const m = text.length > MAX_STATE_TEXT ? null : (parse(text) as ToGuest | null);
    if (!m) return;
    if (m.t === 'lobby') {
      const { lobby } = m;
      if (!Array.isArray(lobby?.seats)) return;
      this.lobby = {
        code: cleanName(lobby.code), fill: !!lobby.fill, skill: lobby.skill === 'normal' ? 'normal' : 'easy', playing: !!lobby.playing,
        seats: [0, 1, 2, 3].map((i) => { const s = lobby.seats[i]; return s ? { name: cleanName(s.name), here: !!s.here, warden: cleanWarden(s.warden) } : null; }),
      };
      this.mySeat = [0, 1, 2, 3].indexOf(m.you);
      if (!lobby.playing) { this.match = null; this.queue = []; }
      this.onChange();
    } else if (m.t === 'start') {
      if (!isGameState(m.state) || !m.state.players[m.me] || !Array.isArray(m.names)) return;
      this.queue = [];
      this.asked = false;
      this.match = { state: m.state, me: m.state.players[m.me].id, names: m.state.players.map((p) => cleanName(m.names[p.id])) };
      this.onStart();
    } else if (m.t === 'no') this.onRefused(cleanName(m.why) === 'Player' ? 'The room said no' : String(m.why).slice(0, 80));
    else if (this.queue.length >= MAX_QUEUE) return;
    else if (m.t === 'sum') this.queue.push(m);
    // The same number of players, or this page's own player could vanish.
    else if (m.t === 'state' && isGameState(m.state) && m.state.players.length === this.match?.state.players.length) this.queue.push(m);
    else if (m.t === 'tick' && Number.isSafeInteger(m.n) && Array.isArray(m.c)) {
      const c = m.c.slice(0, MAX_TICK_COMMANDS).flatMap((raw) => (Number.isInteger(raw?.player) ? cleanCommand(raw, raw.player) ?? [] : []));
      this.queue.push({ t: 'tick', n: m.n, c });
    }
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
  chooseWarden(warden: WardenId | null) { this.tell({ t: 'warden', warden }); }
  ping() { this.tell({ t: 'ping' }); }
  close() { this.link.onClose = () => {}; this.link.close(); }
  private tell(m: ToHost) { this.link.send(JSON.stringify(m)); }
}

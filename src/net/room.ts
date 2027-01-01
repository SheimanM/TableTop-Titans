// Online matches without a server of our own. One player's browser hosts: it runs the match,
// gathers everyone's commands and sends out the full list for each tick. Every other browser
// runs the same tick with the same list, so only commands cross the network. The host also
// sends a checksum now and then, and a guest that has drifted asks for the whole state.
//
// Nothing here knows how messages travel. peer.ts connects the links. check.ts decides what is
// let in: either side may be a stranger with a changed copy of the game.

import { FIRST_MERCS, draftMercs, isLoadout, type MercKind } from '../sim/balance';
import { BODY, GEAR_KINDS } from '../sim/gear';
import { botCommands, type Skill } from '../sim/bot';
import { TEAM_SIZES, createGame, sidesOf, step, type Command, type GameState, type TeamSize } from '../sim/game';
import type { Team } from '../sim/map';
import { draft, type WardenId } from '../sim/wardens';
import { cleanChat, cleanCommand, cleanLoading, cleanName, cleanWarden, isChatTo, isGameState, isSameMatch, thin, type ChatTo } from './check';

export interface Link {
  send(text: string): void;
  close(): void;
  onMessage: (text: string) => void;
  onClose: () => void;
  /** For the stress test: what the browser knows about the connection, and how many bytes still wait to leave. */
  stats?(): Promise<RTCStatsReport>;
  backlog?(): number;
  /** Bytes of long messages that were sent, before and after they were squeezed. */
  saved?: { from: number; to: number };
}

export interface Lobby {
  code: string;
  /** Wardens on each side. The first half of the seats is Good's. */
  size: TeamSize;
  /** Who sits where, and the warden they chose. Null is a surprise, drawn when the match starts. */
  seats: Array<{ name: string; here: boolean; warden: WardenId | null; mercs: MercKind[] } | null>;
  /** Computer players take the empty seats. */
  fill: boolean;
  skill: Skill;
  playing: boolean;
}
/** How far someone's computer is with getting ready, from 0 to 1. Nobody waits for computer players or for people who are gone. */
export type Loaded = number | 'computer' | 'away';
/** Something a player wrote. `from` is their number in the match. */
export interface Said { from: number; to: ChatTo; text: string }
export interface Match { state: GameState; me: number; names: string[] }

type ToHost =
  | { t: 'hello'; name: string; token: string; v: number }
  | { t: 'seat'; seat: number }
  | { t: 'warden'; warden: WardenId | null }
  | { t: 'mercs'; mercs: readonly MercKind[] }
  | { t: 'cmd'; list: unknown[] }
  | { t: 'load'; share: number }
  | { t: 'chat'; to: ChatTo; text: string }
  | { t: 'resync' }
  | { t: 'ping' };
type ToGuest =
  | { t: 'lobby'; lobby: Lobby; you: number }
  | { t: 'start'; state: GameState; me: number; names: string[]; loading: Loaded[] | null }
  /** How far everyone is, or null once the match begins. */
  | { t: 'load'; loading: Loaded[] | null }
  | { t: 'state'; state: GameState }
  | { t: 'tick'; n: number; c: Command[] }
  | { t: 'sum'; n: number; h: number }
  | ({ t: 'chat' } & Said)
  | { t: 'no'; why: string };

/** Raise this whenever the rules or messages change. Two versions can't play one match. */
export const VERSION = 33;
const CHECK_EVERY = 40; // ticks
const MAX_COMMANDS = 20; // from one guest for one tick
const MAX_TEXT = 20_000; // characters in one message from a guest
export const MAX_STATE_TEXT = 4_000_000; // characters in one message from the host
/** Messages a guest may send per second, and how many may arrive at once after a pause. Playing takes about five. */
const RATE = 40;
const BURST = 240;
/** The same for changes in the room, such as another seat or warden, since everyone's screen is redrawn for each. */
const CHANGES = { rate: 1, burst: 20 };
/** And for walks, one for each worker that is sent. Finding a way takes a while. */
const WALKS = { rate: 30, burst: 60 };
/** Chat messages from one person. The host allows a little more, since messages can bunch up on the way. */
const CHAT = { rate: 0.5, burst: 5 };
const CHAT_LET_IN = { rate: 0.6, burst: 8 };
/** And from everyone together, for someone in the room of a host with a changed page. */
const CHAT_SHOWN = { rate: 5, burst: 60 };
/** Bytes that may wait to leave for one guest. Someone who takes in nothing would fill the host's memory. */
const MAX_BACKLOG = 4_000_000;
const RESYNC_EVERY = 40; // ticks between whole states sent to one guest
const MAX_LINKS = 16; // connections to one room, seated or not
const HELLO_SECONDS = 10; // to say who you are
/** The match begins without someone whose computer got no further for this many seconds, or took this long in all. They join once it is ready. */
const STUCK = 10;
const LOAD_MOST = 60;
/** Seconds between two messages about how far everyone is. */
const LOAD_EVERY = 0.25;
const TOKEN = /^[\w-]{16,64}$/;

/** A short number that differs when two copies of a match have drifted apart. */
export function checksum(s: GameState): number {
  let h = 2166136261;
  const add = (v: number) => { h = Math.imul(h ^ Math.round(v * 50), 16777619); };
  add(s.tick);
  for (const u of s.units) { add(u.id); add(u.x); add(u.z); add(u.hp); }
  for (const b of s.buildings) { add(b.id); add(b.hp); add(b.built); add(b.level); }
  for (const t of ['good', 'evil'] as const) { add(s.stock[t].food); add(s.stock[t].wood); add(s.stock[t].gold); add(s.gems[t]); }
  add(s.bosses);
  for (const p of s.players) { add(p.xp); add(p.mana); add(p.kills); add(p.assists); add(p.soldiers); add(p.workers); for (const k of BODY) { const g = p.gear[k]; add(g ? GEAR_KINDS.indexOf(g) + 1 : 0); } for (const left of Object.values(p.rests)) add(left); for (const left of p.potions) add(left); add(p.kits); }
  for (const m of [...s.shots, ...s.zones]) { add(m.id); add(m.x); add(m.z); add(m.left); add(m.wait); }
  return h >>> 0;
}

/** A state without the last tick's events, which have already been shown. */
const quiet = (s: GameState): GameState => ({ ...s, events: [] });

/** Lets through so many at once, and so many a second after that. */
class Allowance {
  private left: number;
  constructor(private o: { rate: number; burst: number }, private last = Date.now()) { this.left = o.burst; }
  take(n = 1, now = Date.now()): boolean {
    this.left = Math.min(this.o.burst, this.left + Math.max(0, now - this.last) / 1000 * this.o.rate);
    this.last = now;
    if (this.left < n) return false;
    this.left -= n;
    return true;
  }
}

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
  changes: Allowance; walks: Allowance; chat: Allowance;
}

export class HostRoom {
  readonly lobby: Lobby;
  match: Match | null = null;
  /** How far each player is with loading. Null once the match has begun. */
  loading: Loaded[] | null = null;
  /** Seconds since loading began, since each player last got further, and since everyone was told. */
  private waited = 0;
  private quiet: number[] = [];
  private untold = 0;
  /** Called whenever the lobby changes. */
  onChange = () => {};
  /** Someone wrote something the host may read. */
  onChat = (_said: Said) => {};
  private chat = new Allowance(CHAT);
  private guests: Guest[] = [];
  private tokens: Array<string | null> = Array(4).fill(null);
  /** Every open connection, with when it opened. Those that never say hello are dropped. */
  private links = new Map<Link, number>();
  private banned = new Set<string>();
  private hostSeat = 0;
  private seatOfPlayer: number[] = [];

  constructor(code: string, name: string) {
    this.lobby = { code, size: 2, seats: [{ name: cleanName(name), here: true, warden: null, mercs: [...FIRST_MERCS] }, null, null, null], fill: true, skill: 'easy', playing: false };
  }

  get mySeat() { return this.hostSeat; }
  private teamOf(seat: number): Team { return seat < this.lobby.size ? 'good' : 'evil'; }

  addLink(link: Link, now = Date.now()) {
    if (this.links.size >= MAX_LINKS) return link.close();
    this.links.set(link, now);
    let guest: Guest | null = null;
    const messages = new Allowance({ rate: RATE, burst: BURST }, now);
    link.onMessage = (text) => {
      if (!this.links.has(link)) return;
      const time = Date.now();
      if (!messages.take(1, time)) return this.drop(link);
      const m = text.length > MAX_TEXT ? null : (parse(text) as ToHost | null);
      if (!m) return;
      if (guest) guest.heard = time;
      if (m.t === 'hello' && !guest) guest = this.welcome(link, m, time);
      // Someone who was sent away may still be connected for a moment.
      else if (!guest || !this.guests.includes(guest)) return;
      else if (m.t === 'seat') this.move(guest, m.seat);
      else if (m.t === 'warden') this.choose(guest, m.warden);
      else if (m.t === 'mercs') this.arm(guest, m.mercs);
      else if (m.t === 'load') this.loads(this.seatOfPlayer.indexOf(guest.seat), m.share);
      else if (m.t === 'chat') { if (guest.chat.take(1, time)) this.pass(this.seatOfPlayer.indexOf(guest.seat), m.to, m.text); }
      else if (m.t === 'resync') guest.wantsState = true;
      else if (m.t === 'cmd' && this.match && Array.isArray(m.list)) this.queue(guest, m.list);
    };
    link.onClose = () => { this.links.delete(link); if (guest) this.leave(guest); };
  }

  /** Hands a message to those it is for. Who wrote it is what the host knows, not what the message says. */
  private pass(from: number, to: unknown, raw: unknown) {
    const text = cleanChat(raw);
    const players = this.match?.state.players;
    if (!text || !isChatTo(to) || !players?.[from] || this.loading) return;
    const reads = (player: number) => !!players[player] && (to === 'all' || players[player].team === players[from].team);
    for (const g of this.guests) if (reads(this.seatOfPlayer.indexOf(g.seat))) this.tell(g, { t: 'chat', from, to, text });
    if (reads(this.match!.me)) this.onChat({ from, to, text });
  }
  /** False when that is too much at once. */
  say(to: ChatTo, text: string): boolean {
    if (!this.chat.take()) return false;
    if (this.match) this.pass(this.match.me, to, text);
    return true;
  }

  private queue(guest: Guest, list: unknown[]) {
    const player = this.seatOfPlayer.indexOf(guest.seat);
    if (player < 0) return;
    for (const raw of list.slice(0, MAX_COMMANDS)) {
      const c = cleanCommand(raw, player);
      if (!c) continue;
      const walks = c.type === 'move' ? 1 : c.type === 'sendWorkers' || c.type === 'workersGather' ? c.workers.length : 0;
      if (walks && !guest.walks.take(walks)) continue;
      guest.sent.push(c);
      if (walks) guest.sent = thin(guest.sent);
      if (guest.sent.length > MAX_COMMANDS) guest.sent.pop();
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
      const people = (t: Team) => seats.filter((s, i) => s && this.teamOf(i) === t).length;
      const side: Team = people('evil') < people('good') ? 'evil' : 'good';
      seat = seats.findIndex((s, i) => !s && this.teamOf(i) === side);
      if (seat < 0) seat = seats.indexOf(null);
      if (seat < 0) return refuse('That room is full');
    }
    // The same person coming back replaces their old connection.
    const old = this.guests.find((g) => g.token === token);
    if (old) { this.guests = this.guests.filter((g) => g !== old); this.drop(old.link); }
    const guest: Guest = { link, token, seat, heard: now, sent: [], wantsState: false, stateAt: -RESYNC_EVERY, changes: new Allowance(CHANGES, now), walks: new Allowance(WALKS, now), chat: new Allowance(CHAT_LET_IN, now) };
    this.guests.push(guest);
    this.tokens[seat] = token;
    seats[seat] = { name: cleanName(m.name), here: true, warden: seats[seat]?.warden ?? null, mercs: seats[seat]?.mercs ?? [...FIRST_MERCS] };
    this.changed();
    if (this.loading) this.loading[this.seatOfPlayer.indexOf(seat)] = 0;
    if (this.match) this.tellStart(guest);
    return guest;
  }

  private leave(g: Guest) {
    if (!this.guests.includes(g)) return;
    this.guests = this.guests.filter((x) => x !== g);
    // During a match the seat is kept, so they can come back.
    if (this.lobby.playing) {
      this.lobby.seats[g.seat]!.here = false;
      if (this.loading) this.loading[this.seatOfPlayer.indexOf(g.seat)] = 'away';
    }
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
    if (this.lobby.playing || (g && !this.guests.includes(g)) || !Number.isInteger(seat) || seat < 0 || seat >= this.lobby.seats.length || this.lobby.seats[seat] || (g && !g.changes.take())) return;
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
    if (this.lobby.playing || !mine || (g && !this.guests.includes(g)) || (warden && this.lobby.seats.some((s) => s !== mine && s?.warden === warden)) || (g && !g.changes.take())) return;
    mine.warden = warden;
    this.changed();
  }
  chooseWarden(warden: WardenId | null) { this.choose(null, warden); }
  /** The mercenaries someone brings. Two people may bring the same. */
  private arm(g: Guest | null, raw: unknown) {
    const mine = this.lobby.seats[g ? g.seat : this.hostSeat];
    if (this.lobby.playing || !mine || (g && !this.guests.includes(g)) || !isLoadout(raw) || (g && !g.changes.take())) return;
    mine.mercs = [...raw];
    this.changed();
  }
  chooseMercs(mercs: readonly MercKind[]) { this.arm(null, mercs); }
  set(options: Partial<Pick<Lobby, 'fill' | 'skill'>>) {
    if (this.lobby.playing) return;
    Object.assign(this.lobby, options);
    this.changed();
  }

  /** Make the teams bigger or smaller. People stay on their side while it has room. */
  resize(size: TeamSize) {
    const { lobby } = this;
    if (lobby.playing || size === lobby.size || !TEAM_SIZES.includes(size) || lobby.seats.filter(Boolean).length > size * 2) return;
    const was = lobby.size;
    const [seats, tokens] = [lobby.seats, this.tokens];
    const next = new Map<number, number>();
    const free = (from: number, to: number) => { for (let i = from; i < to; i++) if (![...next.values()].includes(i)) return i; return -1; };
    seats.forEach((s, i) => { if (s && (i < was ? i : i - was) < size) next.set(i, i < was ? i : i - was + size); });
    // Whoever lost their place takes the first free one, on their own side if they can.
    seats.forEach((s, i) => {
      if (!s || next.has(i)) return;
      const own = i < was ? free(0, size) : free(size, size * 2);
      next.set(i, own < 0 ? free(0, size * 2) : own);
    });
    lobby.size = size;
    lobby.seats = Array(size * 2).fill(null);
    this.tokens = Array(size * 2).fill(null);
    for (const [from, to] of next) { lobby.seats[to] = seats[from]; this.tokens[to] = tokens[from]; }
    for (const g of this.guests) g.seat = next.get(g.seat)!;
    this.hostSeat = next.get(this.hostSeat)!;
    this.changed();
  }

  /** Why the match can't start yet, or null. */
  startProblem(): string | null {
    const people = (t: Team) => this.lobby.seats.some((s, i) => s && this.teamOf(i) === t);
    return this.lobby.fill || (people('good') && people('evil')) ? null : 'Each side needs a player when computer players are off';
  }

  start() {
    if (this.lobby.playing || this.startProblem()) return;
    // Empty seats either get a computer player or stay out of the match entirely.
    this.seatOfPlayer = this.lobby.seats.map((_, i) => i).filter((i) => this.lobby.seats[i] || this.lobby.fill);
    const names = this.seatOfPlayer.map((i) => this.lobby.seats[i]?.name ?? 'Computer');
    this.lobby.playing = true;
    const wardens = draft(this.seatOfPlayer.map((i) => this.lobby.seats[i]?.warden ?? null));
    this.match = { state: createGame(this.seatOfPlayer.map((i) => sidesOf(this.lobby.size)[i]), wardens, draftMercs(this.seatOfPlayer.map((i) => this.lobby.seats[i]?.mercs ?? null))), me: this.seatOfPlayer.indexOf(this.hostSeat), names };
    this.loading = this.seatOfPlayer.map((i) => (!this.lobby.seats[i] ? 'computer' : this.lobby.seats[i]!.here ? 0 : 'away'));
    this.quiet = this.loading.map(() => 0);
    this.waited = this.untold = 0;
    this.changed();
    for (const g of this.guests) this.tellStart(g);
  }

  /** Someone got further with loading. */
  private loads(player: number, raw: unknown) {
    const was = this.loading?.[player];
    if (typeof was !== 'number' || typeof raw !== 'number' || !(raw > was)) return;
    this.loading![player] = Math.min(1, raw);
    this.quiet[player] = 0;
  }

  /** Call often while the match loads, with the host's own progress and the seconds since the last call. */
  wait(mine: number, dt: number) {
    if (!this.loading) return;
    this.loads(this.match!.me, mine);
    this.waited += dt;
    this.untold += dt;
    // The host runs the match, so nothing begins without them.
    const wanted = this.loading.some((l, i) => typeof l === 'number' && l < 1
      && (i === this.match!.me || ((this.quiet[i] += dt) < STUCK && this.waited < LOAD_MOST)));
    if (!wanted) this.loading = null;
    else if (this.untold < LOAD_EVERY) return;
    this.untold = 0;
    for (const g of this.guests) this.tell(g, { t: 'load', loading: this.loading });
  }

  /** Run one tick with the host's own commands and everything the guests sent. */
  tick(mine: Command[]) {
    const m = this.match;
    if (!m || this.loading) return;
    const c = [...mine];
    for (const g of this.guests) c.push(...g.sent.splice(0));
    if (this.lobby.fill) {
      this.seatOfPlayer.forEach((seat, player) => {
        if (!this.lobby.seats[seat]?.here) c.push(...botCommands(m.state, player, this.lobby.skill));
      });
    }
    // Guests clean what they are sent, so everyone must run the cleaned list to stay the same.
    const clean = thin(c.flatMap((raw) => cleanCommand(raw, raw.player) ?? []));
    step(m.state, clean);
    const n = m.state.tick;
    // The same for everyone, so it is written once.
    const news = [JSON.stringify({ t: 'tick', n, c: clean } satisfies ToGuest), ...(n % CHECK_EVERY === 0 ? [JSON.stringify({ t: 'sum', n, h: checksum(m.state) } satisfies ToGuest)] : [])];
    for (const g of [...this.guests]) {
      if ((g.link.backlog?.() ?? 0) > MAX_BACKLOG) { this.drop(g.link); continue; }
      for (const text of news) g.link.send(text);
      if (g.wantsState && n - g.stateAt >= RESYNC_EVERY) {
        g.wantsState = false;
        g.stateAt = n;
        this.tell(g, { t: 'state', state: quiet(m.state) });
      }
    }
  }

  /** Everyone goes back to the room. */
  finish() {
    this.match = this.loading = null;
    this.lobby.playing = false;
    this.lobby.seats.forEach((s, i) => { if (s && !s.here) { this.lobby.seats[i] = null; this.tokens[i] = null; } });
    this.changed();
  }

  close() { const all = [...this.links.keys()]; this.guests = []; this.links.clear(); for (const l of all) l.close(); }

  private tell(g: Guest, m: ToGuest) { g.link.send(JSON.stringify(m)); }
  private tellStart(g: Guest) {
    const m = this.match!;
    this.tell(g, { t: 'start', state: quiet(m.state), me: this.seatOfPlayer.indexOf(g.seat), names: m.names, loading: this.loading });
  }
  private changed() {
    for (const g of this.guests) this.tell(g, { t: 'lobby', lobby: this.lobby, you: g.seat });
    this.onChange();
  }
}

/** A guest this far behind is hopeless, or is being flooded. Five minutes of ticks. */
const MAX_QUEUE = 6000;
const MAX_TICK_COMMANDS = 400;
/** Characters a host may send, with a little extra for each message. A match takes about 60,000 a second, and a whole state 100,000 to 300,000. */
const INCOMING = { rate: 600_000, burst: 10_000_000 };
const PER_MESSAGE = 200;
/** Matches begun. Each one brings back the loading screen. */
const STARTS = { rate: 0.2, burst: 8 };
/** Ticks a guest keeps in hand, so small network hiccups don't show. */
const CUSHION = 2;

export class GuestRoom {
  lobby: Lobby | null = null;
  mySeat = -1;
  match: Match | null = null;
  /** How far each player is with loading. Null once the match has begun. */
  loading: Loaded[] | null = null;
  private told = { share: 0, at: 0 };
  onChange = () => {};
  /** A match started, or was handed over whole after a reconnect. */
  onStart = () => {};
  /** Someone wrote something. */
  onChat = (_said: Said) => {};
  onRefused = (_why: string) => {};
  onClose = () => {};
  heard = Date.now();
  private queue: Array<Extract<ToGuest, { t: 'tick' | 'sum' | 'state' }>> = [];
  private asked = false;
  private incoming = new Allowance(INCOMING);
  private starts = new Allowance(STARTS);
  private chat = new Allowance(CHAT);
  private shown = new Allowance(CHAT_SHOWN);
  private gone = false;

  constructor(private link: Link, name: string, token: string) {
    link.onMessage = (text) => this.receive(text);
    link.onClose = () => this.onClose();
    this.tell({ t: 'hello', name, token, v: VERSION });
  }

  /** Leaves a host who sends more than any match could need. */
  private flooded() {
    this.gone = true;
    this.match = this.loading = null;
    this.queue = [];
    this.close();
    this.onRefused('The host\'s page sent far too much, so you left the room');
  }

  private receive(text: string) {
    if (this.gone) return;
    this.heard = Date.now();
    if (!this.incoming.take(text.length + PER_MESSAGE)) return this.flooded();
    const m = text.length > MAX_STATE_TEXT ? null : (parse(text) as ToGuest | null);
    if (!m) return;
    if (m.t === 'lobby') {
      const { lobby } = m;
      if (!Array.isArray(lobby?.seats) || !TEAM_SIZES.includes(lobby.size)) return;
      const seats = sidesOf(lobby.size).map((_, i) => i);
      this.lobby = {
        size: lobby.size, code: cleanName(lobby.code), fill: !!lobby.fill, skill: lobby.skill === 'normal' ? 'normal' : 'easy', playing: !!lobby.playing,
        seats: seats.map((i) => { const s = lobby.seats[i]; return s ? { name: cleanName(s.name), here: !!s.here, warden: cleanWarden(s.warden), mercs: isLoadout(s.mercs) ? [...s.mercs] : [...FIRST_MERCS] } : null; }),
      };
      this.mySeat = seats.indexOf(m.you);
      if (!lobby.playing) { this.match = this.loading = null; this.queue = []; }
      this.onChange();
    } else if (m.t === 'start') {
      if (!isGameState(m.state) || !m.state.players[m.me] || !Array.isArray(m.names)) return;
      if (!this.starts.take()) return this.flooded();
      this.queue = [];
      this.asked = false;
      this.match = { state: m.state, me: m.state.players[m.me].id, names: m.state.players.map((p) => cleanName(m.names[p.id])) };
      this.loading = cleanLoading(m.loading, m.state.players.length);
      this.told = { share: 0, at: 0 };
      this.onStart();
    } else if (m.t === 'load') this.loading = this.match && cleanLoading(m.loading, this.match.state.players.length);
    else if (m.t === 'no') this.onRefused(cleanName(m.why) === 'Player' ? 'The room said no' : String(m.why).slice(0, 80));
    else if (m.t === 'chat') {
      const text = cleanChat(m.text);
      const players = this.match?.state.players;
      const from = Number.isInteger(m.from) ? players?.[m.from] : undefined;
      if (!text || !from || !isChatTo(m.to) || (m.to === 'team' && from.team !== players![this.match!.me].team) || !this.shown.take()) return;
      this.onChat({ from: m.from, to: m.to, text });
    }
    else if (this.queue.length >= MAX_QUEUE) return;
    // Rebuilt, so that nothing else that came along is kept.
    else if (m.t === 'sum' && Number.isSafeInteger(m.n) && Number.isSafeInteger(m.h)) this.queue.push({ t: 'sum', n: m.n, h: m.h });
    // The same players with the same wardens, or this page's own player could vanish, and others would have no model.
    else if (m.t === 'state' && this.match && isGameState(m.state) && isSameMatch(m.state, this.match.state)) this.queue.push({ t: 'state', state: m.state });
    else if (m.t === 'tick' && Number.isSafeInteger(m.n) && Array.isArray(m.c)) {
      const c = m.c.slice(0, MAX_TICK_COMMANDS).flatMap((raw) => (Number.isInteger(raw?.player) ? cleanCommand(raw, raw.player) ?? [] : []));
      this.loading = null;
      this.queue.push({ t: 'tick', n: m.n, c: thin(c) });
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
  /** False when that is too much at once. It shows here once the host has passed it on. */
  say(to: ChatTo, text: string): boolean {
    if (!this.chat.take()) return false;
    this.tell({ t: 'chat', to, text });
    return true;
  }
  /** Tells the host how far this computer is with loading. Call it as often as you like. */
  load(share: number, now = Date.now()) {
    if (share <= this.told.share || (share < 1 && now - this.told.at < LOAD_EVERY * 1000)) return;
    this.told = { share, at: now };
    this.tell({ t: 'load', share });
  }
  takeSeat(seat: number) { this.tell({ t: 'seat', seat }); }
  chooseWarden(warden: WardenId | null) { this.tell({ t: 'warden', warden }); }
  chooseMercs(mercs: readonly MercKind[]) { this.tell({ t: 'mercs', mercs }); }
  ping() { this.tell({ t: 'ping' }); }
  close() { this.link.onClose = () => {}; this.link.close(); }
  private tell(m: ToHost) { this.link.send(JSON.stringify(m)); }
}

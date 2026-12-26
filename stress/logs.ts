// What the stress test writes down besides the frame rate: where stutters come from, how evenly the picture runs, what a match
// sends over the network, and whether another computer plays the same match in the same way.

import { DT } from '../src/sim/balance';
import { botCommands } from '../src/sim/bot';
import { createGame, step, type GameState } from '../src/sim/game';
import { WARDEN_IDS } from '../src/sim/wardens';
import { cleanCode, joinRoom, openRoom } from '../src/net/peer';
import { checksum, GuestRoom, HostRoom, type Link } from '../src/net/room';
import { isGameState } from '../src/net/check';

export const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
export const share = (l: number[], p: number) => (l.length ? [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * p))] : 0);
const ms = (n: number) => `${n.toFixed(n < 10 ? 1 : 0)} ms`;
const kb = (n: number) => (n < 1024 ? `${Math.round(n)} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
/** Let the browser show the picture and react to clicks. */
export const breathe = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
/** Megabytes the page's scripts use. Only Chrome and Edge tell. */
export const heap = () => { const m = (performance as { memory?: { usedJSHeapSize: number } }).memory; return m ? m.usedJSHeapSize / 1048576 : null; };

// ---------------------------------------------------------------- the computer

/** So that results from before and after a change can be told apart. */
const VERSION_NAME = 'after optimizing, 26 December 2026';

export async function machine(gl: WebGLRenderingContext | WebGL2RenderingContext, card: string): Promise<string[][]> {
  const nav = navigator as Navigator & { deviceMemory?: number; getBattery?: () => Promise<{ charging: boolean; level: number }>; userAgentData?: { platform: string; brands: Array<{ brand: string; version: string }> } };
  const battery = await nav.getBattery?.().catch(() => null);
  const line = ((nav as { connection?: unknown }).connection ?? null) as { effectiveType?: string; rtt?: number; downlink?: number } | null;
  return [
    ['Version of the game', VERSION_NAME],
    ['Graphics', card],
    ['Browser', nav.userAgent],
    ['Processor threads', String(nav.hardwareConcurrency ?? 'unknown')],
    ['Memory', nav.deviceMemory ? `${nav.deviceMemory} GB or more` : 'not told by this browser'],
    ['Screen', `${screen.width} x ${screen.height}, window ${innerWidth} x ${innerHeight}, ${devicePixelRatio.toFixed(2)} pixels each`],
    ['Refresh rate', `${await refreshRate()} Hz`],
    ['Power', battery ? (battery.charging ? 'plugged in' : `on battery, ${Math.round(battery.level * 100)}%`) : 'not told by this browser'],
    ['Graphics limits', `texture ${gl.getParameter(gl.MAX_TEXTURE_SIZE)}, vertex numbers ${gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS)}, timer ${gl.getExtension('EXT_disjoint_timer_query_webgl2') ? 'yes' : 'no'}, hardware ${/swiftshader|llvmpipe|software|basic render/i.test(card) ? 'NO, the processor draws' : 'yes'}`],
    ['Connection, as the browser guesses', line?.effectiveType ? `${line.effectiveType}, ${line.rtt} ms, ${line.downlink} Mbit/s` : 'not told by this browser'],
  ];
}

/** Pictures the screen shows a second, from an empty page. */
export function refreshRate(): Promise<number> {
  return new Promise((resolve) => {
    const gaps: number[] = [];
    let last = 0;
    const tick = (now: number) => {
      if (last) gaps.push(now - last);
      last = now;
      if (gaps.length < 40) requestAnimationFrame(tick); else resolve(Math.round(1000 / share(gaps, 0.5)));
    };
    requestAnimationFrame(tick);
    setTimeout(() => resolve(0), 5000); // a hidden window shows nothing
  });
}

// ---------------------------------------------------------------- stutters

/** One frame, taken apart. The parts are milliseconds. */
export interface Frame { at: number; total: number; rules: number; update: number; draw: number; card: number; programs: number; uploads: number; heap: number | null; casts: string[] }

/** The frames that took far longer than usual, and what was new in them. */
export function stutters(frames: Frame[]): { count: number; rows: string[][] } {
  const usual = share(frames.map((f) => f.total), 0.5);
  const limit = Math.max(usual * 2.5, usual + 8);
  const slow = frames.map((f, i) => ({ f, was: frames[i - 1] })).filter(({ f, was }) => was && f.total > limit);
  const rows = slow.sort((a, b) => b.f.total - a.f.total).slice(0, 5).map(({ f, was }) => {
    const parts: Array<[string, number]> = [['rules', f.rules], ['updating the board', f.update], ['drawing', f.draw], ['graphics card', f.card]];
    const why = [
      f.programs > was.programs && `${f.programs - was.programs} new shaders`,
      f.uploads > was.uploads + 3 && `${f.uploads - was.uploads} new shapes or pictures`,
      f.heap !== null && was.heap !== null && was.heap - f.heap > 3 && `memory cleaned up, ${Math.round(was.heap - f.heap)} MB`,
      f.casts.length && `cast: ${[...new Set(f.casts)].slice(0, 6).join(', ')}`,
    ].filter(Boolean).join('; ');
    const [worst, took] = parts.sort((a, b) => b[1] - a[1])[0];
    return [`${f.at.toFixed(1)} s`, ms(f.total), `${worst} ${ms(took)}`, why || 'nothing new'];
  });
  return { count: slow.length, rows };
}

/** The abilities that were cast just before slow frames more often than before others. */
export function suspects(rounds: Frame[][]): string {
  const [slow, all] = [new Map<string, number>(), new Map<string, number>()];
  let [n, m] = [0, 0];
  for (const frames of rounds) {
    const limit = Math.max(share(frames.map((f) => f.total), 0.5) * 1.8, 8);
    frames.forEach((f, i) => {
      const casts = new Set([...f.casts, ...(frames[i - 1]?.casts ?? [])]);
      const bad = f.total > limit;
      n++; if (bad) m++;
      for (const c of casts) { all.set(c, (all.get(c) ?? 0) + 1); if (bad) slow.set(c, (slow.get(c) ?? 0) + 1); }
    });
  }
  if (!m) return 'none';
  return [...slow].map(([c, k]) => ({ c, k, lift: (k / all.get(c)!) / (m / n) })).filter((x) => x.k >= 3 && x.lift > 1.5).sort((a, b) => b.lift - a.lift).slice(0, 8)
    .map((x) => `${x.c} (${x.lift.toFixed(1)} times as often)`).join(', ') || 'none stands out';
}

/** Whether a computer got slower over a round, as one does that gets hot. */
export const drift = (l: number[]) => { const k = Math.floor(l.length / 3); return k < 5 ? 0 : (mean(l.slice(-k)) / mean(l.slice(0, k)) - 1) * 100; };

/** Times the graphics card without waiting for it, where the browser allows that. */
export class CardTimer {
  private gl: WebGL2RenderingContext;
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private open: WebGLQuery[] = [];
  readonly took: number[] = [];
  constructor(gl: WebGLRenderingContext | WebGL2RenderingContext) { this.gl = gl as WebGL2RenderingContext; this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); }
  get works() { return !!this.ext; }
  begin() {
    if (!this.ext) return;
    this.open.push(this.gl.createQuery()!);
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.open.at(-1)!);
  }
  end() {
    if (!this.ext) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    while (this.open.length && this.gl.getQueryParameter(this.open[0], this.gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.open.shift()!;
      if (!this.gl.getParameter(this.ext.GPU_DISJOINT_EXT)) this.took.push(this.gl.getQueryParameter(q, this.gl.QUERY_RESULT) / 1e6);
      this.gl.deleteQuery(q);
    }
  }
}

// ---------------------------------------------------------------- what a match sends

/** Counts the characters of every message by its kind. All of them are plain letters, so that is also the bytes. */
class Meter {
  kinds = new Map<string, { n: number; bytes: number; most: number }>();
  add(text: string) {
    const kind = /^\{"t":"(\w+)"/.exec(text)?.[1] ?? 'other';
    const k = this.kinds.get(kind) ?? { n: 0, bytes: 0, most: 0 };
    k.n++; k.bytes += text.length; k.most = Math.max(k.most, text.length);
    this.kinds.set(kind, k);
  }
  get bytes() { return [...this.kinds.values()].reduce((a, k) => a + k.bytes, 0); }
  /** Per second of a match. */
  tell(seconds: number, skip: string[] = []) {
    return [...this.kinds].filter(([k]) => !skip.includes(k)).sort((a, b) => b[1].bytes - a[1].bytes)
      .map(([k, v]) => `${WORDS[k] ?? k} ${kb(v.bytes / seconds)} a second (${(v.n / seconds).toFixed(1)} messages, largest ${kb(v.most)})`).join('; ') || 'nothing';
  }
}
const WORDS: Record<string, string> = { tick: 'commands of each tick', sum: 'checks', cmd: 'own commands', state: 'whole match', start: 'start of the match', lobby: 'room', load: 'loading', ping: 'pings', hello: 'greeting', resync: 'asking for the whole match', seat: 'seats', warden: 'wardens' };

async function squeezed(text: string): Promise<number | null> {
  if (typeof CompressionStream === 'undefined') return null;
  return (await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()).byteLength;
}

/** Two ends of a connection inside this page. */
function pair(up: Meter, down: Meter): [Link, Link] {
  const make = (): Link => ({ send: () => {}, close: () => {}, onMessage: () => {}, onClose: () => {} });
  const [host, guest] = [make(), make()];
  host.send = (t) => { down.add(t); guest.onMessage(t); };
  guest.send = (t) => { up.add(t); host.onMessage(t); };
  return [host, guest];
}

/** Plays `seconds` of an online match with a host and three guests, all in this page, as fast as it goes. The guests give the commands a computer player would. */
export async function traffic(seconds: number, say: (text: string) => void): Promise<string[][]> {
  const [up, down] = [new Meter(), new Meter()];
  const host = new HostRoom('STRESS', 'Host');
  const guests = [1, 2, 3].map((i) => {
    // Only the first guest is counted, because all get the same.
    const [a, b] = pair(i === 1 ? up : new Meter(), i === 1 ? down : new Meter());
    host.addLink(a);
    return new GuestRoom(b, `Guest ${i}`, `stress-test-guest-${i}`);
  });
  host.set({ skill: 'normal' });
  host.start();
  while (host.loading) { guests.forEach((g) => g.load(1)); host.wait(1, 1); }
  const [hosting, playing, summing]: number[][] = [[], [], []];
  let most = 0;
  let shown = performance.now();
  const ticks = Math.round(seconds / DT);
  let ran = 0;
  for (; ran < ticks && !host.match!.state.winner; ran++) {
    guests.forEach((g) => { g.send(botCommands(g.match!.state, g.match!.me, 'normal')); if (ran % 20 === 0) g.ping(); });
    const before = down.bytes;
    let t = performance.now();
    host.tick(botCommands(host.match!.state, host.match!.me, 'normal'));
    hosting.push(performance.now() - t);
    most = Math.max(most, down.bytes - before);
    t = performance.now();
    guests[0].advance(() => {});
    playing.push(performance.now() - t);
    guests[1].advance(() => {});
    guests[2].advance(() => {});
    if (ran % 40 === 0) { t = performance.now(); checksum(host.match!.state); summing.push(performance.now() - t); }
    if (performance.now() - shown > 100) { say(`Minute ${(ran * DT / 60).toFixed(1)} of an online match`); await breathe(); shown = performance.now(); }
  }
  const played = ran * DT;
  const { state } = host.match!;
  let t = performance.now();
  const text = JSON.stringify({ ...state, events: [] });
  const wrote = performance.now() - t;
  t = performance.now();
  const back: unknown = JSON.parse(text);
  const good = isGameState(back);
  const read = performance.now() - t;
  const small = await squeezed(text);
  const biggest = Object.entries(state).map(([k, v]) => [k, (JSON.stringify(v) ?? '').length] as const).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} ${kb(n)}`).join(', ');
  const once = ['start', 'lobby', 'load', 'hello', 'state'];
  const steady = (m: Meter) => [...m.kinds].filter(([k]) => !once.includes(k)).reduce((a, [, v]) => a + v.bytes, 0) / played;
  return [
    ['Match played', `${(played / 60).toFixed(1)} minutes, 4 players, ${state.units.length} units at the end`],
    ['Host to each guest', `${kb(steady(down))} a second, most in one tick ${kb(most)}`],
    ['Each guest to the host', `${kb(steady(up))} a second`],
    ['Host uploads with 3 guests, with 7 guests', `${kb(steady(down) * 3)} and about ${kb(steady(down) * 7)} a second`],
    ['Host to guest, by kind', down.tell(played, once)],
    ['Guest to host, by kind', up.tell(played, once)],
    ['Whole match, sent when someone joins or drifts', `${kb(text.length)}${small === null ? '' : `, ${kb(small)} if it were squeezed`}. Most of it: ${biggest}`],
    ['Writing and reading the whole match', `${ms(wrote)} and ${ms(read)}${good ? '' : ', and it was REFUSED'}`],
    ['One tick for the host', `${mean(hosting).toFixed(2)} ms, slowest 1% ${share(hosting, 0.99).toFixed(2)}, worst ${share(hosting, 1).toFixed(1)} (of 50 ms there are)`],
    ['One tick for a guest', `${mean(playing).toFixed(2)} ms, slowest 1% ${share(playing, 0.99).toFixed(2)}, worst ${share(playing, 1).toFixed(1)}`],
    ['One check', `${mean(summing).toFixed(2)} ms`],
    ['Asked for the whole match again', `${up.kinds.get('resync')?.n ?? 0} times`],
  ];
}

/** The same match on every computer, with a number that says how it went. If two computers show different ones, they would drift apart online. */
export async function fingerprint(seconds: number, say: (text: string) => void): Promise<string> {
  const teams = (['good', 'good', 'evil', 'evil'] as const);
  const sums: string[] = [];
  let shown = performance.now();
  // Every warden gets a turn.
  for (let game = 0; game < 5; game++) {
    const s: GameState = createGame([...teams], WARDEN_IDS.slice(game * 4, game * 4 + 4));
    for (let n = 1; n <= seconds / DT; n++) {
      step(s, s.players.flatMap((p) => botCommands(s, p.id, 'normal')));
      if (performance.now() - shown > 100) { say(`The same match on every computer, ${game + 1} of 5`); await breathe(); shown = performance.now(); }
    }
    sums.push(checksum(s).toString(36));
  }
  return sums.join(' ');
}

// ---------------------------------------------------------------- two computers

export interface Online { start(): void; stop(): void; status(): string; code: string; ready(): boolean; host: boolean; state(): GameState | null; tick(): boolean; rows(): Promise<string[][]> }

/** A real online match with someone else's stress test. Both sides write down how it went. */
export async function online(code: string | null, name: string): Promise<Online> {
  const [sent, got] = [new Meter(), new Meter()];
  /** When each tick of the host arrived, and for how many ticks nothing was there to play. */
  const came: number[] = [];
  const answers: number[] = [];
  let [empty, played, caught, begun, waiting, beats] = [0, 0, 0, 0, 0, 0];
  const links: Link[] = [];
  const watch = (link: Link) => {
    links.push(link);
    const send = link.send.bind(link);
    link.send = (t) => { sent.add(t); send(t); };
    return link;
  };
  /** Listens along. Call it once the room has put its own ear on the link. */
  const listen = (link: Link) => {
    const ear = link.onMessage;
    link.onMessage = (t) => { got.add(t); if (t.startsWith('{"t":"tick"')) came.push(performance.now()); ear(t); };
  };
  const probe = async () => {
    for (const l of links) for (const r of (await l.stats?.())?.values() ?? []) if (r.type === 'candidate-pair' && r.nominated && r.currentRoundTripTime) answers.push(r.currentRoundTripTime * 1000);
  };
  const timer = setInterval(() => void probe(), 1000);

  const routes = async () => {
    const out: string[] = [];
    let backlog = 0;
    for (const l of links) {
      backlog = Math.max(backlog, l.backlog?.() ?? 0);
      const all = await l.stats?.();
      if (!all) continue;
      for (const r of all.values()) if (r.type === 'candidate-pair' && r.nominated) {
        // Only the kind of route. The addresses are nobody's business.
        const kind = (id: string) => (all.get(id) as { candidateType?: string; protocol?: string } | undefined);
        const [a, b] = [kind(r.localCandidateId), kind(r.remoteCandidateId)];
        const how = [a, b].some((x) => x?.candidateType === 'relay') ? 'through a relay' : [a, b].every((x) => x?.candidateType === 'host') ? 'direct, same network' : 'direct, over the internet';
        out.push(`${how} (${a?.protocol ?? '?'}), ${kb(r.bytesSent)} sent and ${kb(r.bytesReceived)} received with everything around it`);
      }
    }
    return { out: out.length ? out.join('; ') : 'not told by this browser', backlog };
  };
  const report = async (more: string[][]) => {
    const seconds = Math.max(1, (performance.now() - begun) / 1000);
    const gaps = came.slice(1).map((t, i) => t - came[i]);
    const { out, backlog } = await routes();
    const once = ['start', 'lobby', 'load', 'hello', 'state'];
    return [
      ['Route', out],
      ['There and back', answers.length ? `average ${ms(mean(answers))}, best ${ms(share(answers, 0))}, worst ${ms(share(answers, 1))}` : 'not told by this browser'],
      ['Sent', sent.tell(seconds, once)],
      ['Received', got.tell(seconds, once)],
      ['Waiting to be sent at the end', kb(backlog)],
      ...links.filter((l) => l.saved?.from).map((l): [string, string] => ['Whole match, sent squeezed', `${kb(l.saved!.to)} instead of ${kb(l.saved!.from)}`]),
      ...(gaps.length ? [['Time between ticks (50 ms is perfect)', `average ${ms(mean(gaps))}, slowest 5% ${ms(share(gaps, 0.95))}, slowest 1% ${ms(share(gaps, 0.99))}, worst ${ms(share(gaps, 1))}`]] : []),
      ...more,
    ];
  };

  if (code === null) {
    const room = new HostRoom('', name);
    const door = await openRoom((link) => { room.addLink(watch(link)); listen(link); });
    room.lobby.code = door.code;
    return {
      host: true, code: door.code, ready: () => room.lobby.seats.filter(Boolean).length > 1,
      status: () => `${room.lobby.seats.filter(Boolean).length - 1} connected`,
      start: () => { room.set({ skill: 'normal' }); room.start(); while (room.loading && waiting++ < 1000) room.wait(1, 0.1); begun = performance.now(); },
      state: () => room.match?.state ?? null,
      tick: () => { if (!room.match || room.match.state.winner) return false; room.sweep(); room.tick(botCommands(room.match.state, room.match.me, 'normal')); played++; return true; },
      rows: () => report([['Ticks played', String(played)], ['Guests that drifted and asked again', `${got.kinds.get('resync')?.n ?? 0} times`]]),
      stop: () => { clearInterval(timer); room.close(); door.close(); },
    };
  }
  const link = watch(await joinRoom(cleanCode(code)));
  const room = new GuestRoom(link, name, crypto.randomUUID());
  listen(link);
  let refused = '';
  room.onRefused = (why) => { refused = why; };
  room.onClose = () => { refused ||= 'The other computer closed the connection'; };
  return {
    host: false, code: cleanCode(code), ready: () => !!room.match,
    status: () => refused || (room.match ? 'Playing' : room.lobby ? 'Connected. The other computer starts the match' : 'Connecting'),
    start: () => { begun = performance.now(); },
    state: () => room.match?.state ?? null,
    tick: () => {
      if (!room.match || refused) return false;
      if (beats++ % 20 === 0) room.ping();
      room.send(botCommands(room.match.state, room.match.me, 'normal'));
      let ran = 0;
      room.advance(() => { ran++; });
      played += ran;
      if (!ran) empty++;
      if (ran > 1) caught++;
      return true;
    },
    rows: () => report([
      ['Ticks played', String(played)],
      ['Moments with nothing to play yet (the game stands still for 50 ms)', String(empty)],
      ['Times it had to catch up', String(caught)],
      ['Drifted and asked for the whole match again', `${sent.kinds.get('resync')?.n ?? 0} times`],
    ]),
    stop: () => { clearInterval(timer); room.close(); },
  };
}

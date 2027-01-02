// Puts far more on the board than a match ever could and measures the frame rate. Every frame is timed until the
// graphics card has finished it, so a screen's own limit doesn't hide anything.

import '../src/sim/today';
import { Group, MeshBasicMaterial } from 'three';
import { ARMY_MAX, BUILDINGS, DT, HERO, WORKER, type BuildingKind, type SoldierKind } from '../src/sim/balance';
import { addUnit, createGame, heroOf, isAlive, step, strike, type Command, type Unit } from '../src/sim/game';
import { BASES, CIRCLES, type Point, type Team } from '../src/sim/map';
import { SLOTS, WARDEN_IDS, type WardenId } from '../src/sim/wardens';
import { Rehearsal } from '../src/view/rehearse';
import { QUALITY, SceneView } from '../src/view/scene';
import { TeamSight } from '../src/view/sight';
import { Terrain } from '../src/view/terrain';
import { loadLand } from '../src/view/land';
import { loadBuildings } from '../src/view/painted-buildings';
import { loadTroops } from '../src/view/troops';
import { breathe, CardTimer, drift, fingerprint, heap, machine, online, share, stutters, suspects, traffic, type Frame, type Online } from './logs';

interface Round {
  name: string; about: string; wardens: number;
  /** Soldiers of both teams together. Whoever dies is replaced at once. */
  soldiers: number;
  workers?: number;
  /** A building on every circle that takes one. */
  built?: boolean;
  /** The game may lower its picture quality, as it does in a match. */
  adapts?: boolean;
  /** Everyone falls and comes back this often, in seconds. */
  dies?: number;
  calm?: boolean;
}
const ROUNDS: Round[] = [
  { name: 'Quiet board', about: 'nobody fights, for comparison', wardens: 4, soldiers: 0, calm: true },
  { name: 'Fullest real match', about: 'the most the rules allow', wardens: 4, soldiers: ARMY_MAX * 4, workers: WORKER.max, built: true },
  { name: 'Same match, as in the game', about: 'the picture quality adapts to your computer, as it does in a real match', wardens: 4, soldiers: ARMY_MAX * 4, workers: WORKER.max, built: true, adapts: true },
  { name: 'All 20 wardens', about: 'everyone casts everything', wardens: 20, soldiers: 0 },
  { name: 'Mass deaths', about: 'all 20 die and come back, over and over', wardens: 20, soldiers: 40, dies: 4 },
  { name: 'Overkill', about: '40 wardens and 400 soldiers in one pile', wardens: 40, soldiers: 400, workers: WORKER.max, built: true },
];
const LOWEST = 30; // the ramp stops below this many frames a second
const RAMP = { wardens: 10, soldiers: 50, steps: 12 };
interface Result { round: Round; frame: number[]; script: number[]; triangles: number; calls: number; quality: string; frames: Frame[] }

const MIX: SoldierKind[] = ['footman', 'spearman', 'archer', 'cavalry'];
/** Open ground beside Good's base. */
const MIDDLE: Point = { x: -144, z: 144 };
/** Things that would keep a warden from casting. */
const HINDERS = ['stun', 'root', 'silence', 'slow'] as const;

const option = (name: string, usual: number) => Number(new RegExp(`${name}=([\\d.]+)`).exec(location.hash)?.[1] ?? usual);
/** Seconds each round takes. Settings go in the address, such as #seconds=5&sharp=1. */
const seconds = option('seconds', 15);
const sharp = option('sharp', 1);

const canvas = document.getElementById('view') as HTMLCanvasElement;
const box = document.getElementById('box')!;
const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
const fps = (ms: number) => (1000 / ms).toFixed(ms > 100 ? 1 : 0);
/** Minimum, maximum and average frame rate. The average is all frames over all the time they took. */
const rates = (l: number[]) => ({ min: fps(l.reduce((a, b) => Math.max(a, b))), max: fps(l.reduce((a, b) => Math.min(a, b))), average: fps(mean(l)), low: fps(share(l, 0.99)) });

const problems: string[] = [];
const note = (what: unknown) => { const text = String(what); if (!problems.includes(text)) problems.push(text); };
addEventListener('error', (e) => note(e.message));
addEventListener('unhandledrejection', (e) => note(e.reason));
canvas.addEventListener('webglcontextlost', () => note('The graphics card gave up and dropped the picture'));

await Promise.all([loadTroops(), loadBuildings(), loadLand()]);
const sight = new TeamSight();
sight.play(createGame(['good', 'good', 'evil', 'evil']), 'good');
const terrain = new Terrain();
const view = new SceneView(canvas, terrain, sight);
const FULL = { ...QUALITY[0], sharpness: sharp };
view['quality'] = FULL;
view.patient = true; // every round but one is drawn at the same quality
view.resize();
addEventListener('resize', () => view.resize());
const gl = view.renderer.getContext();
const pixel = new Uint8Array(4);

function setUp(round: Round, only: WardenId | null = null) {
  const teams = Array.from({ length: round.wardens }, (_, i): Team => (i % 2 ? 'evil' : 'good'));
  const wardens = teams.map((_, i): WardenId => only ?? WARDEN_IDS[i % WARDEN_IDS.length]);
  const s = createGame(teams, wardens);
  const homes = new Map<number, Point>();
  s.players.forEach((p, i) => {
    // Two crowds facing each other, a few rows deep.
    const [row, seat] = [Math.floor(i / 2 / 5), Math.floor(i / 2) % 5];
    const side = p.team === 'good' ? -1 : 1;
    const home = { x: MIDDLE.x + side * (5 + row * 4.5), z: MIDDLE.z + (seat - (Math.min(round.wardens / 2, 5) - 1) / 2) * 5 };
    const hero = heroOf(s, p.id);
    homes.set(hero.id, home);
    Object.assign(hero, home, { facing: (-side * Math.PI) / 2 });
    p.level = 10;
    for (const k of SLOTS) p.spells[k] = 1;
    // No match has more than four players' worth of workers.
    if (i < 4) for (let w = WORKER.startCount; w < (round.workers ?? 0); w++) addUnit(s, 'worker', p.team, p.id, BASES[p.team]);
  });
  if (round.wardens > 4) s.units = s.units.filter((u) => u.kind !== 'worker' || u.owner! < 4);
  if (round.built) for (const c of CIRCLES) {
    const kinds: BuildingKind[] = c.large ? ['tower'] : ['barracks', 'workshop', 'storehouse'];
    const kind = kinds[CIRCLES.indexOf(c) % kinds.length];
    const team: Team = Math.hypot(c.x - BASES.good.x, c.z - BASES.good.z) < Math.hypot(c.x - BASES.evil.x, c.z - BASES.evil.z) ? 'good' : 'evil';
    if (s.buildings.some((b) => Math.hypot(b.x - c.x, b.z - c.z) < c.radius)) continue;
    s.buildings.push({ id: s.nextId++, kind, team, owner: team === 'good' ? 0 : 1, x: c.x, z: c.z, hp: BUILDINGS[kind].hp, built: 1, level: 0, lane: 'top', queue: [], repeat: null, cooldown: 0, charges: 0, claim: null, camp: null });
  }
  sight.play(s, 'good');
  view.play(0, 'good');
  Object.assign(view.focus, MIDDLE);
  return { s, round, homes, time: 0, turns: s.players.map((_, i) => ({ next: i % 4, waited: 0 })) };
}
type Match = ReturnType<typeof setUp>;

const soldiersOf = (m: Match) => m.s.units.filter((u) => isAlive(u) && u.owner === null && MIX.includes(u.kind as SoldierKind) && u.camp === null);

/** Keeps both crowds full, healthy and fighting. */
function orders(m: Match): Command[] {
  const { s, round, homes, turns } = m;
  m.time += DT;
  for (const b of s.buildings) b.hp = BUILDINGS[b.kind].hp; // the match must not end
  if (round.calm) return [];

  const soldiers = soldiersOf(m);
  for (let n = soldiers.length; n < round.soldiers; n++) {
    const team: Team = soldiers.filter((u) => u.team === 'good').length * 2 <= soldiers.length ? 'good' : 'evil';
    const side = team === 'good' ? -1 : 1;
    const u = addUnit(s, MIX[n % MIX.length], team, null, { x: MIDDLE.x + side * (2 + Math.random() * 16), z: MIDDLE.z + (Math.random() - 0.5) * 44 });
    soldiers.push(u);
  }
  const fighters = [...soldiers, ...s.players.map((p) => heroOf(s, p.id)).filter(isAlive)];
  if (s.tick % 10 === 0) for (const u of soldiers) if (u.order.kind !== 'attack') {
    let [near, best] = [null as Unit | null, Infinity];
    for (const o of fighters) {
      const d = o.team === u.team ? Infinity : Math.hypot(o.x - u.x, o.z - u.z);
      if (d < best) [near, best] = [o, d];
    }
    if (near) u.order = { kind: 'attack', target: near.id };
  }

  const falls = !!round.dies && Math.floor(m.time / round.dies) !== Math.floor((m.time - DT) / round.dies);
  return s.players.flatMap((p, i): Command[] => {
    const hero = heroOf(s, p.id);
    const home = homes.get(hero.id)!;
    if (!isAlive(hero)) {
      // Fallen wardens come back halfway to the next time, right where they fight.
      if (hero.respawn > 0 && round.dies && m.time % round.dies > round.dies * 0.75) Object.assign(hero, home, { hp: hero.maxHp, respawn: 0 });
      else if (!round.dies) Object.assign(hero, home, { hp: hero.maxHp, respawn: 0 });
      return [];
    }
    const foe = heroOf(s, (i + 1) % s.players.length);
    if (falls) {
      hero.fx = {};
      hero.hp = 0.01;
      const by = isAlive(foe) ? foe : hero;
      strike(s, by, hero, 1e6, true);
      return [];
    }
    hero.hp = hero.maxHp;
    p.mana = HERO.mana;
    for (const h of HINDERS) delete hero.fx[h];
    const turn = turns[i];
    turn.waited += DT;
    if (p.busy || hero.dash || turn.waited < 0.2) return [];
    // Leaps carry them off, so they step back now and then.
    if (Math.hypot(hero.x - home.x, hero.z - home.z) > 14) Object.assign(hero, home, { path: [] });
    const slot = SLOTS[turn.next];
    turn.next = (turn.next + 1) % SLOTS.length;
    turn.waited = 0;
    p.cooldowns[slot] = 0;
    return [{ player: p.id, type: 'cast', spell: slot, x: foe.x, z: foe.z }];
  });
}

const rehearse = () => new Rehearsal(view.renderer, canvas, { group: new Group(), colorAt: (p) => terrain.colorAt(p) });

/** Back to the quality that all other rounds share. */
function best() {
  view['use'](FULL);
  view['settled'] = false;
  view['fewer'] = null;
}

let live: HTMLElement | null = null;
/** How often the window went out of sight, which stops browsers from showing anything. */
let away = 0;
document.addEventListener('visibilitychange', () => { if (document.hidden) away++; });
/** Lets the browser show the picture, and waits while the window is out of sight. Tells for how many milliseconds that was. */
async function show() {
  await breathe();
  const from = performance.now();
  if (document.hidden) {
    const said = live?.textContent;
    if (live) live.textContent = 'Paused. Bring this window to the front to go on';
    while (document.hidden) await new Promise((r) => document.addEventListener('visibilitychange', r, { once: true }));
    if (live) live.textContent = said ?? '';
  }
  const lost = performance.now() - from;
  // The first thing drawn after a picture was shown can wait for the screen. That isn't the game's doing, so it happens here, where nobody counts.
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  return lost;
}
/** The middle of what was measured, without the slowest tenth. Better than a single value in browsers that round to whole milliseconds. */
const typical = (all: number[]) => { const l = [...all].sort((a, b) => a - b); return mean(l.slice(0, Math.max(1, Math.ceil(l.length * 0.9)))); };
/** Plays one round in real time for `length` seconds. */
async function measure(round: Round, length: number): Promise<Result> {
  const m = setUp(round);
  const into: Result = { round, frame: [], script: [], triangles: 0, calls: 0, quality: '', frames: [] };
  const { memory, programs } = view.renderer.info;
  view.sync(m.s);
  view.patient = !round.adapts;
  let [owed, last, start, told] = [0, 16, 0, 0];
  const warm = round.adapts ? 8 : 1.5; // adapting takes a while, and everything is drawn for the first time in here
  let began = performance.now();
  let shown = began;
  // On a very slow machine a round still gets a few frames.
  for (let frames = 0; ; frames++) {
    const from = performance.now();
    if (!start && (from - began) / 1000 >= warm && frames > 3) start = from;
    if (start && (from - start) / 1000 >= length && into.frame.length >= 5) break;
    const dt = Math.min(0.1, last / 1000); // the same limit as the game
    owed += dt;
    let [rules, update] = [0, 0];
    const casts: string[] = [];
    while (owed >= DT) {
      owed -= DT;
      const before = performance.now();
      const list = orders(m);
      for (const c of list) if (c.type === 'cast') casts.push(`${m.s.players[c.player].warden} ${c.spell.toUpperCase()}`);
      step(m.s, list);
      const between = performance.now();
      view.sync(m.s);
      rules += between - before;
      update += performance.now() - between;
    }
    // From close up, where few things fill the screen, to as far out as the game allows.
    view.zoom = 80 - 48 * Math.cos(((from - (start || from)) / 1000 / length) * Math.PI * 4);
    view.render(m.s, owed / DT, dt, null);
    const written = performance.now();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // waits for the graphics card
    const done = performance.now();
    last = done - from;
    if (start) {
      into.frame.push(last);
      into.script.push(written - from);
      into.frames.push({ at: (from - start) / 1000, total: last, rules, update, draw: written - from - rules - update, card: done - written, programs: programs?.length ?? 0, uploads: memory.geometries + memory.textures, heap: heap(), casts });
      into.triangles = Math.max(into.triangles, view.renderer.info.render.triangles);
      into.calls = Math.max(into.calls, view.renderer.info.render.calls);
      if (live && done - told > 250) {
        const r = rates(into.frame);
        live.textContent = `Now ${fps(last)}, min ${r.min}, max ${r.max}, average ${r.average} frames per second`;
        told = done;
      }
    }
    if (done - shown > 12) { const lost = await show(); began += lost; if (start) start += lost; shown = performance.now(); }
  }
  into.quality = `${canvas.width} x ${canvas.height}`;
  if (round.adapts) best();
  return into;
}

/** The fullest match the way the game itself shows it: one picture whenever the screen wants one, without waiting for the card. */
async function paced(length: number): Promise<string[][]> {
  const m = setUp(ROUNDS[1]);
  view.sync(m.s);
  view.patient = false;
  const card = new CardTimer(gl);
  const [gaps, script]: number[][] = [[], []];
  const steps: string[] = [];
  let began = performance.now();
  let [owed, last, seen] = [0, began, away];
  await new Promise<void>((resolve) => {
    const frame = () => {
      const now = performance.now();
      // No picture was wanted while the window was out of sight.
      if (seen !== away) { seen = away; began += now - last; last = now; requestAnimationFrame(frame); return; }
      const at = (now - began) / 1000;
      if (at > 3) gaps.push(now - last);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      owed += dt;
      while (owed >= DT) { owed -= DT; step(m.s, orders(m)); view.sync(m.s); }
      const q = `${QUALITY.indexOf(view['quality']) + 1 || 1}`;
      if (steps.at(-1)?.split(' ')[0] !== q) steps.push(`${q} at ${at.toFixed(0)} s`);
      card.begin();
      view.render(m.s, owed / DT, dt, null);
      card.end();
      if (at > 3) script.push(performance.now() - now);
      if (at < length + 3 || gaps.length < 5) requestAnimationFrame(frame); else resolve();
    };
    requestAnimationFrame(frame);
  });
  view.patient = true;
  const usual = share(gaps, 0.5);
  const quality = steps.join(', ');
  best();
  return [
    ['Frames per second', `${fps(mean(gaps))}, slowest 1% ${fps(share(gaps, 0.99))}`],
    ['Uneven frames (more than half again as long as usual)', `${(gaps.filter((g) => g > usual * 1.5).length / gaps.length * 100).toFixed(1)}% of ${gaps.length}, usual ${usual.toFixed(1)} ms, worst ${share(gaps, 1).toFixed(0)} ms`],
    ['Processor part of a frame', `${mean(script).toFixed(1)} ms, slowest 1% ${share(script, 0.99).toFixed(1)} ms`],
    ['Graphics card part of a frame', card.took.length ? `${mean(card.took).toFixed(1)} ms, slowest 1% ${share(card.took, 0.99).toFixed(1)} ms` : 'not told by this browser'],
    [`Picture quality used (1 is best, ${QUALITY.length} lowest)`, quality],
  ];
}

/** What ten of the same warden cost while they cast everything, compared to an empty board. */
async function perWarden(length: number): Promise<string[][]> {
  const cost = async (only: WardenId | null) => {
    const round: Round = { name: '', about: '', wardens: only ? 10 : 2, soldiers: 0, calm: !only };
    const m = setUp(round, only);
    view.sync(m.s);
    if (!only) for (const p of m.s.players) Object.assign(heroOf(m.s, p.id), { x: BASES.evil.x, z: BASES.evil.z });
    view.zoom = 62;
    const took = { script: [] as number[], card: [] as number[], triangles: 0, calls: 0 };
    let owed = 0;
    let began = performance.now();
    for (let shown = began, last = 16; performance.now() - began < length * 1000 || took.card.length < 5;) {
      const from = performance.now();
      const dt = Math.min(0.1, last / 1000);
      owed += dt;
      while (owed >= DT) { owed -= DT; step(m.s, orders(m)); view.sync(m.s); }
      view.render(m.s, owed / DT, dt, null);
      const written = performance.now();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      last = performance.now() - from;
      took.script.push(written - from);
      took.card.push(from + last - written);
      took.triangles = Math.max(took.triangles, view.renderer.info.render.triangles);
      took.calls = Math.max(took.calls, view.renderer.info.render.calls);
      if (performance.now() - shown > 12) { began += await show(); shown = performance.now(); }
    }
    return took;
  };
  await cost(null);
  const empty = await cost(null);
  const rows: Array<{ sum: number; row: string[] }> = [];
  for (const id of WARDEN_IDS) {
    if (live) live.textContent = `${id[0].toUpperCase()}${id.slice(1)}`;
    const c = await cost(id);
    const [script, card] = [mean(c.script) - mean(empty.script), mean(c.card) - mean(empty.card)];
    rows.push({ sum: script + card, row: [id, `${(script + card).toFixed(1)} ms`, `${script.toFixed(1)} ms`, `${card.toFixed(1)} ms`, (c.triangles - empty.triangles).toLocaleString('en-US'), String(c.calls - empty.calls), `${share(c.script, 0.99).toFixed(0)} ms`] });
  }
  return rows.sort((a, b) => b.sum - a.sum).map((r) => r.row);
}

/** Freezes the fullest real match, leaves one thing out at a time, and tells how many milliseconds of each frame that saves. */
async function costs(length: number): Promise<string[][]> {
  const m = setUp(ROUNDS[1]);
  for (let i = 0; i < 60; i++) { step(m.s, orders(m)); view.sync(m.s); view.render(m.s, 1, DT, null); }
  view.zoom = 62;
  const frame = async (seconds: number) => {
    const took: number[] = [];
    let began = performance.now();
    for (let shown = began; performance.now() - began < seconds * 1000 || took.length < 5;) {
      const from = performance.now();
      view.render(m.s, 1, 0, null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      took.push(performance.now() - from);
      if (performance.now() - shown > 12) { began += await show(); shown = performance.now(); }
    }
    return typical(took);
  };
  const { shadowMap } = view.renderer;
  const units = view['units'];
  const quality = (q: Partial<typeof FULL>) => () => view['use']({ ...FULL, ...q });
  const parts: Array<[string, () => void, () => void]> = [
    ['Drawing the shadows', () => { shadowMap.enabled = false; }, () => { shadowMap.enabled = true; }],
    ['Fine shadows (4096 instead of 1024)', quality({ shadows: 1024 }), best],
    ['Edge smoothing by the card (4 samples)', quality({ samples: 0 }), best],
    ['Edge smoothing by FXAA', () => { view['smooth'].shows = false; }, () => { view['smooth'].shows = true; }],
    ['Half of the pixels', quality({ sharpness: sharp * Math.SQRT1_2 }), best],
    ['Detailed models', quality({ detail: 0.01 }), best],
    ...QUALITY.slice(1).map((q, i): [string, () => void, () => void] => [`Quality lowered ${i + 1} of ${QUALITY.length - 1}`, quality({ ...q, sharpness: q.sharpness * sharp }), best]),
    ['The board and its scenery', () => { terrain.group.visible = false; }, () => { terrain.group.visible = true; }],
    ['Everyone on the board', () => { view['units'] = new Map(); for (const d of units.values()) d.root.visible = false; }, () => { view['units'] = units; }],
    ['Light and paint (plain colors instead)', () => { view['scene'].overrideMaterial = PLAIN; }, () => { view['scene'].overrideMaterial = null; }],
  ];
  await frame(length);
  const rows: string[][] = [];
  for (const [name, off, on] of parts) {
    // Right before each one, because a computer that gets warm slows down.
    const all = await frame(length);
    off();
    await frame(length / 3);
    const without = await frame(length);
    on();
    await frame(length / 3);
    rows.push([name, `${(all - without).toFixed(1)} of ${all.toFixed(1)} ms`]);
  }
  return rows;
}
const PLAIN = new MeshBasicMaterial({ color: 0x889977 });

const HEAD = ['Round', 'Minimum', 'Maximum', 'Average', 'Slowest 1%', 'Processor part', 'Most triangles', 'Most draw calls', 'Picture'];
const rowOf = ({ round, frame, script, triangles, calls, quality }: Result) => {
  const r = rates(frame);
  return [round.name, r.min, r.max, r.average, r.low, `${mean(script).toFixed(1)} of ${mean(frame).toFixed(1)} ms`, triangles.toLocaleString('en-US'), String(calls), quality];
};
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', ...inside: Node[]) => {
  const e = document.createElement(tag);
  e.textContent = text;
  e.append(...inside);
  return e;
};
/** One part of the results. */
interface Section { name: string; about?: string; head?: string[]; rows: string[][] }
const written = (list: Section[]) => list.flatMap((s) => ['', `${s.name}:`, ...(s.head ? [s.head.join(' | ')] : []), ...s.rows.map((r) => r.join(' | '))]);
const shown = (s: Section): Node[] => [el('h2', s.name), ...(s.about ? [el('p', s.about)] : []), el('table', '', ...(s.head ? [el('tr', '', ...s.head.map((h) => el('th', h)))] : []), ...s.rows.map((r) => el('tr', '', ...r.map((c) => el('td', c)))))];
/** Saves the results as a file, with every single frame in it, for a closer look later. */
const save = (text: string, frames: unknown = null) => button('Save as a file', () => {
  const url = URL.createObjectURL(new Blob([frames ? `${text}\n\nEvery frame:\n${JSON.stringify(frames, (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v))}` : text], { type: 'text/plain' }));
  Object.assign(document.createElement('a'), { href: url, download: `stress test ${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
});
const button = (text: string, act: () => void) => { const b = el('button', text); b.onclick = act; return b; };

function begin(name: string, about: string) {
  live = el('p', 'Getting ready');
  live.id = 'live';
  box.replaceChildren(el('h1', name), el('p', `${about[0].toUpperCase()}${about.slice(1)}. Keep this window in front.`), live);
}

async function run() {
  problems.length = 0;
  const results: Result[] = [];
  const { memory } = view.renderer.info;
  begin('Getting ready', 'every warden and ability is drawn once, as the game does while its menu is open');
  const rehearsal = rehearse();
  while (rehearsal.next()) await breathe();
  await measure(ROUNDS[0], 0.5);
  const before = memory.geometries + memory.textures;
  for (const [i, round] of ROUNDS.entries()) {
    begin(`Round ${i + 1} of ${ROUNDS.length + 1}: ${round.name}`, round.about);
    results.push(await measure(round, seconds));
  }
  let last: Result | null = null;
  let broke = false;
  for (let i = 1; i <= RAMP.steps && !broke; i++) {
    const round: Round = { name: `${i * RAMP.wardens} wardens and ${i * RAMP.soldiers} soldiers`, about: `adding fighters until it drops under ${LOWEST} frames per second`, wardens: i * RAMP.wardens, soldiers: i * RAMP.soldiers };
    begin(`Round ${ROUNDS.length + 1} of ${ROUNDS.length + 1}: ${round.name}`, round.about);
    const r = await measure(round, Math.min(4, seconds));
    broke = 1000 / mean(r.frame) < LOWEST;
    if (!broke) last = r;
  }
  begin('What costs the most', 'one frozen moment, with one thing left out at a time. The picture will flicker');
  const parts = await costs(Math.min(1, seconds / 5));
  begin('As the game shows it', 'the fullest match again, one picture for each time the screen wants one');
  const even = await paced(Math.min(12, seconds));
  begin('Each warden by itself', 'ten of the same warden cast everything');
  const wardens = await perWarden(Math.min(1.5, seconds / 10));
  begin('Network', 'a whole online match inside this page, faster than real time. The picture stands still');
  const say = (t: string) => { if (live) live.textContent = t; };
  const sent = await traffic(option('match', 480), say);
  const same = await fingerprint(option('same', 90), say);
  await measure(ROUNDS[0], 0.5);
  const after = memory.geometries + memory.textures;
  live = null;

  const all = rates(results.flatMap((r) => r.frame));
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const card = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  const lines = [
    `All rounds together: minimum ${all.min}, maximum ${all.max}, average ${all.average} frames per second.`,
    last ? `${broke ? `Stays above ${LOWEST} frames per second with` : 'Never dropped under 30, even with'} ${last.round.name}.` : `Under ${LOWEST} frames per second even with ${RAMP.wardens} wardens and ${RAMP.soldiers} soldiers.`,
    `Shapes and pictures on the graphics card: ${before} before, ${after} after.`,
    problems.length ? `Problems: ${problems.join('; ')}` : 'Nothing crashed.',
    `Window of ${innerWidth} x ${innerHeight} at ${devicePixelRatio.toFixed(2)} screen pixels each. Graphics: ${card}`,
  ];
  const rows = results.map(rowOf);
  const table = el('table', '', el('tr', '', ...HEAD.map((h) => el('th', h))), ...rows.map((r) => el('tr', '', ...r.map((c) => el('td', c)))));
  const stalls = results.map((r) => ({ name: r.round.name, ...stutters(r.frames) }));
  const parted = results.map((r) => {
    const part = (k: 'rules' | 'update' | 'draw' | 'card') => `${mean(r.frames.map((f) => f[k])).toFixed(1)} ms`;
    const heaps = r.frames.map((f) => f.heap).filter((h) => h !== null);
    const slower = drift(r.frame);
    return [r.round.name, part('rules'), part('update'), part('draw'), part('card'), String(stalls.find((s) => s.name === r.round.name)!.count), `${slower > 0 ? '+' : ''}${slower.toFixed(0)}%`, heaps.length ? `${Math.min(...heaps).toFixed(0)} to ${Math.max(...heaps).toFixed(0)} MB` : 'not told'];
  });
  const sections: Section[] = [
    { name: 'This computer', rows: await machine(gl, card) },
    { name: 'Where the time of a frame goes', about: 'Averages. The last columns count frames that took far longer than usual, and tell how much slower the end of a round was than its start, which shows a computer getting hot.', head: ['Round', 'Rules of the game', 'Updating the board', 'Drawing', 'Waiting for the graphics card', 'Stutters', 'Slower at the end', 'Memory'], rows: parted },
    { name: 'The worst stutters', head: ['Round', 'When', 'Took', 'Longest part', 'New in that frame'], rows: stalls.flatMap((s) => s.rows.map((r) => [s.name, ...r])) },
    { name: 'Abilities cast just before stutters', rows: [['More often than others', suspects(results.map((r) => r.frames))]] },
    { name: 'As the game shows it', rows: even },
    { name: 'What each warden costs', about: 'Ten of the same warden casting everything, compared to an empty board, for each frame.', head: ['Warden', 'Together', 'Processor', 'Graphics card', 'Triangles', 'Draw calls', 'Slowest 1%, processor'], rows: wardens },
    { name: 'What an online match sends', rows: sent },
    { name: 'The same match on every computer', about: 'Five matches played from the same start. Every computer must show exactly the same code. If two differ, they would drift apart online.', rows: [['Code', same]] },
  ];
  const text = ['TableTop Titans stress test', [HEAD, ...rows].map((r) => r.join(' | ')).join('\n'), ...lines, 'What costs the most in one frame of the fullest match:', ...parts.map((r) => r.join(' | ')), ...written(sections)].join('\n');
  const copy = button('Copy the results', () => {
    void navigator.clipboard.writeText(text).then(() => { copy.textContent = 'Copied'; }, () => { copy.textContent = 'Copying is blocked here'; });
  });
  const said = lines.map((l) => el('p', l));
  if (problems.length) said[3].className = 'bad';
  box.replaceChildren(el('h1', 'Stress test results'), el('p', 'Frame rates are in frames per second. 60 or more is smooth. Only the round called “as in the game” lowers the picture quality when a computer struggles, as the real game does.'), table, ...said, el('h2', 'What costs the most in one frame of the fullest match'), el('table', '', ...parts.map((r) => el('tr', '', ...r.map((c) => el('td', c))))), ...sections.flatMap(shown), copy, save(text, results.map((r) => ({ round: r.round.name, frames: r.frames }))), button('Run again', () => void go()));
  Object.assign(window, { results, text });
}

const go = () => run().catch((e: unknown) => {
  box.replaceChildren(el('h1', 'The stress test stopped'), el('p', String(e)), button('Try again', () => void go()));
  Object.assign(window, { text: `Stopped: ${e instanceof Error ? e.stack : String(e)}` });
});

/** Plays an online match with another computer that has this page open, and writes down how the connection did. */
async function connect(code: string | null) {
  let link: Online;
  try {
    box.replaceChildren(el('h1', 'Connection test'), el('p', code === null ? 'Opening a room' : 'Looking for the other computer'));
    link = await online(code, code === null ? 'Host' : 'Guest');
  } catch (e) {
    return void box.replaceChildren(el('h1', 'Connection test'), el('p', e instanceof Error ? e.message : String(e)), button('Back', menu));
  }
  const length = option('online', 90);
  const said = el('p');
  let [began, last, owed, over] = [0, performance.now(), 0, false];
  const gaps: number[] = [];
  const go = button(`Start ${length} seconds of play`, () => { if (link.ready()) { link.start(); began = performance.now(); go.remove(); } });
  live = el('p', '');
  live.id = 'live';
  box.replaceChildren(el('h1', 'Connection test'), ...(link.host ? [el('p', 'Open this page on the other computer, choose “Join another computer” and type this code:'), Object.assign(el('p', link.code), { id: 'live' })] : []), said, live, ...(link.host ? [go] : []), button('Stop', () => { over = true; }));
  let state = link.state();
  const beat = () => {
    const now = performance.now();
    if (!link.host && !began && link.ready()) { link.start(); began = now; }
    owed += Math.min(2, (now - last) / 1000);
    if (began) gaps.push(now - last);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    while (owed >= DT) {
      owed -= DT;
      if (!began || over) continue;
      // The other side ends the match first, or the time is up.
      if (!link.tick()) over = now - began > 3000 || over;
      const fresh = link.state();
      if (fresh && fresh !== state) { state = fresh; sight.play(state, 'good'); view.play(0, 'good'); view.patient = false; }
      if (state) view.sync(state);
    }
    if (state) { Object.assign(view.focus, heroOf(state, 0)); view.render(state, owed / DT, dt, null); }
    said.textContent = link.status();
    if (began) live!.textContent = `${Math.max(0, length - (now - began) / 1000).toFixed(0)} seconds to go`;
    if (began && (now - began) / 1000 > length) over = true;
    if (!over) return void requestAnimationFrame(beat);
    void finish();
  };
  const finish = async () => {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const sections: Section[] = [{ name: 'This computer', rows: await machine(gl, info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown') }];
    if (began) {
      const rows = await link.rows();
      sections.unshift({ name: link.host ? 'This computer was the host' : 'This computer was the guest', rows: [...rows, ['Frames per second meanwhile', `${fps(mean(gaps))}, slowest 1% ${fps(share(gaps, 0.99))}`]] });
    }
    // The guest needs the last ticks before the room closes.
    setTimeout(() => link.stop(), 1500);
    best();
    view.patient = true;
    live = null;
    const text = ['TableTop Titans connection test', ...written(sections)].join('\n');
    const copy = button('Copy the results', () => void navigator.clipboard.writeText(text).then(() => { copy.textContent = 'Copied'; }, () => { copy.textContent = 'Copying is blocked here'; }));
    box.replaceChildren(el('h1', 'Connection test results'), ...sections.flatMap(shown), copy, save(text), button('Back', menu));
    Object.assign(window, { text });
  };
  requestAnimationFrame(beat);
}

if (location.hash.includes('test') && (location.protocol === 'file:' || location.hostname === 'localhost')) Object.assign(window, { stress: { view, ROUNDS, setUp, orders, measure, costs, paced, perWarden, step, rates, rehearse } });
else menu();

function menu() {
  const minutes = Math.ceil((ROUNDS.length * (seconds + 2) + 210) / 60);
  const code = Object.assign(el('input'), { placeholder: 'Code', maxLength: 8, size: 8 });
  box.replaceChildren(
    el('h1', 'Stress test'),
    el('p', `Six rounds, from a quiet board to 40 wardens and 400 soldiers in one pile. Then it adds fighters until your computer drops under ${LOWEST} frames per second. It takes about ${minutes} minutes.`),
    el('p', 'For the best numbers, close other heavy programs, plug in a laptop, and keep this window in front. Effects flash quickly.'),
    button('Start', () => void go()),
    el('h2', 'Connection test'),
    el('p', 'Two computers with this page open play a short online match and write down how the connection did.'),
    button('Be the host', () => void connect(null)), code, button('Join another computer', () => { if (code.value.trim()) void connect(code.value); }),
  );
}

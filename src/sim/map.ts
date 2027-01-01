// The fixed battlefield. Good's base is bottom-left and Evil's is top-right.
// The shape of the ground comes from layout.ts, which holds Good's half. Turning
// that half around the centre makes Evil's, so both teams get exactly the same map.

import { FOUNTAIN, LARGE_NODE, NODE, RESOURCES, XP_CAMP, XP_FOES, type BuffKind, type Resource } from './balance';
import * as layout from './layout';

export type Team = 'good' | 'evil';
export interface Point { x: number; z: number }
export type Ground = 'high' | 'trail' | 'lane' | 'water' | 'grass' | 'base';

type Spots = ReadonlyArray<readonly number[]>;
/** layout.ts holds Good's half. A map whose halves differ lists the whole board instead, and may move Evil's own places. */
export interface Layout {
  GROUND: readonly string[];
  BASE: readonly number[]; FOUNTAIN: readonly number[]; TOP_LANE: Spots;
  EVIL_BASE?: readonly number[]; EVIL_FOUNTAIN?: readonly number[]; BOTTOM_LANE?: Spots; OGRES?: Spots;
  TOWERS: Spots; GATES: Spots; PLOTS: Spots; WELLS: Spots; SMALL_CAMPS: Spots; LARGE_CAMPS: Spots; RICH_CAMPS: Spots;
  MINES: Spots; BUSHES: Spots; TREES: Spots; LARGE_FOOD: Spots; LARGE_WOOD: Spots; LARGE_GOLD: Spots; RESOURCE_CAMPS: Spots; XP_CAMPS?: Spots;
}
const L: Layout = layout;
const WHOLE = L.GROUND.length === L.GROUND[0].length;

/** Board units per layout.ts unit. Raise it to make the whole battlefield bigger. */
export const SCALE = 2;
const SIZE = L.GROUND[0].length;
export const HALF = (SIZE * SCALE) / 2;

export interface NodeSpot extends Point { id: number; res: Resource; amount: number; radius: number; endless: boolean }
/** What a team can capture at a camp: soldiers for hire, raids on enemy camps, a stream of gold, or a pile of one resource. */
export type Outpost = 'mercs' | 'raiders' | 'guardhouse' | 'supplies';
/** `crew` names everyone at an experience camp. Elsewhere all are of the camp's kind. */
export interface CampSpot extends Point { id: number; kind: 'goblin' | 'raider' | 'brute' | 'boss' | 'xp'; crew?: Array<(typeof XP_FOES)[number]>; size: number; buff: BuffKind | null; outpost: Outpost | null; holds: Resource | null }

/** Not with Math.hypot: that is slow, and browsers round it differently, which would let two copies of a match drift apart. */
export const dist = (a: Point, b: Point) => { const [x, z] = [a.x - b.x, a.z - b.z]; return Math.sqrt(x * x + z * z); };
const turn = (p: Point): Point => ({ x: -p.x, z: -p.z });
const pt = ([x, z]: readonly number[]): Point => ({ x: x * SCALE, z: z * SCALE });
/** A list for Good's half, with Evil's copy of each entry after it. */
const both = (list: Spots) => (WHOLE ? list.map(pt) : list.map(pt).flatMap((p) => [p, turn(p)]));

export const BASES: Record<Team, Point> = { good: pt(L.BASE), evil: L.EVIL_BASE ? pt(L.EVIL_BASE) : turn(pt(L.BASE)) };

/** The shop in each fountain, at the high ground away from the way out. Nobody can walk through it. */
export const SHOP_RADIUS = 2.4;
export const shopOf = (team: Team): Point => {
  const [x, z] = team === 'good' ? [-10.6, -4.6] : [3.8, -11];
  return { x: FOUNTAINS[team].x + x, z: FOUNTAINS[team].z + z };
};
/** The middle of each fountain, a circle FOUNTAIN.reach wide to every side. High ground runs around it, except towards the base. */
export const FOUNTAINS: Record<Team, Point> = { good: pt(L.FOUNTAIN), evil: L.EVIL_FOUNTAIN ? pt(L.EVIL_FOUNTAIN) : turn(pt(L.FOUNTAIN)) };

/** Lane centre lines, from Good's base to Evil's. */
export const LANES: Record<'top' | 'bottom', Point[]> = {
  top: L.TOP_LANE.map(pt),
  bottom: L.BOTTOM_LANE ? L.BOTTOM_LANE.map(pt) : L.TOP_LANE.map(pt).map(turn).reverse(),
};

/** The stone circles along the lanes and at the base gates. */
export const TOWER_SITES = both(L.TOWERS);
const GATES = both(L.GATES);
/** As near to one base as to the other, give or take. Nobody owns this ground. */
export const isMiddle = (p: Point) => Math.abs(dist(p, BASES.good) - dist(p, BASES.evil)) < 20;
/** Wizard towers that belong to a base, and those halfway that either team can claim. */
export const GATE_SITES = GATES.filter((p) => !isMiddle(p));
export const HALFWAY_SITES = GATES.filter(isMiddle);
/** Small stone circles in the bases and the jungle. Every kind of building may stand here. */
export const PLOTS = both(L.PLOTS);
/** Every stone circle. The large ones only take towers. */
export const CIRCLES = [
  ...[...TOWER_SITES, ...GATES].map((p) => ({ ...p, radius: 12.5, large: true })),
  ...PLOTS.map((p) => ({ ...p, radius: 7.5, large: false })),
];
export const circleAt = (at: Point) => CIRCLES.find((p) => dist(p, at) < p.radius);

/** A six-sided palisade around a cave with gold, two on each side of the map. `facing` is the way its front gate looks: towards the middle of the map. */
export interface Fort extends Point { facing: number; guardhouse: Point; walls: Array<[Point, Point]>; lookouts: Point[] }
export const FORT = {
  /** From the middle to each corner. */
  radius: 21, gate: 9, cave: 5,
  /** Ground cleared of high ground, so there is a way around the outside. */
  clearing: 29,
};
export const FORTS: Fort[] = both(L.WELLS).map((p) => {
  const facing = Math.abs(p.x) > Math.abs(p.z) ? (p.x > 0 ? Math.PI : 0) : p.z > 0 ? -Math.PI / 2 : Math.PI / 2;
  const out = (a: number, r: number): Point => ({ x: p.x + Math.cos(facing + a) * r, z: p.z + Math.sin(facing + a) * r });
  const corner = (k: number) => out(((k * 2 - 1) * Math.PI) / 6, FORT.radius);
  const walls = Array.from({ length: 6 }, (_, k): Array<[Point, Point]> => {
    const [a, b] = [corner(k), corner(k + 1)];
    if (k % 3) return [[a, b]];
    // The front and the back have a gate in the middle.
    const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    const half = FORT.gate / FORT.radius / 2;
    return [[a, at(0.5 - half)], [at(0.5 + half), b]];
  }).flat();
  // One archer on each of the four closed walls, on a platform just behind the stakes.
  const lookouts = [1, 2, 4, 5].map((k) => out((k * Math.PI) / 3, FORT.radius * Math.cos(Math.PI / 6) - 1.3));
  return { ...p, facing, guardhouse: out(Math.PI / 2, 12), walls, lookouts };
});
/** How far a point is from the line between two others. */
export function distToLine(p: Point, a: Point, b: Point): number {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
  const [x, z] = [p.x - a.x - dx * t, p.z - a.z - dz * t];
  return Math.sqrt(x * x + z * z);
}

// ---------------------------------------------------------------- ground

const KINDS: Record<string, Ground> = { '#': 'high', '.': 'trail', '=': 'lane', '~': 'water', '"': 'grass', o: 'base' };
const cells: Ground[] = [];
if (!WHOLE) for (const row of [...L.GROUND].reverse()) for (const c of [...row].reverse()) cells.push(KINDS[c]);
for (const row of L.GROUND) for (const c of row) cells.push(KINDS[c]);
// Palisades replaced rings of high ground, which maps drawn before that still have.
cells.forEach((g, i) => {
  const at = { x: ((i % SIZE) + 0.5) * SCALE - HALF, z: (Math.floor(i / SIZE) + 0.5) * SCALE - HALF };
  if (g === 'high' && FORTS.some((f) => dist(f, at) < FORT.clearing)) cells[i] = 'trail';
});

/** What kind of ground is at a point. Off the board counts as high ground. */
export function groundAt(x: number, z: number): Ground {
  const i = Math.floor((x + HALF) / SCALE);
  const j = Math.floor((z + HALF) / SCALE);
  return i < 0 || j < 0 || i >= SIZE || j >= SIZE ? 'high' : cells[j * SIZE + i];
}

/** For every square, the distance to the nearest square that passes the test. */
function distances(test: (g: Ground) => boolean): Float64Array {
  const d = Float64Array.from(cells, (g) => (test(g) ? 0 : 1e6));
  const line = (start: number, stride: number) => {
    // Lower envelope of parabolas: an exact distance transform along one line.
    const f = Array.from({ length: SIZE }, (_, i) => d[start + i * stride]);
    const v = [0];
    const edge = [-Infinity, Infinity];
    for (let q = 1; q < SIZE; q++) {
      let s: number;
      do {
        const p = v[v.length - 1];
        s = (f[q] + q * q - f[p] - p * p) / (2 * (q - p));
      } while (s <= edge[v.length - 1] && v.pop() !== undefined);
      v.push(q);
      edge[v.length - 1] = s;
      edge[v.length] = Infinity;
    }
    for (let q = 0, k = 0; q < SIZE; q++) {
      while (edge[k + 1] < q) k++;
      d[start + q * stride] = (q - v[k]) ** 2 + f[v[k]];
    }
  };
  for (let i = 0; i < SIZE; i++) line(i, SIZE);
  for (let j = 0; j < SIZE; j++) line(j * SIZE, 1);
  return d.map(Math.sqrt);
}

const depth = (() => {
  const toHigh = distances((g) => g === 'high');
  const toOpen = distances((g) => g !== 'high');
  const raw = toHigh.map((d, i) => (d > 0 ? d - 0.5 : 0.5 - toOpen[i]) * SCALE);
  // Round off the square corners of the grid.
  const soften = (raw: Float64Array) => raw.map((v, i) => {
    const x = i % SIZE;
    const z = Math.floor(i / SIZE);
    if (!x || !z || x === SIZE - 1 || z === SIZE - 1) return v;
    const sides = raw[i - 1] + raw[i + 1] + raw[i - SIZE] + raw[i + SIZE];
    const corners = raw[i - SIZE - 1] + raw[i - SIZE + 1] + raw[i + SIZE - 1] + raw[i + SIZE + 1];
    return (v * 4 + sides * 2 + corners) / 16;
  });
  // Keep thin walls standing, which softening alone would wear away.
  const out = soften(soften(raw)).map((v, i) => (raw[i] < 0 ? Math.min(v, raw[i] * 0.8) : v));
  // The high ground around a fountain follows its circle exactly, and not the squares of the grid.
  const reach = FOUNTAIN.reach;
  for (const f of Object.values(FOUNTAINS)) {
    for (let i = 0; i < cells.length; i++) {
      const p = { x: ((i % SIZE) + 0.5) * SCALE - HALF, z: (Math.floor(i / SIZE) + 0.5) * SCALE - HALF };
      const r = dist(p, f);
      if (r < 1 || r > reach + 3 * SCALE) continue;
      const beyond = (reach + SCALE) / r;
      if (groundAt(f.x + (p.x - f.x) * beyond, f.z + (p.z - f.z) * beyond) !== 'high') continue; // the way out
      out[i] = r < reach + SCALE ? reach - r : Math.min(out[i], -SCALE);
    }
  }
  return out;
})();

/** How far inside open ground a point is. Negative means it is inside the high ground. */
export function openness(p: Point): number {
  const fx = Math.max(0, Math.min(SIZE - 1.001, (p.x + HALF) / SCALE - 0.5));
  const fz = Math.max(0, Math.min(SIZE - 1.001, (p.z + HALF) / SCALE - 0.5));
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const u = fx - i;
  const w = fz - j;
  const k = j * SIZE + i;
  return (depth[k] * (1 - u) + depth[k + 1] * u) * (1 - w) + (depth[k + SIZE] * (1 - u) + depth[k + SIZE + 1] * u) * w;
}

/**
 * Where a wild animal at `p` would run to: the nearest tall grass of the jungle, or else the nearest jungle path well away from the lanes.
 * It prefers a spot with open ground all the way. It is for looks only.
 */
export function jungleFrom(p: Point): Point {
  const lane = (q: Point) => ['lane', 'base'].includes(groundAt(q.x, q.z));
  let [best, least] = [p, Infinity];
  for (let r = 14; r <= 90 && r < least; r += 4) {
    const n = Math.ceil(r / 1.5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const [x, z] = [Math.sin(a), Math.cos(a)];
      const q = { x: p.x + x * r, z: p.z + z * r };
      const ground = groundAt(q.x, q.z);
      if (ground !== 'grass' && ground !== 'trail') continue;
      if ([[8, 0], [-8, 0], [0, 8], [0, -8]].some(([dx, dz]) => lane({ x: q.x + dx, z: q.z + dz }))) continue;
      let cost = r + (ground === 'grass' ? 0 : 10);
      for (let s = 3; s < r; s += 3) if (openness({ x: p.x + x * s, z: p.z + z * s }) < 0.5) cost += 6;
      if (cost < least) [best, least] = [q, cost];
    }
  }
  return best;
}

// ---------------------------------------------------------------- resources and camps

export const NODES: NodeSpot[] = [];
function addNodes(res: Resource, spots: Point[], endless = false) {
  for (const p of spots) NODES.push({ ...p, id: NODES.length, res, amount: NODE[res].amount, radius: endless ? LARGE_NODE.radius[res] : NODE[res].radius, endless });
}
addNodes('food', both(L.BUSHES));
addNodes('wood', both(L.TREES));
addNodes('gold', both(L.MINES));
addNodes('food', both(L.LARGE_FOOD), true);
addNodes('wood', both(L.LARGE_WOOD), true);
addNodes('gold', both(L.LARGE_GOLD), true);

export const CAMPS: CampSpot[] = [];
function addCamps(kind: CampSpot['kind'], size: number, spots: Point[], buffs: Array<BuffKind | undefined> = [], outpost: Outpost | null = null) {
  spots.forEach((p, i) => CAMPS.push({ ...p, id: CAMPS.length, kind, size, buff: buffs[i] ?? null, outpost, holds: null }));
}
addCamps('goblin', 3, both(L.SMALL_CAMPS), [], 'mercs');
/** Which buff a large camp gives is the third number in its entry. */
const BUFF_LIST = ['armor', 'haste', 'power'] as const;
addCamps('goblin', 3, both(L.LARGE_CAMPS), L.LARGE_CAMPS.flatMap((c) => Array(WHOLE ? 1 : 2).fill(BUFF_LIST[c[2]])));
addCamps('raider', 4, both(L.RICH_CAMPS), [], 'raiders');
/** `size` counts the brutes. The lookouts on the walls come on top. */
addCamps('brute', 2, both(L.WELLS), [], 'guardhouse');
/** Who waits here changes during the match, see BOSS_CAMP. */
addCamps('boss', 1, (L.OGRES ?? [[0, 0]]).map(pt));
both(L.RESOURCE_CAMPS).forEach((p, i) => CAMPS.push({
  ...p, id: CAMPS.length, kind: 'goblin', size: 3, buff: null, outpost: 'supplies', holds: RESOURCES[L.RESOURCE_CAMPS[WHOLE ? i : i >> 1][2]],
}));
both(L.XP_CAMPS ?? []).forEach((p, i) => {
  const [, , ...who] = L.XP_CAMPS![WHOLE ? i : i >> 1];
  const crew = [0, 2].flatMap((k) => Array<(typeof XP_FOES)[number]>(Math.min(XP_CAMP.most, who[k + 1] ?? 0)).fill(XP_FOES[who[k]] ?? 'goblin'));
  CAMPS.push({ ...p, id: CAMPS.length, kind: 'xp', crew, size: crew.length, buff: null, outpost: null, holds: null });
});
/** The fort a camp belongs to. */
export const fortOf = (camp: number) => FORTS.find((f) => dist(f, CAMPS[camp]) < 1)!;

// The fixed battlefield. Good's base is bottom-left and Evil's is top-right.
// The shape of the ground comes from layout.ts, which holds Good's half. Turning
// that half around the centre makes Evil's, so both teams get exactly the same map.

import { NODE, RICH_GOLD_AMOUNT, type BuffKind, type Resource } from './balance';
import * as L from './layout';

export type Team = 'good' | 'evil';
export interface Point { x: number; z: number }
export type Ground = 'high' | 'trail' | 'lane' | 'water' | 'grass' | 'base';

/** Board units per layout.ts unit. Raise it to make the whole battlefield bigger. */
export const SCALE = 2;
const SIZE = L.GROUND[0].length;
export const HALF = (SIZE * SCALE) / 2;

export interface NodeSpot extends Point { id: number; res: Resource; amount: number; radius: number; rich: boolean }
export interface CampSpot extends Point { id: number; kind: 'goblin' | 'ogre'; size: number; buff: BuffKind | null }

export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const turn = (p: Point): Point => ({ x: -p.x, z: -p.z });
const pt = ([x, z]: readonly number[]): Point => ({ x: x * SCALE, z: z * SCALE });
/** A list for Good's half, with Evil's copy of each entry after it. */
const both = (list: ReadonlyArray<readonly number[]>) => list.map(pt).flatMap((p) => [p, turn(p)]);

export const BASES: Record<Team, Point> = { good: pt(L.BASE), evil: turn(pt(L.BASE)) };

export const FOUNTAINS: Record<Team, Point> = { good: pt(L.FOUNTAIN), evil: turn(pt(L.FOUNTAIN)) };

/** Lane centre lines, from Good's base to Evil's. */
export const LANES: Record<'top' | 'bottom', Point[]> = {
  top: L.TOP_LANE.map(pt),
  bottom: L.TOP_LANE.map(pt).map(turn).reverse(),
};

/** The stone circles along the lanes and at the base gates. */
export const TOWER_SITES = both(L.TOWERS);
export const GATE_SITES = both(L.GATES);
/** Smaller stone circles inside the bases. */
export const PLOTS = both(L.PLOTS);
/** Every stone circle a tower may stand in. The large ones take nothing else. */
export const TOWER_SPOTS = [
  ...[...TOWER_SITES, ...GATE_SITES].map((p) => ({ ...p, radius: 12.5, large: true })),
  ...PLOTS.map((p) => ({ ...p, radius: 7.5, large: false })),
];
export const towerSpot = (at: Point) => TOWER_SPOTS.find((p) => dist(p, at) < p.radius);
/** The walled rings that hold a gold mine, two on each side. */
export const WELLS = both(L.WELLS);

// ---------------------------------------------------------------- ground

const KINDS: Record<string, Ground> = { '#': 'high', '.': 'trail', '=': 'lane', '~': 'water', '"': 'grass', o: 'base' };
const cells: Ground[] = [];
for (const row of [...L.GROUND].reverse()) for (const c of [...row].reverse()) cells.push(KINDS[c]);
for (const row of L.GROUND) for (const c of row) cells.push(KINDS[c]);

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
  return soften(soften(raw)).map((v, i) => (raw[i] < 0 ? Math.min(v, raw[i] * 0.8) : v));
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

// ---------------------------------------------------------------- resources and camps

export const NODES: NodeSpot[] = [];
function addNodes(res: Resource, spots: Point[], rich = false) {
  for (const p of spots) {
    NODES.push({
      ...p, id: NODES.length, res, rich,
      amount: rich ? RICH_GOLD_AMOUNT : NODE[res].amount,
      radius: NODE[res].radius * (rich ? 1.25 : 1),
    });
  }
}
addNodes('food', both(L.BUSHES));
addNodes('wood', both(L.TREES));
addNodes('gold', WELLS);
addNodes('gold', both(L.MINES));
addNodes('gold', both(L.RICH_MINES), true);

export const CAMPS: CampSpot[] = [];
function addCamps(kind: CampSpot['kind'], size: number, spots: Point[], buffs: BuffKind[] = []) {
  // Spots come in pairs, one per side, and both of a pair give the same buff.
  spots.forEach((p, i) => CAMPS.push({ ...p, id: CAMPS.length, kind, size, buff: buffs[i >> 1] ?? null }));
}
addCamps('goblin', 2, both(L.SMALL_CAMPS));
addCamps('goblin', 3, both(L.LARGE_CAMPS), ['armor', 'haste', 'power']);
addCamps('goblin', 4, both(L.RICH_CAMPS));
addCamps('ogre', 1, [{ x: 0, z: 0 }], ['ogre']);

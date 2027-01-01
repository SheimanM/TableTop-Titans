// Path finding. Blocked ground is stored per unit, and searches step over it two units
// at a time. The map never changes, so the grid is built once.

import { BASE_RADIUS } from './balance';
import { BASES, FORT, FORTS, HALF, NODES, dist, distToLine, openness, type Point } from './map';

const SIZE = HALF * 2;
/** Wide enough that a hero doesn't sink into walls. */
const CLEARANCE = 1.5;
const blocked = new Uint8Array(SIZE * SIZE);

const cellOf = (v: number) => Math.min(SIZE - 1, Math.max(0, Math.floor(v + HALF)));
const indexOf = (p: Point) => cellOf(p.z) * SIZE + cellOf(p.x);
const centre = (i: number): Point => ({ x: (i % SIZE) - HALF + 0.5, z: Math.floor(i / SIZE) - HALF + 0.5 });

{
  const solids = [
    ...NODES, ...FORTS.map((f) => ({ x: f.x, z: f.z, radius: FORT.cave })),
    { ...BASES.good, radius: BASE_RADIUS }, { ...BASES.evil, radius: BASE_RADIUS },
  ];
  const walls = FORTS.flatMap((f) => f.walls);
  /** Half as thick as a palisade. */
  const thick = 0.6;
  for (let i = 0; i < blocked.length; i++) {
    const c = centre(i);
    if (Math.max(Math.abs(c.x), Math.abs(c.z)) > HALF - 1.5 || openness(c) < CLEARANCE) blocked[i] = 1;
  }
  /** Blocks what is `near` enough to something that stands between these corners. Only looks there, since this has to be quick: the menu waits for it. */
  const block = (x0: number, z0: number, x1: number, z1: number, far: number, near: (c: Point) => boolean) => {
    for (let z = cellOf(z0 - far); z <= cellOf(z1 + far); z++) for (let x = cellOf(x0 - far); x <= cellOf(x1 + far); x++) {
      const i = z * SIZE + x;
      if (!blocked[i] && near(centre(i))) blocked[i] = 1;
    }
  };
  for (const s of solids) block(s.x, s.z, s.x, s.z, s.radius + CLEARANCE, (c) => dist(c, s) < s.radius + CLEARANCE);
  for (const [a, b] of walls) block(Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z), thick + CLEARANCE, (c) => distToLine(c, a, b) < thick + CLEARANCE);
}

export const isBlocked = (p: Point) =>
  Math.abs(p.x) >= HALF || Math.abs(p.z) >= HALF || blocked[indexOf(p)] === 1;

export function nearestFree(p: Point): Point {
  const q = { x: Math.max(-HALF + 2, Math.min(HALF - 2, p.x)), z: Math.max(-HALF + 2, Math.min(HALF - 2, p.z)) };
  if (!isBlocked(q)) return q;
  // Look towards the middle of the map first, which treats both sides alike.
  const inward = Math.atan2(-q.z, -q.x);
  for (let r = 1; r < SIZE; r += 0.5) {
    for (let k = 0; k < 24; k++) {
      const a = inward + (k / 24) * Math.PI * 2;
      const c = { x: q.x + Math.cos(a) * r, z: q.z + Math.sin(a) * r };
      if (!isBlocked(c)) return c;
    }
  }
  return q;
}

function clearLine(a: Point, b: Point): boolean {
  const n = Math.ceil(dist(a, b) / 0.3);
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (isBlocked({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })) return false;
  }
  return true;
}

/** Search squares are STEP units wide, and there are SPAN of them along each side. */
const STEP = 2;
const SPAN = SIZE / STEP;
const squareOf = (p: Point) => Math.floor(cellOf(p.z) / STEP) * SPAN + Math.floor(cellOf(p.x) / STEP);
const middle = (i: number): Point => ({ x: ((i % SPAN) + 0.5) * STEP - HALF, z: (Math.floor(i / SPAN) + 0.5) * STEP - HALF });
const shut = Uint8Array.from({ length: SPAN * SPAN }, (_, i) => (isBlocked(middle(i)) ? 1 : 0));

/** The middle of each square, for the search, which asks for them thousands of times. */
const [MX, MZ] = [new Float64Array(SPAN * SPAN), new Float64Array(SPAN * SPAN)];
for (let i = 0; i < SPAN * SPAN; i++) { const m = middle(i); MX[i] = m.x; MZ[i] = m.z; }

const cost = new Float64Array(SPAN * SPAN);
const from = new Int32Array(SPAN * SPAN);
const closed = new Uint8Array(SPAN * SPAN);

/** Binary heap of cells, lowest priority first. One is reused for every search. */
class Heap {
  size = 0;
  private keys = new Float64Array(SPAN * SPAN * 4);
  private cells = new Int32Array(SPAN * SPAN * 4);
  push(key: number, cell: number) {
    const { keys, cells } = this;
    if (this.size === keys.length) return;
    let i = this.size++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent] <= key) break;
      keys[i] = keys[parent];
      cells[i] = cells[parent];
      i = parent;
    }
    keys[i] = key;
    cells[i] = cell;
  }
  pop(): number {
    const { keys, cells } = this;
    const top = cells[0];
    const n = --this.size;
    const key = keys[n];
    const cell = cells[n];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && keys[c + 1] < keys[c]) c++;
      if (keys[c] >= key) break;
      keys[i] = keys[c];
      cells[i] = cells[c];
      i = c;
    }
    keys[i] = key;
    cells[i] = cell;
    return top;
  }
}
const open = new Heap();

const turn = (p: Point): Point => ({ x: -p.x, z: -p.z });
/**
 * Waypoints from `start` to within `reach` of `goal`. Ways of equal length are settled by the order of the search,
 * so whoever starts on Evil's half searches the map turned round. Then both teams get the same ways.
 */
export const findPath = (start: Point, goal: Point, reach = 0): Point[] =>
  (start.x > start.z ? route(turn(start), turn(goal), reach).map(turn) : route(start, goal, reach));

/**
 * Waypoints from `start` to within `reach` of `goal`. With no reach, the goal itself
 * (or the nearest open ground to it). Goes as close as it can if the goal is cut off.
 */
function route(start: Point, goal: Point, reach = 0): Point[] {
  const target = reach > 0 ? goal : nearestFree(goal);
  const begin = nearestFree(start);
  if (reach > 0 && dist(begin, goal) <= reach) return [];
  if (reach > 0) {
    // The quick way, when nothing stands between.
    const t = 1 - (reach * 0.95) / dist(begin, goal);
    const stop = { x: begin.x + (goal.x - begin.x) * t, z: begin.z + (goal.z - begin.z) * t };
    if (clearLine(begin, stop)) return [stop];
  }
  if (reach === 0 && clearLine(begin, target)) return [target];

  cost.fill(Infinity);
  closed.fill(0);
  const s = squareOf(begin);
  const goalSquare = squareOf(target);
  // Straight and diagonal steps to the goal. The slight bias makes long searches much quicker.
  const h = (i: number) => {
    const dx = Math.abs(MX[i] - target.x);
    const dz = Math.abs(MZ[i] - target.z);
    return Math.max(0, Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz) - reach) * 1.15;
  };
  const arrived = (i: number) => (reach > 0 ? Math.sqrt((MX[i] - target.x) * (MX[i] - target.x) + (MZ[i] - target.z) * (MZ[i] - target.z)) <= reach + STEP * 0.7 : i === goalSquare);
  open.size = 0;
  cost[s] = 0;
  from[s] = -1;
  open.push(h(s), s);
  let best = s;
  let bestH = h(s);
  let found = false;
  while (open.size) {
    const i = open.pop();
    if (closed[i]) continue;
    closed[i] = 1;
    if (arrived(i)) { best = i; found = true; break; }
    const hi = h(i);
    if (hi < bestH) { best = i; bestH = hi; }
    const cx = i % SPAN;
    const cz = Math.floor(i / SPAN);
    const here = cost[i];
    for (let dz = -1; dz <= 1; dz++) {
      const nz = cz + dz;
      if (nz < 0 || nz >= SPAN) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx;
        if ((!dx && !dz) || nx < 0 || nx >= SPAN) continue;
        const n = nz * SPAN + nx;
        if (closed[n] || (shut[n] && n !== goalSquare)) continue;
        if (dx && dz && (shut[cz * SPAN + nx] || shut[nz * SPAN + cx])) continue;
        const c = here + (dx && dz ? Math.SQRT2 : 1) * STEP;
        if (c < cost[n]) {
          cost[n] = c;
          from[n] = i;
          open.push(c + h(n), n);
        }
      }
    }
  }

  const cells: Point[] = [];
  for (let i = best; i !== -1; i = from[i]) cells.push(middle(i));
  cells.reverse();
  if (found) {
    const last = cells[cells.length - 1];
    const d = dist(last, target);
    // Finish exactly on the goal, or just within reach of it.
    const stop = reach === 0 || d <= reach ? (reach === 0 ? target : last)
      : { x: target.x + ((last.x - target.x) / d) * reach * 0.98, z: target.z + ((last.z - target.z) / d) * reach * 0.98 };
    if (!isBlocked(stop)) cells.push(stop);
    else cells.push(nearestFree(stop));
  }

  // Pull the path tight so units walk straight lines rather than grid steps.
  const path: Point[] = [];
  let at = begin;
  for (let i = 0; i < cells.length;) {
    let far = i;
    for (let j = i + 1; j < cells.length && clearLine(at, cells[j]); j++) far = j;
    path.push(cells[far]);
    at = cells[far];
    i = far + 1;
  }
  return path;
}

// Who sees what. Everything a team owns sees around itself, up to the high ground, and the whole
// team shares it. Nobody sees into or past tall grass from outside it. From inside, you see out, but not
// through another patch.

import { SIGHT } from './balance';
import type { Building, GameState, Unit } from './game';
import { HALF, SCALE, groundAt, type Point, type Team } from './map';

/** Sight is worked out per square of the map layout. */
export const SIGHT_SIZE = (HALF * 2) / SCALE;
const COUNT = SIGHT_SIZE * SIGHT_SIZE;
const line = (v: number) => Math.min(SIGHT_SIZE - 1, Math.max(0, Math.floor((v + HALF) / SCALE)));
export const squareOf = (p: Point) => line(p.z) * SIGHT_SIZE + line(p.x);

const kinds = Array.from({ length: COUNT }, (_, i) =>
  groundAt(((i % SIGHT_SIZE) + 0.5) * SCALE - HALF, (Math.floor(i / SIGHT_SIZE) + 0.5) * SCALE - HALF));
export const isWall = Uint8Array.from(kinds, (k) => (k === 'high' ? 1 : 0));

/** Every patch of tall grass has its own number. 0 is open ground. */
const patches = (() => {
  const out = new Uint16Array(COUNT);
  let n = 0;
  for (let start = 0; start < COUNT; start++) {
    if (kinds[start] !== 'grass' || out[start]) continue;
    out[start] = ++n;
    const todo = [start];
    while (todo.length) {
      const i = todo.pop()!;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [x, z] = [(i % SIGHT_SIZE) + dx, Math.floor(i / SIGHT_SIZE) + dz];
          const k = z * SIGHT_SIZE + x;
          if (x < 0 || z < 0 || x >= SIGHT_SIZE || z >= SIGHT_SIZE || kinds[k] !== 'grass' || out[k]) continue;
          out[k] = n;
          todo.push(k);
        }
      }
    }
  }
  return out;
})();
/** The patch of tall grass at a point, or 0. */
export const grassAt = (p: Point) => patches[squareOf(p)];

export interface Viewer { square: number; range: number }

export function sightOf(t: Unit | Building): number {
  if ('built' in t) return t.built < 1 ? SIGHT.unfinished : SIGHT.building;
  return t.kind === 'hero' ? SIGHT.hero : t.kind === 'worker' ? SIGHT.worker : SIGHT.soldier;
}

/** Part of the way along a line, rounded away from the start, so turning the map around changes nothing. */
const along = (d: number, i: number, n: number) => Math.sign(d) * Math.round((Math.abs(d) * i) / n);

/**
 * True when nothing between two squares blocks sight. The far square itself may be a wall. Tall grass blocks
 * everyone outside that patch. `shown` is for what stands out from the grass it is in: that patch doesn't count.
 */
function clear(from: number, to: number, shown: boolean): boolean {
  const own = patches[from];
  const theirs = shown ? patches[to] : 0;
  const hides = (i: number) => patches[i] !== 0 && patches[i] !== own && patches[i] !== theirs;
  if (hides(to)) return false;
  const [x0, z0] = [from % SIGHT_SIZE, Math.floor(from / SIGHT_SIZE)];
  const [dx, dz] = [(to % SIGHT_SIZE) - x0, Math.floor(to / SIGHT_SIZE) - z0];
  const n = Math.max(Math.abs(dx), Math.abs(dz));
  for (let i = 1; i < n; i++) {
    const at = (z0 + along(dz, i, n)) * SIGHT_SIZE + x0 + along(dx, i, n);
    if (isWall[at] || hides(at)) return false;
  }
  return true;
}

export function viewerSees(v: Viewer, square: number, shown = false): boolean {
  const dx = (v.square % SIGHT_SIZE) - (square % SIGHT_SIZE);
  const dz = Math.floor(v.square / SIGHT_SIZE) - Math.floor(square / SIGHT_SIZE);
  return (dx * dx + dz * dz) * SCALE * SCALE <= v.range * v.range && clear(v.square, square, shown);
}

interface Look { viewers: Viewer[]; grass: Set<number>; known: Map<number, boolean> }
const looks = new WeakMap<GameState, Record<Team, Look>>();

/** Note where everyone stands. step() does this first, so one tick's answers can't depend on whose turn it is. */
export function lookAround(s: GameState): Record<Team, Look> {
  const at = (team: Team): Look => {
    const units = s.units.filter((u) => u.team === team && u.hp > 0);
    const all = [...units, ...s.buildings.filter((b) => b.team === team && b.hp > 0)];
    return {
      viewers: all.map((t) => ({ square: squareOf(t), range: sightOf(t) })),
      grass: new Set(units.map(grassAt).filter((g) => g)),
      known: new Map(),
    };
  };
  const look = { good: at('good'), evil: at('evil') };
  looks.set(s, look);
  return look;
}
const lookOf = (s: GameState, team: Team) => (looks.get(s) ?? lookAround(s))[team];

export const viewersOf = (s: GameState, team: Team) => lookOf(s, team).viewers;

/** `shown` is true for things that stand out from tall grass, such as someone who just struck. */
export function seesPoint(s: GameState, team: Team, at: Point, shown = false): boolean {
  const look = lookOf(s, team);
  const square = squareOf(at);
  const key = shown ? square + COUNT : square;
  let seen = look.known.get(key);
  if (seen === undefined) look.known.set(key, (seen = look.viewers.some((v) => viewerSees(v, square, shown))));
  return seen;
}

/** Turned invisible, or in tall grass, not fighting, and with no enemy in the same patch. */
export function isHidden(s: GameState, u: Unit): boolean {
  if (u.kind !== 'hero' || u.team === 'neutral' || u.revealed > 0) return false;
  if (u.fx.hidden) return true;
  const patch = grassAt(u);
  return patch > 0 && !lookOf(s, u.team === 'good' ? 'evil' : 'good').grass.has(patch);
}

/** Whether a team can see a unit or building right now. Camp monsters go by smell, so they always can. */
export function canSee(s: GameState, team: Unit['team'], t: Unit | Building): boolean {
  if (team === 'neutral' || t.team === team) return true;
  if ('built' in t) return seesPoint(s, team, t, true); // buildings are taller than grass
  return seesPoint(s, team, t, t.revealed > 0) && !isHidden(s, t);
}

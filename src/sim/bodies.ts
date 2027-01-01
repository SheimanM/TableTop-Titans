// Enemies are solid: nobody walks through someone of another team. This finds the way round them.
// Friends only nudge each other apart, see separate() in game.ts. Dashes and leaps still pass, and what flies passes over.

import { canSee } from './sight';
import { isAlive, isFlying, radiusOf, traitOf, type GameState, type Unit } from './game';
import { dist, type Point } from './map';
import { isBlocked } from './nav';

/** How far ahead someone looks for whoever stands in their way. */
const AHEAD = 8;
/** How far a line of enemies is followed to find its end. */
const FOLLOWED = 26;
/** Kept between two bodies on the way past. */
const SPARE = 0.1;

/** Whether this warden walks through enemies. */
export const tramples = (s: GameState, u: Unit) => u.kind === 'hero' && traitOf(s.players[u.owner!], 'Trample') > 0;
/** Whether these two stop each other. Lookouts stand up on a wall. */
const solid = (s: GameState, u: Unit, o: Unit) => !tramples(s, u) && o.team !== u.team && isAlive(o) && o.kind !== 'lookout' && isFlying(o) === isFlying(u);
/** Someone unseen is only noticed on bumping into them. */
const noticed = (s: GameState, u: Unit, o: Unit, gap: number) => gap < 0.5 || canSee(s, u.team, o);

/** Whoever they are going for is not something to go round. */
const isAfter = (u: Unit, o: Unit) => u.target === o.id || (u.order.kind === 'attack' && u.order.target === o.id);

export interface InTheWay {
  /** Whoever is met first. */
  by: Unit;
  /** How far away from touching them. */
  gap: number;
  /** Which way to walk instead, or null if they close off the whole passage. */
  turn: Point | null;
}

/** Who stands between someone and a point, and the shorter way round them and everyone they leave no room beside. */
export function inTheWay(s: GameState, u: Unit, to: Point): InTheWay | null {
  const far = dist(u, to);
  if (far < 1e-6) return null;
  const [dx, dz, mine] = [(to.x - u.x) / far, (to.z - u.z) / far, radiusOf(u)];
  const reach = Math.min(AHEAD, far);
  let by: Unit | null = null;
  let gap = reach;
  const { units } = s;
  const { x: ux, z: uz, team } = u;
  for (let i = 0; i < units.length; i++) {
    const o = units[i];
    const x = o.x - ux;
    const z = o.z - uz;
    // Nearly everyone is a friend or far away.
    if (o.team === team || x > AHEAD + 6 || x < -AHEAD - 6 || z > AHEAD + 6 || z < -AHEAD - 6 || !solid(s, u, o) || isAfter(u, o)) continue;
    const need = mine + radiusOf(o);
    const ahead = x * dx + z * dz;
    const off = Math.abs(x * dz - z * dx);
    if (ahead <= 1e-6 || off >= need) continue;
    const until = Math.max(0, ahead - Math.sqrt(need * need - off * off));
    if (until < gap && noticed(s, u, o, until)) { by = o; gap = until; }
  }
  if (!by) return null;

  // Everyone who is part of the same line, each with the angle at which they are seen.
  const others = s.units.filter((o) => o !== by && !isAfter(u, o) && Math.abs(o.x - u.x) < FOLLOWED && Math.abs(o.z - u.z) < FOLLOWED && solid(s, u, o) && noticed(s, u, o, dist(u, o) - mine - radiusOf(o)));
  const seen = (o: Unit) => Math.atan2((o.x - u.x) * -dz + (o.z - u.z) * dx, (o.x - u.x) * dx + (o.z - u.z) * dz);
  const line = [{ o: by, a: seen(by) }];
  for (let i = 0; i < line.length; i++) {
    const { o, a } = line[i];
    for (let j = others.length - 1; j >= 0; j--) {
      const n = others[j];
      if (dist(o, n) >= radiusOf(o) + radiusOf(n) + 2 * (mine + SPARE)) continue;
      others.splice(j, 1);
      let turn = seen(n) - a;
      if (turn > Math.PI) turn -= 2 * Math.PI;
      if (turn < -Math.PI) turn += 2 * Math.PI;
      line.push({ o: n, a: a + turn });
    }
  }

  /** The angle that leads past the end of the line on one side, and whether there is ground to walk on. */
  const past = (side: 1 | -1) => {
    let [angle, end] = [-Infinity, line[0].o];
    for (const { o, a } of line) {
      const past = a * side + Math.asin(Math.min(1, (mine + radiusOf(o) + SPARE) / Math.max(1e-6, dist(u, o))));
      if (past > angle) { angle = past; end = o; }
    }
    const [c, n] = [Math.cos(angle * side), Math.sin(angle * side)];
    const way = { x: dx * c - dz * n, z: dz * c + dx * n };
    const out = mine + radiusOf(end) + SPARE;
    const beside = { x: end.x - way.z * side * out, z: end.z + way.x * side * out };
    // Whoever has set off to one side sticks to it, unless the other is clearly shorter.
    const onIt = way.x * Math.sin(u.facing) + way.z * Math.cos(u.facing) > 0.5;
    return { long: dist(u, beside) + dist(beside, to) - (onIt ? 2 : 0), way, open: isFlying(u) || !isBlocked(beside) };
  };
  // Of two ways just as long, half of them take each.
  const ways = (u.id % 2 ? [past(1), past(-1)] : [past(-1), past(1)]).filter((w) => w.open).sort((a, b) => a.long - b.long);
  return { by, gap, turn: ways[0]?.way ?? null };
}

/** Whether a step would press them further into an enemy. */
export const pressesInto = (s: GameState, u: Unit, at: Point) => s.units.some((o) => {
  if (Math.abs(o.x - at.x) > 8 || Math.abs(o.z - at.z) > 8 || !solid(s, u, o)) return false;
  const d = dist(at, o);
  return d < radiusOf(u) + radiusOf(o) - 0.02 && d < dist(u, o) - 1e-9;
});
/** Whether an enemy stands on a point, so that nobody gets there. */
export const isTaken = (s: GameState, u: Unit, at: Point) => s.units.some((o) => Math.abs(o.x - at.x) < 8 && Math.abs(o.z - at.z) < 8 && solid(s, u, o) && dist(at, o) < radiusOf(u) + radiusOf(o));

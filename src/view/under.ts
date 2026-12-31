// Who is under the pointer.
import { isBoss } from '../sim/balance';
import type { UnitKind } from '../sim/game';

/** Clicks count this much farther out than the body itself reaches. */
const EASIER = 1.3;
/** Small ones count this much farther out again, and higher up. */
const SMALL = 1.3;
/** Bodies as wide as this are easy enough to hit already: the ogre mauler and the brute. */
const BIG = 1.5;

export interface Target {
  id: number;
  /** The middle of their feet. */
  x: number; z: number;
  /** The size of their body. */
  radius: number; high: number;
  /** How far off the ground they are, for those who fly. */
  low?: number;
  warden: boolean; small: boolean;
}
/** How far from their middle clicks still count. */
export const clickRadius = (kind: UnitKind, radius: number) => radius * EASIER * (isSmall(kind, radius) ? SMALL : 1);
export const isSmall = (kind: UnitKind, radius: number) => kind !== 'hero' && !isBoss(kind) && radius < BIG;

interface Line { x: number; y: number; z: number }

/**
 * Everyone has an invisible post around them, somewhat larger than their body, so that clicks beside someone still count.
 * Where posts overlap, a warden always goes before anyone else. After that come those whose body itself is under the pointer.
 * `far` is how far along the line from the camera they are.
 */
export function unitUnder(o: Line, v: Line, targets: Iterable<Target>): { id: number; far: number } | null {
  const flat = v.x * v.x + v.z * v.z;
  let best: { id: number; far: number } | null = null;
  let least = Infinity;
  for (const t of targets) {
    // The part of the line between the feet and the top, and how close it gets to the middle of the post.
    const near = (high: number) => {
      const [from, to] = [(high - o.y) / v.y, ((t.low ?? 0) - o.y) / v.y];
      const k = Math.min(to, Math.max(from, ((t.x - o.x) * v.x + (t.z - o.z) * v.z) / flat));
      return { k, off: Math.hypot(o.x + v.x * k - t.x, o.z + v.z * k - t.z) / t.radius };
    };
    const more = t.small ? SMALL : 1;
    const post = near(t.high * more);
    if (post.off > EASIER * more) continue;
    const rank = (t.warden ? 0 : 2000) + (near(t.high).off > 1 ? 1000 : 0) + post.off;
    if (rank < least) { best = { id: t.id, far: post.k }; least = rank; }
  }
  return best;
}

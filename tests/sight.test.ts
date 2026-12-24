import { describe, expect, it } from 'vitest';
import { FOUNTAIN, SIGHT } from '../src/sim/balance';
import { createGame, heroOf, step, type GameState } from '../src/sim/game';
import { FOUNTAINS, HALF, LANES, SCALE, dist, groundAt, openness, type Point } from '../src/sim/map';
import { findPath, isBlocked } from '../src/sim/nav';
import { SIGHT_SIZE, canSee, grassAt, isHidden, lookAround, seesPoint } from '../src/sim/sight';

const squares = Array.from({ length: SIGHT_SIZE ** 2 }, (_, i) => ({ x: ((i % SIGHT_SIZE) + 0.5) * SCALE - HALF, z: (Math.floor(i / SIGHT_SIZE) + 0.5) * SCALE - HALF }));

/** Two heroes and nothing else that could see, so only they matter. */
function duel(good: Point, evil: Point): GameState {
  const s = createGame(['good', 'evil']);
  s.units = s.units.filter((u) => u.kind === 'hero');
  s.camps.forEach((c) => { c.respawn = 1e6; });
  Object.assign(heroOf(s, 0), good);
  Object.assign(heroOf(s, 1), evil);
  lookAround(s);
  return s;
}
const lane = LANES.top[3];
/** A tall grass square with open ground in plain view of it, close by but in no grass. */
const ambush = (() => {
  for (const g of squares) {
    if (!grassAt(g) || isBlocked(g)) continue;
    const out = squares.find((p) => !grassAt(p) && !isBlocked(p) && dist(p, g) > 5 && dist(p, g) < 8 && canSee(duel({ x: 0, z: 0 }, p), 'evil', { ...heroOf(createGame(['good']), 0), ...g, revealed: 1 }));
    if (out) return { grass: { ...g }, out: { ...out } };
  }
  throw new Error('No tall grass to hide in');
})();

describe('sight', () => {
  it('reaches a set distance and is shared by the team', () => {
    const near = { x: lane.x, z: lane.z + SIGHT.hero - 6 };
    const s = duel(lane, near);
    expect(canSee(s, 'good', heroOf(s, 1))).toBe(true);
    const far = duel(lane, { x: 0, z: 0 });
    expect(canSee(far, 'good', heroOf(far, 1))).toBe(false);
    // A teammate beside the enemy is enough.
    const shared = createGame(['good', 'good', 'evil']);
    Object.assign(heroOf(shared, 2), { x: 0, z: 12 });
    lookAround(shared);
    expect(canSee(shared, 'good', heroOf(shared, 2))).toBe(false);
    Object.assign(heroOf(shared, 1), { x: 0, z: 0 });
    lookAround(shared);
    expect(canSee(shared, 'good', heroOf(shared, 2))).toBe(true);
  });
  it('stops at high ground', () => {
    const open = squares.filter((p) => !isBlocked(p) && !grassAt(p));
    const isBehind = (a: Point, b: Point) => Array.from({ length: 20 }, (_, i) => (i + 1) / 21).filter((t) => groundAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) === 'high').length > 6;
    const a = open.find((p) => open.some((q) => dist(p, q) < 24 && isBehind(p, q)))!;
    const b = open.find((q) => dist(a, q) < 24 && isBehind(a, q))!;
    const s = duel(a, b);
    expect(canSee(s, 'good', heroOf(s, 1))).toBe(false);
  });
  it("can't be used to attack someone out of sight, but a known building can be attacked", () => {
    const s = duel(lane, { x: 0, z: 0 });
    step(s, [{ player: 0, type: 'attack', target: heroOf(s, 1).id }]);
    expect(heroOf(s, 0).order.kind).toBe('idle');
    step(s, [{ player: 0, type: 'attack', target: s.buildings.find((b) => b.kind === 'keep' && b.team === 'evil')!.id }]);
    expect(heroOf(s, 0).order.kind).toBe('attack');
  });
});

describe('tall grass', () => {
  it('hides a hero, who holds still until told to strike', () => {
    const s = duel(ambush.grass, ambush.out);
    const [me, foe] = [heroOf(s, 0), heroOf(s, 1)];
    foe.order = { kind: 'idle' };
    for (let i = 0; i < 40; i++) step(s, []);
    expect(isHidden(s, me)).toBe(true);
    expect(canSee(s, 'evil', me)).toBe(false);
    expect([me.order.kind, foe.order.kind]).toEqual(['idle', 'idle']);
    expect(canSee(s, 'good', foe)).toBe(true);
    // An enemy can't pick them out by number either.
    step(s, [{ player: 1, type: 'attack', target: me.id }]);
    expect(foe.order.kind).toBe('idle');
  });
  it('gives a hero away when they strike, and hides them again after', () => {
    const s = duel(ambush.grass, ambush.out);
    const me = heroOf(s, 0);
    s.players[0].spells.q = 1;
    step(s, [{ player: 0, type: 'cast', spell: 'q', ...ambush.out }]);
    expect(canSee(s, 'evil', me)).toBe(true);
    Object.assign(heroOf(s, 1), { x: 0, z: 0, order: { kind: 'idle' }, path: [] });
    for (let i = 0; i < 60; i++) step(s, []);
    expect(isHidden(s, me)).toBe(true);
  });
  it("doesn't hide a hero from an enemy in the same patch", () => {
    const beside = squares.find((p) => dist(p, ambush.grass) > 0.1 && grassAt(p) === grassAt(ambush.grass));
    const s = duel(ambush.grass, beside ?? ambush.grass);
    expect(canSee(s, 'evil', heroOf(s, 0))).toBe(true);
  });
});

describe('sight past tall grass', () => {
  /** A straight line of open squares, along x, with one patch of tall grass in the middle. */
  const across = (() => {
    for (const a of squares) {
      if (grassAt(a) || isBlocked(a)) continue;
      const row = Array.from({ length: 11 }, (_, i) => ({ x: a.x + i * SCALE, z: a.z }));
      const inside = row.filter((p) => grassAt(p));
      if (!inside.length || grassAt(row[10]) || isBlocked(row[10]) || new Set(inside.map(grassAt)).size > 1) continue;
      if (row.some((p) => groundAt(p.x, p.z) === 'high')) continue;
      return { a: row[0], inside: inside[0], b: row[10] };
    }
    throw new Error('No tall grass with open ground on both sides');
  })();
  it('is blocked from outside, for everyone and everything', () => {
    const s = duel(across.a, across.b);
    expect(canSee(s, 'good', heroOf(s, 1))).toBe(false);
    expect(canSee(s, 'evil', heroOf(s, 0))).toBe(false);
    expect(seesPoint(s, 'good', across.inside)).toBe(false);
    // Workers can't be seen in there either.
    const worker = { ...heroOf(s, 1), kind: 'worker' as const, ...across.inside };
    expect(canSee(s, 'good', worker)).toBe(false);
  });
  it('is open from inside, in every direction', () => {
    const s = duel(across.inside, across.b);
    expect(canSee(s, 'good', heroOf(s, 1))).toBe(true);
    expect(seesPoint(s, 'good', across.a)).toBe(true);
    expect(canSee(s, 'evil', heroOf(s, 0))).toBe(false);
  });
  it('shares what a friend inside sees', () => {
    const s = createGame(['good', 'good', 'evil']);
    s.units = s.units.filter((u) => u.kind === 'hero');
    for (const [id, at] of [[0, across.a], [1, across.inside], [2, across.b]] as const) Object.assign(heroOf(s, id), at);
    lookAround(s);
    expect(canSee(s, 'good', heroOf(s, 2))).toBe(true);
  });
});

describe('the fountains', () => {
  it('are ringed by high ground, except for the way to the base', () => {
    for (const [team, turn] of [['good', 0], ['evil', Math.PI]] as const) {
      const f = FOUNTAINS[team];
      const at = (degrees: number, r: number) => openness({ x: f.x + Math.cos((degrees * Math.PI) / 180 + turn) * r, z: f.z + Math.sin((degrees * Math.PI) / 180 + turn) * r });
      for (let a = 5; a <= 265; a += 5) {
        expect(at(a, FOUNTAIN.reach - 0.6), `${team} ${a} inside`).toBeGreaterThan(0);
        expect(at(a, FOUNTAIN.reach + 0.6), `${team} ${a} outside`).toBeLessThan(0);
      }
      for (let a = 280; a <= 350; a += 10) expect(at(a, FOUNTAIN.reach + 1), `${team} ${a} way out`).toBeGreaterThan(0);
    }
  });
});

describe('the river', () => {
  it('joins both lanes to the lake and to the pools beyond them', () => {
    // Walk only on water, lanes and the grass at the river's mouth, and see how much of the water can be reached from a lane.
    const wet = (p: Point) => !isBlocked(p) && ['water', 'lane', 'grass'].includes(groundAt(p.x, p.z));
    const all = new Map(squares.map((p, i) => [i, p]));
    const reach = (start: number) => {
      const seen = new Set([start]);
      for (const i of seen) for (const n of [i - 1, i + 1, i - SIGHT_SIZE, i + SIGHT_SIZE]) if (all.has(n) && !seen.has(n) && wet(all.get(n)!)) seen.add(n);
      return seen;
    };
    const lake = reach(squares.findIndex((p) => dist(p, { x: 0, z: 0 }) < 2));
    for (const at of [LANES.top[6], LANES.bottom[5], { x: 150, z: 125 }, { x: -150, z: -125 }]) {
      const near = [...lake].some((i) => dist(all.get(i)!, at) < 4);
      expect(near, `${at.x}, ${at.z}`).toBe(true);
    }
    for (const at of [LANES.top[6], LANES.bottom[5]]) {
      const path = [at, ...findPath(at, { x: 0, z: 10 })];
      const length = path.slice(1).reduce((n, p, i) => n + dist(p, path[i]), 0);
      expect(length).toBeLessThan(dist(at, { x: 0, z: 10 }) * 1.35);
    }
  });
});

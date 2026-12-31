import '../src/sim/today';
import { describe, expect, it } from 'vitest';
import { SOLDIERS, type SoldierKind } from '../src/sim/balance';
import { addUnit, createGame, heroOf, isFlying, radiusOf, setOrder, step, type GameState, type Unit } from '../src/sim/game';
import { LANES, dist, type Team } from '../src/sim/map';
import { findPath, isBlocked } from '../src/sim/nav';

const MID = LANES.top[6];
function field(): GameState {
  const s = createGame(['good', 'evil'], ['brannoc', 'grusk']);
  s.units = s.units.filter((u) => u.kind === 'hero');
  for (const h of s.units) Object.assign(h, { x: h.team === 'good' ? -110 : 110, z: h.team === 'good' ? 110 : -110 });
  return s;
}
const put = (s: GameState, kind: SoldierKind, team: Team, x: number, z: number) => {
  const u = addUnit(s, kind, team, null, { x: MID.x + x, z: MID.z + z });
  setOrder(u, { kind: 'idle' });
  u.hp = u.maxHp = 1e6;
  return u;
};
/** Runs, and gives the deepest anyone got into an enemy. */
function run(s: GameState, seconds: number, until = () => false) {
  let deepest = 0;
  for (let i = 0; i < seconds * 20 && !until(); i++) {
    step(s);
    for (const a of s.units) for (const b of s.units) if (a.team === 'good' && b.team === 'evil' && isFlying(a) === isFlying(b)) deepest = Math.max(deepest, radiusOf(a) + radiusOf(b) - dist(a, b));
  }
  return deepest;
}
const go = (s: GameState, u: Unit, x: number, z: number) => {
  const to = { x: MID.x + x, z: MID.z + z };
  setOrder(u, { kind: 'move', ...to });
  u.path = findPath(u, to);
  return to;
};

describe('enemies are solid', () => {
  it('a warden walks round a line of enemies and gets where they were going', () => {
    const s = field();
    const me = Object.assign(heroOf(s, 0), { x: MID.x - 8, z: MID.z });
    for (let i = -2; i <= 2; i++) put(s, 'footman', 'evil', 0, i * 1.7);
    const to = go(s, me, 9, 0);
    expect(run(s, 6, () => me.order.kind !== 'move')).toBeLessThan(0.1);
    expect(dist(me, to)).toBeLessThan(0.1);
  });
  it('friends still let each other through', () => {
    const s = field();
    const me = Object.assign(heroOf(s, 0), { x: MID.x - 8, z: MID.z });
    for (let i = -2; i <= 2; i++) put(s, 'footman', 'good', 0, i * 1.7);
    go(s, me, 9, 0);
    run(s, 2.6);
    expect(me.x).toBeGreaterThan(MID.x + 2);
    expect(Math.abs(me.z - MID.z)).toBeLessThan(1);
  });
  it('a line from wall to wall holds sappers off, and one gap lets them by', () => {
    for (const gap of [false, true]) {
      const s = field();
      // Across the lane, as far as anyone can stand.
      const way = { x: LANES.top[7].x - MID.x, z: LANES.top[7].z - MID.z };
      const long = Math.hypot(way.x, way.z);
      const [ax, az] = [-way.z / long, way.x / long];
      let n = 0;
      for (const side of [1, -1]) for (let i = side === 1 ? 0 : -1; Math.abs(i) < 40; i += side) {
        if (isBlocked({ x: MID.x + ax * i * 1.5, z: MID.z + az * i * 1.5 })) break;
        if (gap && (i === 2 || i === 3 || i === 4)) continue;
        put(s, 'footman', 'evil', ax * i * 1.5, az * i * 1.5); n++;
      }
      expect(n).toBeGreaterThan(5);
      const goblins = [-1, 0, 1].map((i) => put(s, 'sapper', 'good', -way.x / long * 9 + ax * i * 1.5, -way.z / long * 9 + az * i * 1.5));
      for (const g of goblins) g.order = { kind: 'march', lane: 'top', next: 7, wave: false };
      expect(run(s, 4)).toBeLessThan(0.3);
      const past = goblins.filter((g) => (g.x - MID.x) * way.x + (g.z - MID.z) * way.z > 0).length;
      expect(past).toBe(gap ? 3 : 0);
    }
  });
  it('someone boxed in on three sides finds the way out behind them', () => {
    const s = field();
    const me = Object.assign(heroOf(s, 0), { x: MID.x, z: MID.z });
    for (const [x, z] of [[4, 0], [4, 1.8], [4, -1.8], [2.5, 3.4], [0.8, 3.6], [-0.9, 3.6], [2.5, -3.4], [0.8, -3.6], [-0.9, -3.6]]) put(s, 'footman', 'evil', x, z);
    const to = go(s, me, 9, 0);
    expect(run(s, 6, () => me.order.kind !== 'move')).toBeLessThan(0.15);
    expect(dist(me, to)).toBeLessThan(0.1);
  });
  it('a walk to where an enemy stands ends beside them', () => {
    const s = field();
    const me = Object.assign(heroOf(s, 0), { x: MID.x - 6, z: MID.z });
    const foe = put(s, 'mauler', 'evil', 2, 0);
    go(s, me, 2, 0);
    run(s, 3);
    expect(me.order.kind).toBe('idle');
    expect(dist(me, foe)).toBeCloseTo(radiusOf(me) + radiusOf(foe), 0);
  });
  it('fire drakes pass over everyone, and soldiers fight whoever stops them', () => {
    const s = field();
    const foe = put(s, 'footman', 'evil', 0, 0);
    const drake = Object.assign(put(s, 'drake', 'good', -6, 0), { hp: 1e6 });
    drake.order = { kind: 'move', x: MID.x + 6, z: MID.z };
    const u = put(s, 'footman', 'good', -6, 0);
    u.order = { kind: 'march', lane: 'top', next: 7, wave: false };
    run(s, 3);
    expect(foe.hp).toBeLessThan(1e6);
    expect(u.target).toBe(foe.id);
    expect(SOLDIERS.footman.radius).toBe(radiusOf(foe));
  });
});

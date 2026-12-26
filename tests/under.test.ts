import '../src/sim/today';
import { describe, expect, it } from 'vitest';
import { HERO, SOLDIERS } from '../src/sim/balance';
import { addUnit, createGame, heroOf } from '../src/sim/game';
import { SLOTS, WARDEN_IDS, wardenOf } from '../src/sim/wardens';
import { Aim } from '../src/view/aim';
import { isSmall, unitUnder, type Target } from '../src/view/under';
import * as THREE from 'three';

const body = (id: number, x: number, kind: 'hero' | 'footman' | 'mauler'): Target => {
  const radius = kind === 'hero' ? HERO.radius : SOLDIERS[kind].radius;
  return { id, x, z: 0, radius, high: Math.max(2.6, radius * 2.6), warden: kind === 'hero', small: isSmall(kind, radius) };
};
/** Pointing at a spot on the ground from a camera high above it, straight ahead of it. */
const at = (x: number, ...all: Target[]) => unitUnder({ x, y: 50, z: 30 }, { x: 0, y: -50, z: -30 }, all)?.id ?? null;

describe('who is under the pointer', () => {
  it('reaches 30% farther around small ones than before, and no farther around others', () => {
    const edge = (t: Target) => { let x = 0; while (at(x, t) !== null) x += 0.01; return x / t.radius; };
    expect(edge(body(1, 0, 'footman'))).toBeCloseTo(1.3 * 1.3, 1);
    expect(edge(body(1, 0, 'mauler'))).toBeCloseTo(1.3, 1);
    expect(edge(body(1, 0, 'hero'))).toBeCloseTo(1.3, 1);
    expect(isSmall('ogre', 1)).toBe(false);
    expect((['raider', 'worker', 'goblin'] as const).every((k) => isSmall(k, 0.9))).toBe(true);
  });
  it('takes a warden before anyone else, even with the pointer right on a soldier', () => {
    const [warden, soldier] = [body(1, 0, 'hero'), body(2, 2.2, 'footman')];
    expect(at(2.2, soldier, warden)).toBe(1);
    expect(at(2.2, warden, soldier)).toBe(1);
    expect(at(2.5, warden, soldier)).toBe(2); // beyond the warden's own reach
  });
  it('takes the nearest of two soldiers', () => {
    expect(at(0.9, body(1, 0, 'footman'), body(2, 2, 'footman'))).toBe(1);
    expect(at(1.1, body(1, 0, 'footman'), body(2, 2, 'footman'))).toBe(2);
  });
});

describe('an ability for one enemy', () => {
  const id = WARDEN_IDS.find((w) => SLOTS.some((k) => wardenOf(w).abilities[k].shape?.kind === 'one'))!;
  const slot = SLOTS.find((k) => wardenOf(id).abilities[k].shape?.kind === 'one')!;
  const s = createGame(['good', 'evil'], [id, 'grusk']);
  const [me, foe] = [heroOf(s, 0), heroOf(s, 1)];
  Object.assign(me, { x: 53, z: 83 });
  Object.assign(foe, { x: 59, z: 83 });
  s.units = [me, foe];
  const soldier = addUnit(s, 'footman', 'evil', 1, { x: 55.5, z: 83 });
  const goesTo = (x: number, foeUnder: number | null) => {
    let to: unknown;
    // Asked for while it isn't ready, it goes straight to the game, which then says why.
    new Aim(new THREE.Object3D(), (_, p) => { to = p; }).press(slot, wardenOf(id).abilities[slot], false, s, 0, { at: { x, z: 83 }, foe: foeUnder, friend: null });
    return to;
  };
  it('goes to a warden close to the pointer, though a soldier is closer', () => expect(goesTo(56.4, null)).toEqual({ x: foe.x, z: foe.z }));
  it('still goes to the soldier under the pointer', () => expect(goesTo(55.6, soldier.id)).toEqual({ x: soldier.x, z: soldier.z }));
});

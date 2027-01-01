// The rules of the battle behind the menu, much simpler than those of a match. Two sides keep marching into each other, and neither ever wins:
// whoever is pushed back hits harder and gets help sooner, and nobody goes far past the middle.

import { SOLDIERS, type SoldierKind } from '../sim/balance';
import { isGuard, type GuardKind } from './troops';

export type Side = 'good' | 'evil';
export const SIDES = ['good', 'evil'] as const;
export type Kind = SoldierKind | GuardKind;

/** Camp monsters have their numbers elsewhere, and here they only have to look right. */
const GUARDS = { goblin: { hp: 190, damage: 13, attackEvery: 1, range: 1.2, speed: 7.5, radius: 0.8, squad: 4 }, brute: { hp: 620, damage: 40, attackEvery: 1.7, range: 1.6, speed: 6, radius: 1.5, squad: 1 } };
const numbersOf = (k: Kind) => (isGuard(k) ? GUARDS[k] : SOLDIERS[k]);

/** Where squads come from, how far apart they see each other, and how wide the trail is. */
export const [ENDS, SEES, WIDE] = [40, 15, 6];
/** How far past the middle anyone goes. */
export const HOLD = 8;
/** Seconds between squads, and how many may be on the field for one side. */
const [EVERY, MOST] = [5, 11];
/** Fights are over sooner here than in a match, so that there is always something going on. */
const FURY = 1.8;
/** How much harder those strike who have been pushed back all the way, and how much softer the others. */
const EVENS = 0.75;
/** The trail winds a little. */
export const bend = (x: number) => Math.sin(x * 0.05) * 1.6;
export const wayOf = (side: Side) => (side === 'good' ? 1 : -1);

/** Anyone who can be fought: a soldier, or one of the two wardens in their midst. */
export interface Foe { side: Side; x: number; z: number; radius: number; hp: number; down: number | null }
export interface Fighter extends Foe {
  kind: Kind; row: number; facing: number; wait: number; foe: Foe | null;
  /** What they did in this step: walked this fast, struck, or got ready for a blow. */
  speed: number; struck: boolean;
}

export class Skirmish {
  fighters: Fighter[] = [];
  /** The wardens. Soldiers fight them too, but only other wardens can hurt them. */
  giants: Foe[] = [];
  /** Who can be sent, on either side. */
  here: Record<Side, Kind[]> = { good: [], evil: [] };
  private next: Record<Side, number> = { good: 0, evil: 0 };

  constructor(private chance: () => number = Math.random) {}

  /** Two squads on either side are about to meet. */
  begin() {
    for (const side of SIDES) { this.squad(side, 9); this.squad(side, 24); this.next[side] = EVERY * (side === 'good' ? 0.5 : 0.8); }
  }

  private squad(side: Side, from = ENDS) {
    const kind = this.here[side][Math.floor(this.chance() * this.here[side].length)];
    const { squad, hp, radius } = numbersOf(kind);
    const way = wayOf(side);
    for (let i = 0; i < squad; i++) {
      const row = (i - (squad - 1) / 2) * 2.3 + this.chance() * 0.8;
      const x = -way * (from + this.chance() * 2 + (i % 2) * 1.4);
      this.fighters.push({ side, kind, radius, x, z: bend(x) + row, row, facing: (way * Math.PI) / 2, hp, wait: this.chance() * 0.4, down: null, foe: null, speed: 0, struck: false });
    }
  }

  private standing(side: Side) { return this.fighters.filter((f) => f.side === side && f.down === null); }

  /** How far Good has the upper hand, from -1 to 1, by where the two sides meet. */
  get favor(): number {
    const lead = (side: Side) => Math.max(-HOLD * 2, ...this.standing(side).map((f) => f.x * wayOf(side)));
    return Math.max(-1, Math.min(1, (lead('good') - lead('evil')) / 2 / HOLD));
  }

  step(dt: number) {
    const favor = this.favor;
    for (const side of SIDES) {
      const behind = Math.max(0, -favor * wayOf(side));
      if (!this.here[side].length || (this.next[side] -= dt * (1 + behind * 1.5)) > 0) continue;
      this.next[side] = EVERY * (0.8 + this.chance() * 0.5);
      if (this.standing(side).length < MOST - 3) this.squad(side);
    }
    for (const f of this.fighters) {
      f.struck = false;
      f.speed = 0;
      if (f.down !== null) { f.down += dt; continue; }
      const own = numbersOf(f.kind);
      const way = wayOf(f.side);
      const gap = (o: Foe) => Math.hypot(o.x - f.x, o.z - f.z) - f.radius - o.radius;
      if (!f.foe || f.foe.down !== null || gap(f.foe) > own.range + 1) {
        f.foe = null;
        let best = SEES;
        for (const o of this.fighters) if (o.side !== f.side && o.down === null && gap(o) < best) { f.foe = o; best = gap(o); }
        // The wardens have each other, so soldiers only turn to one who is a good deal closer than anybody else.
        for (const o of this.giants) if (o.side !== f.side && gap(o) + 4 < best) { f.foe = o; best = gap(o) + 4; }
      }
      const near = !!f.foe && gap(f.foe) <= own.range;
      // Far enough. The others will come.
      const on = f.x * way;
      const waits = !near && (!f.foe || f.foe.x * way > on) && on > (f.foe ? HOLD + 3 : HOLD - 2 + f.row * 0.3);
      let [dx, dz] = f.foe ? [f.foe.x - f.x, f.foe.z - f.z] : [way, waits ? 0 : (bend(f.x + way * 3) + f.row - f.z) * 0.3];
      const turn = Math.atan2(dx, dz) - f.facing;
      f.facing += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 9));
      f.wait -= dt;
      const [wasX, wasZ] = [f.x, f.z];
      if (near) {
        if (f.wait <= 0) { f.wait = own.attackEvery; f.struck = true; this.hurt(f.foe!, own.damage * FURY * (1 - EVENS * favor * way)); }
      } else {
        f.wait = Math.max(f.wait, 0.35);
        if (!waits) {
          const long = Math.hypot(dx, dz) || 1;
          f.x += (dx / long) * own.speed * dt;
          f.z += (dz / long) * own.speed * dt;
        }
      }
      for (const o of [...this.fighters, ...this.giants]) {
        if (o === f || o.down !== null) continue;
        [dx, dz] = [f.x - o.x, f.z - o.z];
        const [far, room] = [Math.hypot(dx, dz) || 0.01, (f.radius + o.radius) * 0.95];
        if (far < room) { const push = (room - far) * Math.min(0.5, dt * 5); f.x += (dx / far) * push; f.z += (dz / far) * push; }
      }
      f.speed = near || waits ? 0 : Math.hypot(f.x - wasX, f.z - wasZ) / dt;
    }
  }

  private hurt(foe: Foe, damage: number) {
    if (this.giants.includes(foe)) return;
    foe.hp -= damage;
    if (foe.hp <= 0 && foe.down === null) foe.down = 0;
  }

  /** What a warden does to the soldiers around the place they strike. */
  sweep(side: Side, x: number, z: number, radius: number, damage: number) {
    const easy = 1 - EVENS * this.favor * wayOf(side);
    for (const f of this.fighters) if (f.side !== side && f.down === null && Math.hypot(f.x - x, f.z - z) < radius + f.radius) this.hurt(f, damage * easy);
  }
}

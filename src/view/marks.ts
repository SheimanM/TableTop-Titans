// Signs on a unit that show what is at work on it: stars for a stun, vines for a root, a bubble for a shield.

import * as THREE from 'three';
import { isSoldier, type Unit } from '../sim/game';
import type { FxKind } from '../sim/wardens';
import type { Crowd } from './crowd';
import { shared } from './magic';

const BALL = new THREE.IcosahedronGeometry(1, 2);
const SPARK = new THREE.OctahedronGeometry(0.42);
const FLAME = new THREE.ConeGeometry(0.4, 1.3, 5);
const disc = (inner: number, outer: number) => new THREE.RingGeometry(inner, outer, 32).rotateX(-Math.PI / 2);
const FEET = disc(1.2, 2.2);
const GLOW = disc(0.1, 2.6);
const BEAT = disc(1.25, 1.6);
const VINE = new THREE.TorusGeometry(1.5, 0.22, 5, 18).rotateX(Math.PI / 2);
const HALO = new THREE.TorusGeometry(1.1, 0.16, 5, 20).rotateX(Math.PI / 2);
const BAR = new THREE.BoxGeometry(2.2, 0.16, 0.3).rotateY(Math.PI / 4);

type Sign = { when: FxKind[]; make(g: THREE.Group): void; move?(g: THREE.Group, time: number): void };
const add = (g: THREE.Group, geo: THREE.BufferGeometry, color: number, opacity: number, y: number) => {
  const m = new THREE.Mesh(geo, shared(color, opacity));
  m.visible = false; // a Crowd draws it
  m.position.y = y;
  g.add(m);
  return m;
};
/** Several alike shapes in a circle. */
const circle = (g: THREE.Group, n: number, out: number, geo: THREE.BufferGeometry, color: number, y: number) => {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    add(g, geo, color, 0.9, y).position.set(Math.cos(a) * out, y, Math.sin(a) * out);
  }
};
const bubble = (color: number, opacity: number) => (g: THREE.Group) => { add(g, BALL, color, opacity, 1.9).scale.set(2, 2.4, 2); };
const spin = (g: THREE.Group, time: number) => { g.rotation.y = time * 4; };

/** Soldiers who march to a drum. There can be a whole army of them, so it is a thin ring that beats, and not a red glow. */
const DRUM: Sign = { when: ['rage'], make: (g) => { add(g, BEAT, 0xf4c542, 0.6, 0.08); }, move: (g, t) => { g.scale.setScalar(1 + 0.18 * Math.max(0, Math.sin(t * 9))); } };
const drummed = (u: Unit) => isSoldier(u) && 'rage' in u.fx && 'speed' in u.fx;

const SIGNS: Sign[] = [
  { when: ['stun'], make: (g) => circle(g, 4, 1.2, SPARK, 0xffe24a, 4.2), move: spin },
  { when: ['silence'], make: (g) => { add(g, HALO, 0xd08aff, 0.95, 4.2); add(g, BAR, 0xd08aff, 0.95, 4.2); } },
  { when: ['root'], make: (g) => { add(g, VINE, 0x6ad05a, 0.95, 0.4); add(g, VINE, 0x3f8a3a, 0.95, 1).scale.setScalar(0.8); } },
  { when: ['slow'], make: (g) => { add(g, FEET, 0x7ad0ff, 0.4, 0.1); } },
  { when: ['weak'], make: (g) => { add(g, GLOW, 0x8a2ac0, 0.45, 0.09); } },
  { when: ['burn'], make: (g) => circle(g, 4, 1.1, FLAME, 0xff7a1a, 1.4), move: (g, t) => { g.rotation.y = t; g.scale.y = 1 + 0.25 * Math.sin(t * 20); } },
  { when: ['shield'], make: bubble(0x8ac8ff, 0.3) },
  { when: ['immune'], make: bubble(0xffe07a, 0.26) },
  { when: ['tough'], make: (g) => { add(g, HALO, 0xd8c8a8, 0.8, 1.6).scale.set(1.6, 1, 1.6); }, move: spin },
  { when: ['regen'], make: (g) => circle(g, 5, 1.4, SPARK, 0x6aff8a, 0), move: (g, t) => { g.position.y = ((t * 0.8) % 1) * 3.4; g.rotation.y = t; } },
  { when: ['rage', 'frenzy'], make: (g) => { add(g, GLOW, 0xff4a2a, 0.45, 0.08); } },
  DRUM,
];

/** One unit's signs. They are made the first time they are needed. */
export class Marks {
  readonly root = new THREE.Group();
  private made = new Map<Sign, THREE.Group>();
  /** Whether anything was at work on them the last time. */
  private lit = false;

  gather(crowd: Crowd) {
    if (this.root.visible) for (const g of this.made.values()) if (g.visible) for (const m of g.children) crowd.add(m as THREE.Mesh);
  }

  /** `shown` are effects that the body itself already shows, and `covered` those that a spell draws in a way of its own. */
  show(u: Unit, time: number, size: number, shown: readonly FxKind[] | undefined, covered: () => readonly FxKind[]) {
    this.root.scale.setScalar(size);
    // Most of the time nothing is at work on most of them.
    let any = false;
    for (const _ in u.fx) { any = true; break; }
    if (!any && !this.lit) return;
    this.lit = any;
    const hides = any ? covered() : [];
    for (const sign of SIGNS) {
      let on = false;
      for (const k of sign.when) if (k in u.fx && !shown?.includes(k) && !hides.includes(k)) on = true;
      if (on && 'life' in u.fx && sign.when.includes('rage')) on = false; // stronger summons are not enraged
      if (on && sign.when.includes('rage') && drummed(u) !== (sign === DRUM)) on = false;
      let g = this.made.get(sign);
      if (on && !g) {
        g = new THREE.Group();
        sign.make(g);
        this.made.set(sign, g);
        this.root.add(g);
      }
      if (g) g.visible = on;
      if (on) sign.move?.(g!, time);
    }
  }
}

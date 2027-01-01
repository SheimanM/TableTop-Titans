// What the mercenaries' blows look like. They borrow from the wardens: Ignara's fire, Isolde's ice and rime, Pim's
// bombs, Torrgar's cracked ground, Grusk's thrown axe and blood, Marrow's poison and Vesper's shadows.

import * as THREE from 'three';
import { KNACKS, type BossKind } from '../sim/balance';
import { isAlive, radiusOf, type GameEvent, type GameState, type Unit, type UnitKind } from '../sim/game';
import type { Point } from '../sim/map';
import { slash, type Blood } from './brawler';
import { arcane } from './bosses';
import type { Act } from './captain';
import { Drip, jitter, type Fire, type Ramp } from './fire';
import { icicle, rimePatch } from './frost';
import type { Magic } from './magic';
import { bake, mat, part } from './models';

/** How high whoever flies is above the ground. */
export const FLIGHT = 4.4;

const { clamp, smoothstep } = THREE.MathUtils;
const round = () => Math.random() * Math.PI * 2;
/** Made the first time it is needed, and then used by everyone. */
const once = <T>(make: () => T) => { let it: T | undefined; return () => (it ??= make()); };

// ---------------------------------------------------------------- what flies

const axe = once(() => {
  const g = new THREE.Group();
  const [wood, steel] = [mat(0x7a5a36), mat(0xc9ced8, { metalness: 0.45, roughness: 0.4 })];
  part(g, 'tube', wood, [0.08, 1.7, 0.08], [0, 0, 0]);
  for (const s of [-1, 1]) {
    part(g, 'box', steel, [0.09, 0.5, 0.45], [0, 0.6, s * 0.25]);
    part(g, 'box', steel, [0.07, 0.85, 0.2], [0, 0.6, s * 0.52]);
  }
  bake(g);
  // The streak that Grusk's axe draws behind it.
  const streak = slash(1.05, 0.4, 2.6, 0xffffff);
  streak.material.opacity = 0.5;
  streak.rotation.z = Math.PI / 2;
  g.add(streak);
  return g;
});
const ice = once(icicle);
const rock = once(() => new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x8b7a68, roughness: 0.95, flatShading: true })));
const BALL = new THREE.IcosahedronGeometry(1, 1);
const brew = once(() => {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(BALL, new THREE.MeshBasicMaterial({ color: 0xc8ff8a, toneMapped: false })));
  const rim = new THREE.Mesh(BALL, new THREE.MeshBasicMaterial({ color: 0x2f8a3a, side: THREE.BackSide, toneMapped: false }));
  rim.scale.setScalar(1.35);
  g.add(rim);
  return g;
});

/** What they send through the air instead of a plain arrow. */
export interface Missile {
  make(): THREE.Object3D; size: number; speed: number;
  /** Where it leaves them. */
  from: number;
  /** How high it rises on its way, for each step it goes. */
  arc?: number;
  /** How fast it turns over. */
  spin?: number;
  /** What it leaves in the air behind it. */
  trail?: { ramp: Ramp; size: number; rate: number };
}
export const MISSILES: Partial<Record<UnitKind, Missile>> = {
  axethrower: { make: axe, size: 1, from: 2.6, speed: 34, spin: 17 },
  bogwitch: { make: brew, size: 0.3, from: 3.8, speed: 34, trail: { ramp: 'toxic', size: 0.32, rate: 90 } },
  frostmage: { make: ice, size: 0.8, from: 3.4, speed: 42, trail: { ramp: 'frost', size: 0.22, rate: 60 } },
  hurler: { make: rock, size: 0.8, from: 5, speed: 26, arc: 0.24, spin: 7, trail: { ramp: 'dust', size: 0.3, rate: 30 } },
};

// ---------------------------------------------------------------- what is left of it

const CUT = once(() => slash(1.5, 0.7, 2.5, 0xffffff).geometry);
const DISC = once(() => new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2));
/** A mesh whose shape is everyone's and whose paint is its own. */
const mine = (geo: THREE.BufferGeometry, color: number, vertexColors = false) => {
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, vertexColors, transparent: true, forceSinglePass: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  m.userData.kept = 'shape';
  return m;
};

/** A cut through the air, `tilt` from lying flat. */
function cut(color: number, size: number, tilt: number): Act {
  const root = new THREE.Group();
  const m = mine(CUT(), color, true);
  m.scale.setScalar(size);
  root.rotation.order = 'YXZ';
  root.rotation.z = tilt;
  root.add(m);
  return { root, life: 0.26, move: (age) => {
    m.rotation.y = 1.4 - 2.8 * smoothstep(age, 0, 0.12);
    m.material.opacity = 1 - smoothstep(age, 0.1, 0.26);
  } };
}

/** What comes out of someone's mouth: the drake's fire, the dragon's golden fire or the whelp's specks. They are named after the moves. */
export type Breath = 'Breath' | 'Gout' | 'Arcane';
/** Seconds into the fall of each boss at which they hit the ground. */
export const THUDS: Record<BossKind, number> = { ogre: 0.75, whelp: 0.44, dragon: 0.78 };

/** How long flames are on their way, and for how long they keep coming. */
const [REACHES, BREATHES] = [0.26, 0.34];

/** Everything about them that isn't part of their bodies. */
export class Knacks {
  /** The rime under those who are slow, so that a second bolt freshens it up and doesn't add another. */
  private chills = new Map<number, ReturnType<Magic['act']>>();
  private beats = 0;

  constructor(private fire: Fire, private blood: Blood, private magic: Magic, private position: (id: number) => Point | null) {}

  /** A stream of flames out of someone's mouth, which follows whoever it is meant for. */
  breathe(mouth: () => THREE.Vector3 | null, goal: () => THREE.Vector3 | null, arrived: () => void, how: Breath = 'Breath') {
    if (how === 'Arcane') { this.magic.act(arcane(mouth, goal, arrived)); return; }
    const big = how === 'Gout';
    const [from, to, drip] = [mouth() ?? new THREE.Vector3(), goal() ?? new THREE.Vector3(), new Drip()];
    let hit = false;
    this.magic.act({ root: new THREE.Group(), life: BREATHES + REACHES, move: (age, dt) => {
      if (age < BREATHES) {
        from.copy(mouth() ?? from);
        to.copy(goal() ?? to);
        for (let n = drip.take(big ? 420 : 250, dt); n > 0; n--) {
          const life = REACHES * (0.85 + 0.3 * Math.random());
          const wide = (big ? 1.7 : 1.1) / life;
          this.fire.toss(from.x + jitter(0.15), from.y + jitter(0.15), from.z + jitter(0.15), (to.x - from.x) / life + jitter(wide), (to.y - from.y) / life + jitter(wide), (to.z - from.z) / life + jitter(wide), { size: big ? 0.85 : 0.62, life: life * (big ? 1.5 : 1.15), lift: 4, ramp: big && Math.random() < 0.65 ? 'sun' : 'fire' });
        }
      }
      if (hit || age < REACHES) return;
      hit = true;
      if (big) this.fire.burst(to, to.y, 30, 9, { size: 0.5, life: 0.45, ramp: 'sun', lift: -6 });
      arrived();
    } });
  }

  /** The ground where fire has washed over it: black for a while, with small flames that go out one by one. */
  scorch(at: Point, radius: number) {
    const root = new THREE.Group();
    const [black, drip] = [mine(DISC(), 0x140c08), new Drip()];
    black.scale.setScalar(radius * 0.72);
    black.rotation.y = round();
    black.position.y = 0.13;
    root.add(black);
    this.fire.burst(at, 0.4, 26, radius * 2.4, { size: 0.55, life: 0.42 });
    this.magic.act({ root, life: 1.5, move: (age, dt) => {
      black.material.opacity = 0.5 * clamp(age / 0.1, 0, 1) * (1 - smoothstep(age, 0.7, 1.5));
      for (let n = drip.take(34 * (1 - age / 1.5), dt); n > 0; n--) {
        const [a, r] = [round(), radius * 0.75 * Math.sqrt(Math.random())];
        this.fire.toss(at.x + Math.cos(a) * r, 0.25, at.z + Math.sin(a) * r, jitter(0.4), 0.8, jitter(0.4), { size: 0.34, life: 0.5, lift: 3 });
      }
    } }, new THREE.Vector3(at.x, 0, at.z));
  }

  /** Rime creeps over the ground under someone and shrinks for as long as they are slow, as after Isolde's staff. */
  private chill(u: Unit, seconds: number) {
    const old = this.chills.get(u.id);
    if (old && old.root.parent && old.age < old.life) { old.age = Math.min(old.age, 0.3); return; }
    const [root, patch] = [new THREE.Group(), rimePatch()];
    const wide = Math.max(1.5, radiusOf(u) * (u.kind === 'hero' ? 1.35 : 1.75));
    const last = this.position(u.id) ?? u;
    patch.position.set(last.x, 0.2, last.z);
    patch.rotation.y = round();
    root.add(patch);
    const flash = this.magic.act({ root, life: seconds, move: (age) => {
      const at = isAlive(u) ? this.position(u.id) : null;
      if (at) patch.position.set(at.x, 0.2, at.z);
      const open = 1 - (1 - clamp(age / 0.22, 0, 1)) ** 3;
      const left = 1 - clamp((age - 0.3) / (seconds - 0.3), 0, 1);
      patch.scale.set(wide * open * (0.45 + 0.55 * left), wide * open * (0.4 + 0.6 * left), wide * open * (0.45 + 0.55 * left));
      patch.material.opacity = 1 - smoothstep(age, seconds - 0.35, seconds);
    } });
    this.chills.set(u.id, flash);
    this.magic.cover(u.id, 'slow', flash);
  }

  /** A blow that reached several. Returns what to show, which has to wait for whatever is still in the air. `high` is how far up it happened. */
  splash(state: GameState, e: Extract<GameEvent, { type: 'splash' }>, high: number): () => void {
    const at = { x: e.x, z: e.z };
    switch (e.kind) {
      case 'frostmage': {
        const cold = state.units.filter((u) => u.fx.slow && isAlive(u) && !KNACKS[u.kind]?.flies && Math.hypot(u.x - e.x, u.z - e.z) - radiusOf(u) < e.radius + 0.5);
        // They are slow from the throw on, but the ice only shows once the icicle is there, so nothing marks them until then.
        const wait = this.magic.act({ root: new THREE.Group(), life: 0.8, move: () => {} });
        for (const u of cold) this.magic.cover(u.id, 'slow', wait);
        return () => {
          for (const u of cold) this.chill(u, KNACKS.frostmage!.slow!.seconds);
          this.fire.burst(at, 0.7 + high, 16, e.radius * 2, { size: 0.3, life: 0.45, ramp: 'frost', lift: -4 });
        };
      }
      case 'sapper': return () => this.magic.explode(at, e.radius, false, 0.45);
      case 'hurler': case 'golem': return () => {
        this.magic.quake(at, round(), { kind: 'nova', radius: e.radius });
        this.fire.burst(at, 0.5, 22, e.radius * 2.4, { size: 0.5, life: 0.5, ramp: 'dust' });
      };
      case 'drake': return () => { if (high) this.fire.burst(at, high + 1.4, 26, 8, { size: 0.5, life: 0.4 }); else this.scorch(at, e.radius); };
      default: return () => {};
    }
  }

  /** What was thrown has arrived. `soft` is whether it met someone and not a building. */
  lands(kind: UnitKind, at: THREE.Vector3, way: THREE.Vector3, soft: boolean) {
    if (kind === 'frostmage') this.magic.splinter(at, way);
    if (kind === 'bogwitch') this.fire.burst(at, at.y, 20, 6, { size: 0.36, life: 0.45, ramp: 'toxic', lift: 1 });
    if (kind === 'axethrower') this.wound(at, way, soft, 7);
  }

  /** Blood behind whoever is hit, or splinters off a wall. */
  private wound(at: THREE.Vector3, way: THREE.Vector3, soft: boolean, count: number) {
    if (!soft) return this.fire.burst(at, at.y, 8, 5, { size: 0.32, life: 0.4, ramp: 'dust', lift: -10 });
    for (let i = 0; i < count; i++) this.blood.drip(at, way.x * (3 + 5 * Math.random()) + jitter(2.5), 2 + 4 * Math.random(), way.z * (3 + 5 * Math.random()) + jitter(2.5), 0.13);
  }

  /** A blow from close by. `at` is where it meets them. */
  blow(kind: UnitKind, at: THREE.Vector3, way: THREE.Vector3, soft: boolean) {
    const facing = Math.atan2(way.x, way.z);
    const near = at.clone().addScaledVector(way, -0.7);
    switch (kind) {
      case 'wolfrider':
        this.magic.act(cut(0xffd8c8, 0.85, 0.5), near, facing);
        return this.wound(at, way, soft, 8);
      case 'stalker': {
        const side = this.beats++ % 2 ? 1 : -1;
        this.magic.act(cut(0xb070ff, 1, side * 0.75), near, facing);
        this.fire.burst(at, at.y, 9, 5, { size: 0.26, life: 0.4, ramp: 'void', lift: 1 });
        return this.wound(at, way, soft, 4);
      }
      case 'mauler':
      case 'brute':
        this.magic.wave(at, 2.7, 0xb8ab96);
        return this.fire.burst(at, 0.4, 18, 7.5, { size: 0.5, life: 0.5, ramp: 'dust', lift: -4 });
      case 'ogre':
        this.magic.wave(at, 4.6, 0xb8ab96);
        return this.fire.burst(at, 0.5, 34, 11, { size: 0.7, life: 0.6, ramp: 'dust', lift: -4 });
      case 'dragon':
        this.magic.act(cut(0xffe08a, 2.3, 0.6), near.setY(3), facing);
        this.fire.burst(at, 2, 18, 8, { size: 0.3, life: 0.45, ramp: 'sun', lift: -12 });
        this.fire.burst(at, 0.5, 20, 9, { size: 0.55, life: 0.5, ramp: 'dust', lift: -4 });
        return this.wound(at, way, soft, 8);
      case 'drummer':
        return this.fire.burst(near, at.y, 9, 5, { size: 0.26, life: 0.4, ramp: 'sun', lift: -6 });
      case 'shieldbearer':
        this.fire.burst(at, at.y, 8, 6, { size: 0.2, life: 0.35, ramp: 'sun', lift: -12 });
        return this.fire.burst(at, 0.4, 7, 4, { size: 0.36, life: 0.4, ramp: 'dust' });
    }
  }

  /** A boss comes down for good. */
  thud(kind: BossKind, at: Point) {
    if (kind === 'whelp') return this.fire.burst(at, 0.5, 20, 7, { size: 0.5, life: 0.5, ramp: 'void', lift: 1 });
    this.magic.wave(at, 7, kind === 'dragon' ? 0xffd76a : 0xb8ab96);
    this.fire.burst(at, 0.6, 48, 13, { size: 0.9, life: 0.8, ramp: 'dust', lift: -3 });
    if (kind === 'dragon') this.fire.burst(at, 2, 40, 11, { size: 0.34, life: 0.9, ramp: 'sun', lift: -8 });
  }

  /** Something bounces off the shield: a flash of light in front of it. */
  ward(at: Point, facing: number) {
    const [sin, cos] = [Math.sin(facing), Math.cos(facing)];
    const spot = new THREE.Vector3(at.x + sin * 1.25, 1.4, at.z + cos * 1.25);
    for (let i = 0; i < 10; i++) this.fire.toss(spot.x, spot.y + jitter(0.5), spot.z, sin * 5 + jitter(4), 2 + jitter(3), cos * 5 + jitter(4), { size: 0.2, life: 0.32, ramp: 'sun', lift: -10 });
    const root = new THREE.Group();
    const glint = mine(BALL, 0xffe7a0);
    root.add(glint);
    this.magic.act({ root, life: 0.22, move: (age) => { glint.scale.set(1 + age * 3, 1.3 + age * 3, 0.14); glint.material.opacity = 0.55 * (1 - age / 0.22); } }, spot, facing);
  }

  /** What comes off them all the time. `spot` turns a place on their body into one on the board, and `from` is where their fire or staff is. Returns true when the drum is struck. */
  sheds(u: Unit, drip: Drip, dt: number, moving: boolean, spot: (x: number, y: number, z: number) => THREE.Vector3, from: THREE.Vector3 | null): boolean {
    const off = (rate: number, x: number, y: number, z: number, look: Parameters<Fire['toss']>[6], wide = 0.1, wild = 0.6) => {
      for (let n = drip.take(rate, dt); n > 0; n--) {
        const p = from ?? spot(x, y, z);
        this.fire.toss(p.x + jitter(wide), p.y + jitter(wide), p.z + jitter(wide), jitter(wild), jitter(wild), jitter(wild), look);
      }
    };
    switch (u.kind) {
      case 'sapper': off(55, 0.2, 2.3, -0.5, { size: 0.16, life: 0.34, ramp: Math.random() < 0.3 ? 'sun' : 'fire', lift: 1 }, 0.08, 1); break;
      case 'drake': off(9, 0, 3.05, 2.8, { size: 0.24, life: 0.45, lift: 4 }, 0.15); break;
      case 'bogwitch': off(9, -0.62, 3.85, 0.9, { size: 0.2, life: 0.6, ramp: 'toxic', lift: 2 }, 0.2, 0.3); break;
      case 'frostmage': off(8, -0.58, 3.7, 0.7, { size: 0.14, life: 0.6, ramp: 'frost', lift: -2.5 }, 0.25, 0.4); break;
      case 'stalker': if (moving) off(16, 0, 0.8, -0.6, { size: 0.3, life: 0.5, ramp: 'void', lift: 1.5 }, 0.4, 0.3); break;
      case 'drummer':
        if (drip.take(1.1, dt) < 1) break;
        this.beat(spot(0, 0, 0));
        return true;
    }
    return false;
  }

  /** A ring of gold runs out from the drum. */
  private beat(at: Point) {
    const root = new THREE.Group();
    const ring = mine(RING(), 0xf4c542);
    root.add(ring);
    this.magic.act({ root, life: 0.7, move: (age) => {
      const t = age / 0.7;
      ring.scale.setScalar(1.2 + 3.4 * (1 - (1 - t) ** 2));
      ring.material.opacity = 0.55 * (1 - t);
    } }, new THREE.Vector3(at.x, 0.16, at.z));
  }
}
const RING = once(() => new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2));

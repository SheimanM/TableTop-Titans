// What abilities look like. Like the rules, this reads wardens.ts: each shape has one look in the
// ability's own color, so no warden needs drawing code of its own. A few have a `look` that replaces it.

import * as THREE from 'three';
import { DT, METEOR } from '../sim/balance';
import { isAlive, radiusOf, type GameEvent, type GameState } from '../sim/game';
import type { Point, Team } from '../sim/map';
import { abilityOf } from '../sim/spells';
import type { Ability, FxKind } from '../sim/wardens';
import { SPLIT_SECONDS, splitGround, type Split } from './cracks';
import { slash, Slashes, type Brawler } from './brawler';
import { blessing, type Seraph } from './seraph';
import { graspingHand } from './fallen';
import { arrow, iceArrow, type Ranger } from './ranger';
import { FLUNG, LOBBED, blaze, embers, fizz, pop, tumble, type Bomber } from './bomber';
import { laser, turretFlight } from './turret';
import { FLOWS, Holy, WAVES, Wings, crown, star, type Back, type Paladin } from './paladin';
import type { Crowd } from './crowd';
import { TEAM_COLOR, mat } from './models';
import { flowerRing, garland, rootsBurst } from './grove';
import { Drip, crescentModel, jitter, sunSwirl, type Fire } from './fire';

const BALL = new THREE.IcosahedronGeometry(1, 1);
const DANGER = 0xff3a2a;
export const glass = (color: number, opacity: number) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, forceSinglePass: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
const paints = new Map<string, THREE.MeshBasicMaterial>();
/** One paint for everything of this color, so that a Crowd can draw it all in one go. */
export const shared = (color: number, opacity: number) => {
  const key = `${color} ${opacity}`;
  if (!paints.has(key)) paints.set(key, glass(color, opacity));
  return paints.get(key)!;
};
/** One of the many balls that drift about in a lasting place. A Crowd draws them. */
const spark = (color: number, opacity: number) => {
  const m = new THREE.Mesh(BALL, shared(color, opacity));
  m.visible = false;
  m.userData.kept = true;
  return m;
};
const flat = (geo: THREE.BufferGeometry) => geo.rotateX(-Math.PI / 2);
const free = (root: THREE.Object3D) => root.traverse((o) => {
  if (o instanceof THREE.InstancedMesh) o.dispose();
  if (!(o instanceof THREE.Mesh) || o.userData.kept) return;
  if (o.geometry !== BALL) o.geometry.dispose();
  (o.material as THREE.Material).dispose();
});

/** A short effect. `show` is given how far along it is, 0 to 1. */
interface Flash { root: THREE.Object3D; age: number; life: number; show(t: number): void }
interface Flying { root: THREE.Group; ball: THREE.Object3D; chain: THREE.Mesh | null; caster: number; from: Point; to: Point; color: number; size: number; /** How far it goes. */ range: number; look: Ability['look']; waits: boolean; age: number; drip: Drip; /** Where it left the hand or the orb. */ start: THREE.Vector3 | null; /** An arrow made of specks. */ ice: ReturnType<typeof iceArrow> | null; /** A star of holy light. */ star: ReturnType<typeof star> | null }
interface Lying { root: THREE.Group; fill: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; caster: number | null; lands: number; left: number; age: number; swirl: ReturnType<typeof sunSwirl> | null; /** Its sparks go round, and inwards if it pulls people in. */ whirls: 'round' | 'in' | null; shed: Drip; slashes: Slashes | null; radius: number; flowers: ReturnType<typeof flowerRing> | null; /** Full of poison instead of colored in. */ plague: boolean; /** Who heals among the flowers, each with seeds around them. */ healed: Map<number, Healed>; /** What is still in someone's hand, or on its way here. */ thrown: Thrown | null; /** The wings of everyone who heals here. */ wings: Wings | null }
/** Leaves the hand after `leaves` seconds. `begin` gives what moves it from then on, by how far it has come, 0 to 1, and for how long it has been flying. */
interface Thrown { leaves: number; begin(): NonNullable<Thrown['fly']>; fly: ((t: number, age: number, dt: number) => void) | null }
interface Healed { ring: ReturnType<typeof garland>; age: number; inside: boolean; /** How much of the seeds shows. */ share: number; /** How far away they circle. */ out: number }

export interface Eyes {
  sees(p: Point): boolean;
  /** The color of the ground. */
  ground(p: Point): THREE.Color;
  /** Where a unit is drawn right now. */
  position(id: number): Point | null;
  /** The hands of a warden in sight. */
  hands(id: number): [THREE.Vector3, THREE.Vector3] | null;
  /** The axes of a warden in sight who throws them. */
  axes(id: number): Brawler | null;
  /** The wings and the lance of a warden in sight who has them. */
  seraph(id: number): Seraph | null;
  /** Pim, if he is in sight. */
  bomber(id: number): Bomber | null;
  /** A warden in sight who shoots with a bow. */
  ranger(id: number): Ranger | null;
  /** Edric, if he is in sight. */
  paladin(id: number): Paladin | null;
  /** Where wings would grow on a unit in sight. */
  back(id: number): Back | null;
  /** How high the health bar of a warden hangs. */
  top(id: number): number;
  /** The orb of a warden in sight who has one. */
  orb(id: number): THREE.Vector3 | null;
}

/** How much lower a thrown lance is at the end of its way than in the hand. */
const SINKS = 2.6;
/** What leaves a bow. */
const BOWED = new Set<Ability['look']>(['frost', 'volley', 'comet']);
/** How high Ignara's crescent flies if nobody saw it leave her hands. */
const SLUNG = 5.4;
const tail = new THREE.Vector3();
/** How long the seeds take to sink around someone in a ring of dandelions, before new ones come. */
const SINK = 3;
/** How far away they circle: on their own, and as a second ring around the seeds of Blossom. */
const [INNER, OUTER] = [2.7, 4.1];
/** The middle of an axe, measured from its grip. */
const MIDDLE = new THREE.Vector3(0, 0, -0.3);
/** Stands a flat slash on its edge, with its point where the head of the axe is and its tail behind the blade. */
const UPRIGHT = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0));
/** How many sparks swirl in a dark pool, and in one that pulls people in. */
const [WHIRLS, PULLED] = [16, 11];
/** Where one of them is: round and round, and for a pool that pulls people in, down into the middle. */
function whirl(m: THREE.Object3D, i: number, l: Lying, age = l.age) {
  if (l.whirls === 'round') {
    const near = 1 - Math.sqrt(0.08 + ((i * 0.618) % 1) * 0.84);
    const [r, turn] = [l.radius * (1 - near), i * 2.4 + age * (1.1 + near * 1.6)];
    m.position.set(Math.cos(turn) * r, 0.9 + 0.45 * Math.sin(age * 2.2 + i * 1.7), Math.sin(turn) * r);
    return;
  }
  // Each starts at the edge in its own time and direction, so they fill the whole pool.
  const near = ((i + 0.5) / PULLED + age * 0.4) % 1;
  const r = l.radius * 0.96 * (1 - near);
  // Faster towards the middle, like water going down a drain.
  const turn = i * 2.4 + near * near * 5 + age * 1.9;
  m.position.set(Math.cos(turn) * r, 0.4 + 1.7 * (1 - near), Math.sin(turn) * r);
  // Small where it appears and where it is swallowed.
  m.scale.setScalar((i % 3 ? 0.55 : 0.45) * Math.min(1, near * 9, (1 - near) * 5));
}

export class Magic {
  private flashes: Flash[] = [];
  private shots = new Map<number, Flying>();
  private zones = new Map<number, Lying>();
  /** Signs that a spell here already shows on someone, so that the usual one stays away. */
  /** Halos above those who were blessed. */
  private halos: Array<{ id: number; flash: Flash; seconds: number }> = [];
  private covered: Array<{ id: number; kind: FxKind; flash: Flash }> = [];

  /** Crowns above those Edric blessed, for as long as the shield holds. */
  private crowns: Array<{ id: number; /** Who gave it. */ by: number; flash: Flash; seconds: number }> = [];
  /** All wings that still lose feathers. */
  private wings: Wings[] = [];
  private holy = new Holy();

  constructor(private scene: THREE.Scene, private fire: Fire, private eyes: Eyes) { scene.add(this.holy.root); }

  clear() {
    for (const l of this.zones.values()) this.unwind(l);
    for (const f of [...this.flashes, ...this.shots.values(), ...this.zones.values()]) { this.scene.remove(f.root); free(f.root); }
    this.flashes = [];
    this.covered = [];
    this.halos = [];
    this.crowns = [];
    this.wings = [];
    this.holy.clear();
    this.shots.clear();
    this.zones.clear();
  }

  /** Hands the sparks of lasting places to the crowd that draws them. */
  crowd(crowd: Crowd) {
    for (const l of this.zones.values()) if (l.root.visible) for (const m of l.root.children) if (m.userData.spark !== undefined) crowd.add(m as THREE.Mesh);
  }

  // -------------------------------------------------------------- short effects

  private flash(root: THREE.Object3D, life: number, show: (t: number) => void): Flash {
    show(0);
    const flash = { root, age: 0, life, show };
    this.flashes.push(flash);
    this.scene.add(root);
    return flash;
  }

  burst(at: Point, size: number, color = 0xffa040) {
    const paint = glass(color, 0.9);
    const mesh = new THREE.Mesh(BALL, paint);
    mesh.position.set(at.x, 0.5, at.z);
    this.flash(mesh, 0.45, (t) => {
      mesh.scale.set(size * (0.4 + 0.6 * t), size * 0.6 * (0.4 + 0.6 * t), size * (0.4 + 0.6 * t));
      paint.opacity = 0.8 * (1 - t);
    });
  }

  pillar(at: Point | null, color: number, wide = 2.4, life = 0.9) {
    if (!at) return;
    const paint = glass(color, 0.6);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(wide, wide, 14, 24, 1, true), paint);
    mesh.position.set(at.x, 7, at.z);
    this.flash(mesh, life, (t) => {
      mesh.scale.set(1 + t * 0.5, 1, 1 + t * 0.5);
      paint.opacity = 0.6 * (1 - t);
    });
  }

  /** A ring that runs out over the ground as far as the ability reached. */
  private wave(at: Point, radius: number, color: number) {
    const root = new THREE.Group();
    const [edge, fill] = [glass(color, 0.9), glass(color, 0.35)];
    root.add(new THREE.Mesh(flat(new THREE.RingGeometry(0.86, 1, 48)), edge), new THREE.Mesh(flat(new THREE.CircleGeometry(1, 48)), fill));
    root.position.set(at.x, 0.35, at.z);
    this.flash(root, 0.5, (t) => {
      root.scale.setScalar(radius * Math.min(1, 0.25 + t * 1.6));
      edge.opacity = 0.9 * (1 - t);
      fill.opacity = 0.35 * (1 - t);
    });
  }

  /** Light that rises from someone's feet: a heal, a shield or a surge of strength. */
  private rise(at: Point, color: number) {
    const paint = glass(color, 0.8);
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.22, 6, 28).rotateX(Math.PI / 2), paint);
    this.flash(mesh, 0.7, (t) => {
      mesh.position.set(at.x, 0.3 + t * 7, at.z);
      paint.opacity = 0.85 * (1 - t);
    });
  }

  private bolt(from: Point | null, to: Point, color: number, wild: number) {
    this.burst(to, 1.8, color);
    if (!from) return;
    const root = new THREE.Group();
    const paint = glass(color, 1);
    const steps = 7;
    const way = new THREE.Vector3(to.x - from.x, 0, to.z - from.z);
    const side = new THREE.Vector3(way.z, 0, -way.x).normalize();
    let last = new THREE.Vector3(from.x, 3, from.z);
    for (let i = 1; i <= steps; i++) {
      const off = i === steps ? 0 : (Math.random() - 0.5) * wild;
      const next = new THREE.Vector3(from.x, 3 - i * 0.12, from.z).addScaledVector(way, i / steps).addScaledVector(side, off).setY(3 - i * 0.12 + off * 0.4);
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, last.distanceTo(next) + 0.2), paint);
      m.position.copy(last).lerp(next, 0.5);
      m.lookAt(next);
      root.add(m);
      last = next;
    }
    this.flash(root, 0.35, (t) => { paint.opacity = 1 - t * t; });
  }

  /** Something that lies ahead of the caster: an arc, a line or the trail of a dash. */
  private ahead(at: Point, facing: number, geo: THREE.BufferGeometry, color: number, life: number, show: (m: THREE.Mesh, t: number) => void) {
    const paint = glass(color, 0.8);
    const mesh = new THREE.Mesh(geo, paint);
    mesh.position.set(at.x, 1.5, at.z);
    mesh.rotation.y = facing; // +z points ahead
    this.flash(mesh, life, (t) => { show(mesh, t); paint.opacity = 0.8 * (1 - t); });
  }

  // -------------------------------------------------------------- events

  show(state: GameState, e: GameEvent) {
    if (e.type !== 'cast' && e.type !== 'zap' && e.type !== 'boom') return;
    const p = state.players[e.player];
    const a = abilityOf(p, e.spell);
    if (e.type === 'zap') {
      if (!this.eyes.sees(e.to)) return;
      if (a.look === 'siphon') return; // what is drawn out of them comes from fallen.ts
      if (a.look === 'grasp') return this.grasp(state, e, a.hit!.stun![p.spells[e.spell] - 1]);
      if (a.hit?.below) return this.blade(e.to, a.color);
      return this.bolt(this.eyes.sees(e) ? e : null, e.to, a.color, a.shape?.kind === 'one' && a.shape.jumps ? 4 : 1);
    }
    if (e.type === 'boom') {
      if (!this.eyes.sees(e)) return;
      if (a.look === 'quake' && (a.shape?.kind === 'line' || a.shape?.kind === 'nova')) return this.quake(e, state.units.find((u) => u.id === p.heroId)?.facing ?? 0, a.shape);
      if (a.shape?.kind === 'line') return this.breath(e, p.heroId, state.units.find((u) => u.id === p.heroId)?.facing ?? 0, a.shape.range, a.shape.width);
      if (a.look === 'roots' && a.shape?.kind === 'area') return this.roots(state, e, a.shape.radius, a.hit!.root![p.spells[e.spell] - 1]);
      if (a.look === 'turret') return this.touchdown(e);
      if ((a.look === 'dynamite' || a.look === 'slam') && a.shape?.kind === 'area') return this.explode(e, a.shape.radius, a.look === 'slam');
      if (a.look === 'sun' && a.shape?.kind === 'area') return this.sunburst(e, a.shape.radius);
      if (a.shape?.kind === 'nova') this.wave(e, a.shape.radius, a.color);
      if (a.shape?.kind === 'area') { this.burst(e, a.shape.radius, a.color); this.wave(e, a.shape.radius, a.color); }
      return;
    }
    if (a.shape?.kind === 'everywhere') {
      for (const h of state.events) {
        const struck = h.type === 'hit' && h.by === p.heroId && state.players.some((o) => o.heroId === h.target) ? this.eyes.position(h.target) : null;
        if (struck && this.eyes.sees(struck)) { this.pillar(struck, a.color, 1.2, 0.6); this.burst(struck, 3, a.color); }
      }
    }
    if (this.eyes.sees(e)) { this.cast(e, a); if (a.look === 'void') this.channel(e, a, p.heroId); }
    if (a.look === 'crown') this.crown(state, e, a.boost!.seconds);
    if (a.look === 'purge' && this.eyes.sees(e)) this.purge(state, e, a, p.heroId);
    if (a.look === 'grace') this.halo(state, e, a.boost!.seconds);
    if (a.look === 'blossom') this.garland(state, e, a.boost!.seconds);
  }

  private cast(e: Extract<GameEvent, { type: 'cast' }>, a: Ability) {
    const { shape } = a;
    const reach = (a.dash ?? a.blink)?.[e.rank - 1];
    if (shape?.kind === 'arc') {
      this.ahead(e, e.facing, flat(new THREE.RingGeometry(shape.range * 0.4, shape.range, 32, 1, -Math.PI / 2 - shape.arc / 2, shape.arc)), a.color, 0.3,
        (m, t) => m.scale.setScalar(0.6 + 0.4 * Math.min(1, t * 2)));
    }
    if (shape?.kind === 'line' && !a.windup) {
      this.ahead(e, e.facing, new THREE.ConeGeometry(shape.width / 2, 1, 4).rotateX(Math.PI / 2).translate(0, 0, 0.5), a.color, 0.35,
        (m, t) => m.scale.set(1, 0.4, shape.range * Math.min(1, 0.3 + t * 2.5)));
      this.ahead(e, e.facing, flat(new THREE.PlaneGeometry(shape.width, 1)).translate(0, -1.2, 0.5), a.color, 0.5,
        (m, t) => { m.scale.z = shape.range * Math.min(1, 0.3 + t * 2.5); });
    }
    if (shape?.kind === 'nova' && !a.windup && a.look !== 'pulse' && a.look !== 'purge' && (!reach || shape.start)) this.wave(e, shape.radius, a.color);
    if (a.look === 'gust') for (let i = 0; i < 40; i++) {
      const q = (i / 40) * Math.PI * 2;
      this.fire.toss(e.x + Math.cos(q) * 1.5, 0.4, e.z + Math.sin(q) * 1.5, Math.cos(q) * 10, 0.8 + Math.random(), Math.sin(q) * 10, { size: 0.55, life: 0.5, ramp: 'dust', lift: 1 });
    }
    if (reach && !a.windup && a.look !== 'step' && a.look !== 'gust') {
      this.ahead(e, e.facing, flat(new THREE.PlaneGeometry(2.6, 1)).translate(0, 0, 0.5), a.color, 0.4, (m, t) => { m.scale.z = reach * Math.min(1, t * 2); });
      if (a.blink) this.burst(e, 2.6, a.color);
    }
    if (a.look === 'slam') this.fire.burst(e, 0.4, 40, 8, { size: 0.5, life: 0.55, ramp: 'dust', lift: 1 });
    if (a.summon && !a.summon.throw) this.wave(e, 5, a.color);
    if (a.gives === 'self' && a.look !== 'blaze' && a.look !== 'step') this.rise(e, a.color);
    else if (typeof a.gives === 'object') {
      if ('friends' in a.gives) { if (a.look !== 'pulse') this.wave(e, a.gives.friends, a.color); }
      else { if (a.look !== 'grace' && a.look !== 'crown') this.rise(e.to, a.color); if (a.look !== 'crown') this.pillar(e.to, a.color, 1.8, 0.6); }
    }
  }

  /** What comes out of the orb for a curse: a stream to the pool it makes, and a small circle under the caster. */
  private channel(e: Extract<GameEvent, { type: 'cast' }>, a: Ability, hero: number) {
    if (!a.zone || (a.zone.hit?.push ?? 0) < 0) return;
    const reach = Math.min(1, a.zone.range / Math.max(0.01, Math.hypot(e.to.x - e.x, e.to.z - e.z)));
    const to = { x: e.x + (e.to.x - e.x) * reach, z: e.z + (e.to.z - e.z) * reach };
    const root = new THREE.Group();
    const [edge, fill] = [glass(0xa05ad0, 0), glass(a.color, 0)];
    root.add(new THREE.Mesh(flat(new THREE.RingGeometry(2.7, 3, 40)), edge), new THREE.Mesh(flat(new THREE.CircleGeometry(2.7, 40)), fill));
    root.position.set(e.x, 0.2, e.z);
    const [starts, ends, life] = [0.12, 0.6, 1];
    const drip = new Drip();
    let last = 0;
    this.flash(root, life, (t) => {
      const [age, dt] = [t * life, Math.max(0, t * life - last)];
      last = age;
      const shown = Math.min(1, age / 0.25) * Math.min(1, (1 - t) * 3);
      edge.opacity = 0.9 * shown;
      fill.opacity = 0.45 * shown;
      root.scale.setScalar(Math.min(1, 0.3 + age * 2.8));
      if (dt) {
        const q = Math.random() * Math.PI * 2;
        this.fire.toss(e.x + Math.cos(q) * 2.4, 0.4, e.z + Math.sin(q) * 2.4, -Math.sin(q) * 5, 1, Math.cos(q) * 5, { size: 0.35, life: 0.5, ramp: 'void', lift: 0 });
      }
      const orb = age > starts && age < ends ? this.eyes.orb(hero) : null;
      const flight = 0.3;
      for (let n = orb ? drip.take(190, dt) : 0; n > 0; n--) {
        // Thrown so that it comes down where the spell works.
        const [dx, dz] = [to.x + jitter(1.2) - orb!.x, to.z + jitter(1.2) - orb!.z];
        this.fire.toss(orb!.x + jitter(0.2), orb!.y + jitter(0.2), orb!.z + jitter(0.2), dx / flight, (0.6 - orb!.y) / flight + 3, dz / flight, { size: 0.42, life: flight * 1.1, ramp: 'void', lift: -20 });
      }
    });
  }

  /** Flames blown from the mouth, spreading as wide and as far as they burn. */
  private breath(at: Point, hero: number, facing: number, range: number, width: number) {
    const [dx, dz] = [Math.sin(facing), Math.cos(facing)];
    const hands = this.eyes.hands(hero);
    const mouth = hands ? (hands[0].y + hands[1].y) / 2 + 0.5 : 5.4; // she blows over her hands
    const [life, count] = [0.42, 300];
    const paint = glass(0xff7a1a, 0.5);
    const scorch = new THREE.Mesh(flat(new THREE.PlaneGeometry(width, 1)).translate(0, 0, 0.5), paint);
    scorch.position.set(at.x, 0.2, at.z);
    scorch.rotation.y = facing;
    let sent = 0;
    this.flash(scorch, 1, (t) => {
      scorch.scale.z = range * Math.min(1, 0.2 + t * 2);
      paint.opacity = 0.28 * (1 - t);
      // It blows for the first half and burns out in the second.
      for (const due = count * Math.min(1, t * 2); sent < due; sent++) {
        const [side, speed] = [jitter(width / 2) / life, (range / life) * (0.72 + Math.random() * 0.28)];
        this.fire.toss(at.x + dx * 1.6, mouth + jitter(0.25), at.z + dz * 1.6, dx * speed + dz * side, (1.6 - mouth) / life + jitter(3), dz * speed - dx * side, { size: 0.85, life, lift: 5 });
      }
    });
  }

  /** The ground cracks open from the hammer to the edge of the hitbox, throwing up dust on its way. */
  private quake(at: Point, facing: number, shape: Split) {
    const split = splitGround(shape);
    split.root.position.set(at.x, 0, at.z);
    split.root.rotation.y = facing;
    const [sin, cos] = [Math.sin(facing), Math.cos(facing)];
    let last = 0;
    this.flash(split.root, SPLIT_SECONDS, (t) => {
      const age = t * SPLIT_SECONDS;
      split.show(age);
      for (const [x, z] of split.breaks(last, age)) {
        for (let i = 0; i < 2; i++) this.fire.toss(at.x + x * cos + z * sin, 0.4, at.z - x * sin + z * cos, jitter(3), 5 + Math.random() * 5, jitter(3), { size: 0.5, life: 0.6, ramp: 'dust', lift: -16 });
      }
      last = age;
    });
  }

  /** Roots come up all over the place, and around everyone they caught, for as long as they hold. */
  private roots(state: GameState, at: Point, radius: number, seconds: number) {
    const caught = state.units.filter((u) => 'root' in u.fx && u.hp > 0 && Math.hypot(u.x - at.x, u.z - at.z) < radius + 2);
    const life = seconds + 0.45;
    const tangle = rootsBurst(radius, this.eyes.ground(at), caught.map((u) => ({ x: u.x - at.x, z: u.z - at.z, wide: u.kind === 'hero' ? 1.5 : 0.7 })));
    tangle.root.position.set(at.x, 0, at.z);
    const flash = this.flash(tangle.root, life, (t) => tangle.show(t * life, life * (1 - t)));
    for (const u of caught) this.cover(u.id, 'root', flash);
    for (let i = 0; i < 46; i++) {
      const [a, r] = [Math.random() * Math.PI * 2, radius * Math.sqrt(Math.random())];
      this.fire.toss(at.x + Math.cos(a) * r, 0.3, at.z + Math.sin(a) * r, jitter(2.5), 5 + Math.random() * 6, jitter(2.5), { size: 0.42, life: 0.6, ramp: 'dust', lift: -18 });
    }
  }

  /** A hand of poison comes out of the ground at the back of an enemy and closes around them for as long as they are stunned. */
  private grasp(state: GameState, e: Extract<GameEvent, { type: 'zap' }>, seconds: number) {
    const held = state.units.filter((u) => u.hp > 0 && u.team !== state.players[e.player].team).sort((a, b) => Math.hypot(a.x - e.to.x, a.z - e.to.z) - Math.hypot(b.x - e.to.x, b.z - e.to.z))[0];
    const hand = graspingHand(Math.max(0.7, seconds));
    // Its palm is always towards the camera, or it can't be read as a hand.
    hand.root.position.set(e.to.x, 0, e.to.z);
    const flash = this.flash(hand.root, hand.life, (t) => {
      const at = held && held.hp > 0 ? this.eyes.position(held.id) : null;
      if (at) hand.root.position.set(at.x, 0, at.z);
      hand.show(t * hand.life);
    });
    if (held) this.cover(held.id, 'stun', flash);
    this.fire.burst(e.to, 0.4, 40, 8, { size: 0.45, life: 0.6, ramp: 'toxic', lift: -6 });
  }

  /** Dandelions circle whoever is being healed. */
  private garland(state: GameState, e: Extract<GameEvent, { type: 'cast' }>, seconds: number) {
    const friend = this.friend(state, e);
    if (!friend) return;
    const ring = garland();
    const flash = this.flash(ring.root, seconds, (t) => {
      const at = this.eyes.position(friend.id);
      ring.root.visible = !!at && this.eyes.sees(at);
      if (at) ring.root.position.set(at.x, 0, at.z);
      ring.show(t, t * seconds);
    });
    this.cover(friend.id, 'regen', flash);
  }

  /** The friend a spell was cast on. */
  private friend(state: GameState, e: Extract<GameEvent, { type: 'cast' }>) {
    const team = state.units.find((u) => u.id === state.players[e.player].heroId)?.team;
    const far = (p: Point) => Math.hypot(p.x - e.to.x, p.z - e.to.z);
    return state.units.filter((u) => u.kind === 'hero' && u.team === team && u.hp > 0).sort((a, b) => far(a) - far(b))[0];
  }

  /** A halo rises over a friend and stays above their head for as long as the blessing does. */
  private halo(state: GameState, e: Extract<GameEvent, { type: 'cast' }>, seconds: number) {
    const friend = this.friend(state, e);
    if (!friend) return;
    // A new one replaces the last.
    for (const h of this.halos) if (h.id === friend.id) h.flash.age = h.flash.life;
    const light = blessing(seconds, this.eyes.top(friend.id) - 0.7);
    const flash = this.flash(light.root, light.life, (t) => {
      const at = this.eyes.position(friend.id);
      light.root.visible = !!at && this.eyes.sees(at);
      if (at) light.root.position.set(at.x, 0, at.z);
      light.show(t * light.life);
    });
    this.halos.push({ id: friend.id, flash, seconds });
  }

  /** A crown comes down onto a friend and stays above their head until the shield is gone. */
  private crown(state: GameState, e: Extract<GameEvent, { type: 'cast' }>, seconds: number) {
    const friend = this.friend(state, e);
    if (!friend) return;
    for (const c of this.crowns) if (c.id === friend.id) c.flash.age = c.flash.life;
    const light = crown(seconds, this.eyes.top(friend.id) - 1.6);
    let last = 0;
    const flash = this.flash(light.root, light.life, (t) => {
      const age = t * light.life;
      const at = this.eyes.position(friend.id);
      light.root.visible = !!at && this.eyes.sees(at);
      light.show(age);
      if (at && light.root.visible) {
        light.root.position.set(at.x, 0, at.z);
        // Holy particles circle them on their way up to the crown.
        for (let n = age < seconds ? this.holy.take(`crown ${friend.id}`, age < 0.6 ? 90 : 20, Math.max(0, age - last)) : 0; n > 0; n--) {
          const [q, wide, high] = [Math.random() * 6.3, 1.7 + Math.random() * 0.8, this.eyes.top(friend.id) - 1];
          this.holy.send((k, out) => { const p = this.eyes.position(friend.id) ?? at; out.set(p.x + Math.cos(q + 5 * k) * wide, 0.3 + high * k, p.z + Math.sin(q + 5 * k) * wide); }, 1 + 0.4 * Math.random(), 0.11);
        }
      }
      last = age;
    });
    this.crowns.push({ id: friend.id, by: state.players[e.player].heroId, flash, seconds });
    this.cover(friend.id, 'shield', flash);
  }

  /** Waves of holy particles flow out of the paladin as far as the light burns, and some rise around the friend it heals. */
  private purge(state: GameState, e: Extract<GameEvent, { type: 'cast' }>, a: Ability, hero: number) {
    const radius = a.shape?.kind === 'nova' ? a.shape.radius : 6;
    const root = new THREE.Group();
    const life = WAVES[WAVES.length - 1] + FLOWS;
    const rings = WAVES.map(() => new THREE.Mesh(flat(new THREE.RingGeometry(0.9, 1, 56)), glass(0xffe58a, 0)));
    root.add(...rings);
    let last = 0;
    this.flash(root, life, (t) => {
      const age = t * life;
      const at = this.eyes.position(hero) ?? e;
      root.position.set(at.x, 0.3, at.z);
      root.visible = this.eyes.sees(at);
      WAVES.forEach((due, i) => {
        if (last < due && age >= due && root.visible) this.holy.wave(at.x, at.z, 1, radius, FLOWS, 0.24, 96);
        const k = Math.min(1, Math.max(0, (age - due) / FLOWS));
        rings[i].scale.setScalar(1 + (radius - 1) * (1 - (1 - k) ** 1.7));
        rings[i].material.opacity = k > 0 ? 0.55 * (1 - k) : 0;
      });
      last = age;
    });
    const friend = this.friend(state, e);
    if (friend) for (let i = 0; i < 40; i++) this.holy.rise(friend.x + jitter(1.8), 0.2 + 2 * Math.random(), friend.z + jitter(1.8), 4 + 4 * Math.random(), 0.8 + 0.6 * Math.random(), 0.14, 0.8);
  }

  private cover(id: number, kind: FxKind, flash: Flash) {
    // A second one replaces the first.
    for (const c of this.covered) if (c.id === id && c.kind === kind && kind === 'regen') c.flash.age = c.flash.life;
    this.covered = this.covered.filter((c) => c.id !== id || c.kind !== kind);
    this.covered.push({ id, kind, flash });
  }

  /** The effects on someone that already show in a way of their own. */
  covers(id: number): FxKind[] {
    const kinds = this.covered.filter((c) => c.id === id).map((c) => c.kind);
    // Among the dandelions, the petals that rise already show the healing.
    const at = this.eyes.position(id);
    if (at && [...this.zones.values()].some((l) => l.flowers && Math.hypot(at.x - l.root.position.x, at.z - l.root.position.z) < l.radius + 4)) kinds.push('regen');
    if (this.wings.some((w) => w.shows(id))) kinds.push('regen', 'tough');
    return kinds;
  }

  /** The swirl flares up and then slowly fades. */
  private sunburst(at: Point, radius: number) {
    const swirl = sunSwirl(radius);
    const root = new THREE.Group();
    const paint = glass(0xffe08a, 0.5);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.62, radius * 0.95, 9, 24, 1, true).translate(0, 4.5, 0), paint);
    root.add(swirl.mesh, beam);
    root.position.set(at.x, 0, at.z);
    this.flash(root, 1.3, (t) => {
      swirl.show(1 - t * t, 1);
      paint.opacity = 0.5 * Math.max(0, 1 - t * 3);
      beam.scale.set(1, 0.4 + Math.min(1, t * 5) * 0.6, 1);
    });
    for (let i = 0; i < 70; i++) {
      const [a, r] = [Math.random() * Math.PI * 2, radius * Math.sqrt(Math.random())];
      // Around the middle and up.
      this.fire.toss(at.x + Math.cos(a) * r, 0.4, at.z + Math.sin(a) * r, -Math.sin(a) * r * 1.6, 4 + Math.random() * 9, Math.cos(a) * r * 1.6, { size: 0.5, life: 0.75, ramp: 'sun', lift: 2 });
    }
  }

  /** A bang that fills the whole circle and leaves the ground black. With the whole bag, the rest of it goes off all around right after. */
  private explode(at: Point, radius: number, whole: boolean) {
    const root = new THREE.Group();
    const [black, light] = [glass(0x140c08, 0), glass(0xfff0c0, 0)];
    const scorch = new THREE.Mesh(flat(new THREE.CircleGeometry(radius * 0.8, 14)), black);
    const ball = new THREE.Mesh(BALL, light);
    scorch.position.y = 0.13;
    root.add(scorch, ball);
    root.position.set(at.x, 0, at.z);
    blaze(at, radius, whole ? 2.4 : 1, this.fire);
    this.wave(at, radius, 0xffa040);
    const life = whole ? 3.4 : 1.9;
    let popped = 0;
    this.flash(root, life, (t) => {
      const age = t * life;
      const { flash, scorch: dark } = embers(age, life);
      light.opacity = 0.95 * flash;
      ball.scale.setScalar(radius * (0.3 + 2.2 * Math.min(0.16, age)));
      ball.visible = flash > 0;
      black.opacity = 0.62 * dark;
      for (const due = whole ? Math.min(12, Math.floor((age - 0.08) / 0.05)) : 0; popped < due; popped++) {
        const [a, r] = [popped * 2.4, radius * (0.35 + 0.5 * Math.random())];
        pop(tail.set(at.x + Math.cos(a) * r, 0.7, at.z + Math.sin(a) * r), this.fire);
      }
    });
  }

  /** The turret is on its feet. */
  private touchdown(at: Point) {
    this.fire.burst(at, 0.3, 34, 7, { size: 0.5, life: 0.55, ramp: 'dust', lift: 1 });
    this.wave(at, 2.6, 0x7ac8ff);
  }

  /** The shot of a turret. */
  beam(from: THREE.Vector3, to: THREE.Vector3) {
    const ray = laser(from, to);
    this.flash(ray.root, 0.36, (t) => ray.show(t));
    this.fire.burst(to, to.y, 16, 7, { size: 0.26, life: 0.35, ramp: 'frost', lift: -8 });
  }

  /** What comes down in a chosen place out of the hand, or off the slingshot, of the one who aimed. */
  private throws(a: Ability, l: Lying, team: Team, caster: number): Thrown | null {
    if (a.look !== 'dynamite' && a.look !== 'turret') return null;
    const start = (thing: 'stick' | 'tball') => {
      const from = this.eyes.bomber(caster)?.where(thing);
      const by = this.eyes.position(caster) ?? l.root.position;
      return (from ?? new THREE.Vector3(by.x, 5, by.z)).sub(l.root.position);
    };
    const drip = new Drip();
    if (a.look === 'turret') return { leaves: LOBBED, fly: null, begin: () => {
      const seconds = l.lands - LOBBED;
      const flight = turretFlight(mat(TEAM_COLOR[team]), start('tball'), 0.52);
      l.root.add(flight.root);
      return (t, _, dt) => flight.show(t, seconds, dt, l.root.visible ? this.fire : null);
    } };
    return { leaves: FLUNG, fly: null, begin: () => {
      const stick = this.eyes.bomber(caster)?.loose('stick');
      if (!stick) return () => {};
      const [from, to] = [start('stick'), new THREE.Vector3(0, 0.35, 0)];
      l.root.add(stick);
      return (t, age, dt) => { tumble(stick, from, to, t, 1 + from.length() * 0.12, age, 17); if (l.root.visible) fizz(stick, drip, dt, this.fire, 150); };
    } };
  }

  private blade(at: Point, color: number) {
    const paint = glass(color, 0.9);
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(1.3, 9, 4).rotateX(Math.PI), paint);
    this.flash(mesh, 0.55, (t) => {
      mesh.position.set(at.x, 4.5 + 10 * Math.max(0, 1 - t * 3), at.z);
      paint.opacity = 0.9 * (1 - t);
    });
  }

  // -------------------------------------------------------------- things that stay

  /** Call after each game step. */
  sync(state: GameState, team: Team) {
    // The dandelions go when the one they circle falls.
    for (const c of this.covered) if (c.kind === 'regen' && !state.units.some((u) => u.id === c.id && u.hp > 0)) c.flash.age = c.flash.life;
    // Nor does a halo stay above someone who has fallen.
    for (const h of this.halos) if (!state.units.some((u) => u.id === h.id && u.hp > 0)) h.flash.age = Math.max(h.flash.age, h.seconds);
    // A crown fades as soon as the shield is used up.
    for (const c of this.crowns) if (!state.units.some((u) => u.id === c.id && u.hp > 0 && u.fx.shield)) { c.flash.age = Math.max(c.flash.age, c.seconds); this.eyes.paladin(c.by)?.spent(); }
    const alive = new Set<number>();
    for (const m of state.shots) {
      alive.add(m.id);
      let f = this.shots.get(m.id);
      if (!f) this.shots.set(m.id, (f = this.addShot(abilityOf(state.players[m.player], m.slot), m.by, m, m.wait > 0)));
      if (f.waits && m.wait <= 0) { f.waits = false; f.age = 0; f.ball.visible = true; f.to = { x: m.x, z: m.z }; f.start = this.leaves(f); if (f.look === 'axe') this.arm(f); if (f.look === 'lance') { const lance = this.eyes.seraph(f.caster)?.loose(); if (lance) f.ball.add(lance); } f.root.userData = { dx: Math.sin(f.root.rotation.y), dz: Math.cos(f.root.rotation.y) }; }
      f.from = f.to;
      f.to = { x: m.x, z: m.z };
      f.root.visible = this.eyes.sees(m);
      f.root.rotation.y = Math.atan2(m.dx, m.dz);
    }
    for (const [id, f] of this.shots) {
      if (alive.has(id)) continue;
      // What never left the hands leaves nothing behind.
      if (f.root.visible && !f.waits) {
        if (f.look === 'crescent') { this.fire.burst(f.to, f.root.position.y + 0.4, 90, 15, { size: 0.8, life: 0.6 }); this.wave(f.to, f.size * 0.8, f.color); }
        else if (f.look === 'axe') this.stick(f);
        else if (f.look === 'lance') this.shatter(f);
        else if (f.look === 'volley') this.fire.burst(f.to, f.root.position.y, 7, 5, { size: 0.28, life: 0.3, ramp: 'dust', lift: -10 });
        else if (f.look === 'frost') this.fire.burst(f.to, f.root.position.y, 46, 9, { size: 0.42, life: 0.5, ramp: 'frost', lift: -8 });
        else if (f.look === 'comet') { this.fire.burst(f.to, f.root.position.y, 130, 16, { size: 0.62, life: 0.75, ramp: 'frost', lift: -8 }); this.wave(f.to, f.size * 1.4, f.color); }
        else if (f.look === 'smite') { this.holy.burst(f.root.position, 70, 4.2, 0.2); this.wave(f.to, f.size * 1.5, f.color); }
        else this.burst(f.to, f.size * 1.2, f.color);
        if (f.look === 'void') this.fire.burst(f.to, 2, 50, 9, { size: 0.5, life: 0.5, ramp: 'void' });
      }
      this.drop(this.shots, id);
    }
    for (const z of state.zones) {
      alive.add(z.id);
      const p = state.players[z.player];
      let l = this.zones.get(z.id);
      if (!l) this.zones.set(z.id, (l = this.addZone(abilityOf(p, z.slot), z.lands, z.left, p.team === team, z.by)));
      const fresh = !l.age && !l.thrown;
      l.left = z.left;
      l.root.visible = this.eyes.sees(z);
      l.root.position.set(z.x, 0, z.z);
      if (fresh && z.lands) l.thrown = this.throws(abilityOf(p, z.slot), l, p.team, z.by);
      if (l.flowers) this.heals(l, state, z, p.team);
      // He has wings wherever he stands, everyone else for as long as they heal.
      l.wings?.give(state.units.filter((u) => u.team === p.team && isAlive(u) && (u.id === z.by || Math.hypot(u.x - z.x, u.z - z.z) - radiusOf(u) < l!.radius)).map((u) => u.id), (id) => this.eyes.back(id));
    }
    for (const id of [...this.zones.keys()]) if (!alive.has(id)) { this.unwind(this.zones.get(id)!); this.drop(this.zones, id); }
  }

  /** Dandelion seeds circle every friend in the ring, just as they do around someone healed by Blossom. */
  private heals(l: Lying, state: GameState, at: Point, team: Team) {
    for (const h of l.healed.values()) h.inside = false;
    for (const u of state.units) {
      // Her flower people go without, or their little crowd would vanish among the seeds.
      if (u.kind === 'carnation' || u.team !== team || !isAlive(u) || Math.hypot(u.x - at.x, u.z - at.z) - radiusOf(u) >= l.radius) continue;
      let h = l.healed.get(u.id);
      if (!h) {
        const ring = u.kind === 'hero' ? garland() : garland(3, 0.6);
        l.healed.set(u.id, (h = { ring, age: 0, inside: true, share: 1, out: this.blooms(u.id) ? OUTER : INNER }));
        // Placed by the one they circle, not by the ring on the ground.
        this.scene.add(ring.root);
      }
      h.inside = true;
    }
  }

  /** Their shape and paint are shared, so there is nothing else to clean up. */
  private unwind(l: Lying) { for (const h of l.healed.values()) this.scene.remove(h.ring.root); }

  /** Whether the seeds of Blossom circle someone right now. */
  private blooms(id: number) { return this.covered.some((c) => c.id === id && c.kind === 'regen'); }

  private circle(l: Lying, dt: number) {
    for (const [id, h] of l.healed) {
      const at = this.eyes.position(id);
      h.age += dt;
      h.share = Math.min(1, Math.max(0, h.share + (h.inside ? dt : -dt) * 4));
      if (!at || (!h.inside && !h.share)) { this.scene.remove(h.ring.root); l.healed.delete(id); continue; }
      h.ring.root.visible = this.eyes.sees(at);
      h.ring.root.position.set(at.x, 0, at.z);
      // The other way round than Blossom's, so that two rings read as two.
      h.ring.root.rotation.y = -3 * h.age;
      h.out += ((this.blooms(id) ? OUTER : INNER) - h.out) * Math.min(1, dt * 5);
      const round = h.age % SINK;
      // Each new round of seeds opens as the last one goes into the ground.
      h.ring.show(round / SINK, h.age, h.share * Math.min(1, round * 4, l.left * 4), h.out);
    }
  }

  private drop<T extends { root: THREE.Object3D }>(from: Map<number, T>, id: number) {
    const { root } = from.get(id)!;
    this.scene.remove(root);
    free(root);
    from.delete(id);
  }

  /** Where a shot comes from: an orb, or the hand that throws. */
  private leaves(f: Flying): THREE.Vector3 | null {
    if (f.look === 'crescent') {
      const hands = this.eyes.hands(f.caster);
      return hands && hands[0].lerp(hands[1], 0.5);
    }
    if (f.look === 'smite') return this.eyes.paladin(f.caster)?.head() ?? null;
    if (BOWED.has(f.look)) return this.eyes.ranger(f.caster)?.nock() ?? null;
    return f.look === 'axe' || f.look === 'lance' ? this.eyes.hands(f.caster)?.[1] ?? null : this.eyes.orb(f.caster);
  }

  /** The axe itself, tumbling end over end with its blade first, and a thin streak behind the blade. */
  private arm(f: Flying) {
    const axe = this.eyes.axes(f.caster)?.loose();
    if (!axe) return;
    axe.rotation.z = Math.PI / 2;
    axe.position.copy(axe.scale).multiply(MIDDLE); // it spins round its middle, not round the grip
    const streak = slash(2.5, 0.7, 2.4, 0xffffff);
    streak.material.opacity = 0.55;
    streak.quaternion.setFromRotationMatrix(UPRIGHT);
    f.ball.add(axe, streak);
  }

  /** At the end of its flight it bites into the ground, then fades away. */
  private stick(f: Flying) {
    const root = new THREE.Group();
    const axe = f.ball.children.find((o) => o.userData.kept);
    if (!axe) return;
    const size = axe.scale.x;
    root.add(axe);
    axe.position.set(0, 0, -0.1 * size);
    root.position.set(f.to.x, 0.2, f.to.z);
    root.rotation.set(0, f.root.rotation.y, 0);
    this.flash(root, 0.9, (t) => {
      const down = Math.min(1, t * 9);
      axe.rotation.set(0.5 + 0.55 * down, 0, Math.PI / 2);
      axe.position.y = 2 - 0.3 * down;
      axe.scale.setScalar(size * Math.min(1, (1 - t) * 3));
    });
  }

  /** At the end of its flight it bursts into light. */
  private shatter(f: Flying) {
    this.fire.burst(f.to, f.root.position.y, 50, 11, { size: 0.5, life: 0.5 });
    this.wave(f.to, f.size, f.color);
  }

  private addShot(a: Ability, caster: number, at: Point, waits: boolean): Flying {
    const width = a.shape?.kind === 'shot' ? a.shape.width : 2;
    const root = new THREE.Group();
    const more = { caster, from: at, to: at, color: a.color, size: width, range: a.shape?.kind === 'shot' ? a.shape.range : 1, look: a.look, waits, age: 0, drip: new Drip(), start: null, ice: null, star: null };
    if (waits && a.look === 'void') {
      const ball = new THREE.Group();
      const core = new THREE.Mesh(BALL, glass(0x1c0a38, 1));
      core.scale.setScalar(width * 0.32);
      const shine = new THREE.Mesh(BALL, glass(0xb468ff, 0.55));
      shine.scale.set(width * 0.44, width * 0.4, width * 0.62);
      ball.add(core, shine);
      ball.visible = false;
      root.add(ball);
      this.scene.add(root);
      return { root, ball, chain: null, ...more };
    }
    if (waits && a.look === 'smite') {
      const light = star(width);
      light.root.visible = false;
      root.add(light.root);
      this.scene.add(root);
      return { root, ball: light.root, chain: null, ...more, star: light };
    }
    if (waits && BOWED.has(a.look)) {
      const ice = a.look === 'comet' ? iceArrow(width * 1.15) : null;
      const ball = ice ? new THREE.Group() : arrow(a.look === 'frost', a.look === 'frost' ? 1.15 : 0.95);
      if (ice) ball.add(ice.mesh);
      ball.visible = false;
      root.add(ball);
      this.scene.add(root);
      return { root, ball, chain: null, ...more, ice };
    }
    if (waits) {
      // Nothing but loose flames until it leaves the hands. See gather().
      const ball = a.look === 'crescent' ? crescentModel(width) : a.look === 'axe' || a.look === 'lance' || a.look === 'swoop' ? new THREE.Group() : new THREE.Mesh(BALL, glass(a.color, 1));
      ball.visible = false;
      root.add(ball);
      this.scene.add(root);
      return { root, ball, chain: null, ...more };
    }
    const ball = new THREE.Mesh(BALL, glass(a.color, 1));
    ball.scale.set(width * 0.38, width * 0.34, width * 0.6);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(width * 0.36, 5, 7).rotateX(-Math.PI / 2).translate(0, 0, -2.6), glass(a.color, 0.4));
    root.add(ball, tail);
    // What pulls its target in hangs on a chain.
    let chain: THREE.Mesh | null = null;
    if ((a.hit?.push ?? 0) < 0) {
      tail.visible = false;
      chain = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 1).translate(0, 0, -0.5), glass(a.color, 0.9));
      root.add(chain);
    }
    this.scene.add(root);
    return { root, ball, chain, ...more };
  }

  private addZone(a: Ability, lands: boolean, left: number, friendly: boolean, caster: number): Lying {
    const radius = a.shape?.kind === 'area' && lands ? a.shape.radius : a.zone?.radius ?? 1;
    const root = new THREE.Group();
    const edge = new THREE.Mesh(flat(new THREE.RingGeometry(radius - 0.35, radius, 48)), glass(friendly ? a.color : DANGER, 0.9));
    const fill = new THREE.Mesh(flat(new THREE.CircleGeometry(radius, 48)), glass(lands && !friendly ? DANGER : a.color, 0.3));
    edge.position.y = 0.17;
    fill.position.y = 0.15;
    root.add(edge, fill);
    const swirl = a.look === 'sun' ? sunSwirl(radius) : null;
    if (swirl) {
      root.add(swirl.mesh);
      fill.visible = false;
    }
    const flowers = a.look === 'meadow' && !lands ? flowerRing(radius) : null;
    if (flowers) {
      root.add(flowers.root);
      // Enemies still get a thin red line, so that the edge is as clear as that of any other danger.
      edge.visible = !friendly;
      edge.scale.set(0.97, 1, 0.97);
      edge.material.opacity = 0.6;
      fill.material.color.setHex(0x6ac05a);
    }
    const slashes = a.look === 'axe' && !lands ? new Slashes(radius) : null;
    if (slashes) {
      slashes.root.position.y = 0.24;
      fill.visible = false;
    }
    const whirls = a.look !== 'void' || lands ? null : (a.zone?.hit?.push ?? 0) < 0 ? 'in' : 'round';
    if (whirls) {
      for (let i = 0; i < (whirls === 'in' ? PULLED : WHIRLS); i++) {
        const m = spark(i % 3 ? 0xa05ad0 : 0xd8a8ff, 0.85);
        m.scale.setScalar(i % 3 ? 0.36 : 0.26);
        m.userData.spark = i;
        root.add(m);
      }
    } else if (a.look === 'plague' && !lands) {
      // Nothing but poison in the air, inside a thin line that shows how far it goes. See miasma().
      fill.visible = false;
      edge.scale.set(0.985, 1, 0.985);
      edge.material.opacity = friendly ? 0.3 : 0.6;
    } else if (slashes) root.add(slashes.root);
    else if (flowers) {
      for (let i = 0; i < 46; i++) {
        const m = spark([0xff9ed0, 0xff70b8, 0xffc4e2][i % 3], 0.95);
        m.userData.spark = i;
        root.add(m);
      }
    }
    else if (!lands && a.look !== 'sanctuary') {
      // Sparks that drift around inside, so a lasting place never looks like a warning.
      for (let i = 0; i < 9; i++) {
        const m = spark(a.color, 0.75);
        const [turn, out] = [i * 2.4, radius * Math.sqrt((i + 0.5) / 9)];
        m.position.set(Math.cos(turn) * out, 0.5, Math.sin(turn) * out);
        m.scale.setScalar(0.32);
        m.userData.spark = i;
        root.add(m);
      }
    }
    this.scene.add(root);
    return { root, fill, caster: !lands && a.zone?.range === 0 ? caster : null, lands: lands ? left + DT : 0, left, age: 0, swirl, whirls, shed: new Drip(), slashes, radius, flowers, healed: new Map(), thrown: null, plague: a.look === 'plague' && !lands, wings: a.look === 'sanctuary' ? this.hallow(left + (a.zone?.boost?.seconds ?? 0)) : null };
  }

  /** The healing goes on for a moment after the ground is no longer holy, and so do the wings. `seconds` is until its very end. */
  private hallow(seconds: number) {
    const wings = new Wings(seconds);
    this.wings.push(wings);
    let last = 0;
    const life = seconds + Wings.AFTER;
    this.flash(wings.root, life, (t) => {
      const [age, dt] = [t * life, t * life - last];
      last = age;
      if (t >= 1) this.wings = this.wings.filter((w) => w !== wings);
      if (dt > 0) wings.move(dt, (id) => this.eyes.back(id), (p) => { if (Math.random() < 0.6) this.holy.rise(p.x, p.y, p.z, -1.2, 0.7, 0.1, 0.5); });
    });
    return wings;
  }

  /** Holy particles that rise all over the hallowed ground. */
  private bless(l: Lying, dt: number) {
    const { x, z } = l.root.position;
    for (let n = l.shed.take(140 * Math.min(1, l.left * 1.5), dt); n > 0; n--) {
      const [a, r] = [Math.random() * Math.PI * 2, l.radius * 0.97 * Math.sqrt(Math.random())];
      this.holy.rise(x + Math.cos(a) * r, 0.2, z + Math.sin(a) * r, 3.5 + 3.5 * Math.random(), 1.4 + 0.9 * Math.random(), 0.16 + 0.09 * Math.random(), 0.7, 5);
    }
  }

  /** Poison that drifts round and rises all over a cursed place. It thickens as what the wing throws comes down. */
  private miasma(l: Lying, dt: number) {
    const { x, z } = l.root.position;
    const much = Math.min(1, Math.max(0.1, l.age * 1.8)) * Math.min(1, l.left * 2);
    for (let n = l.shed.take(190 * much, dt); n > 0; n--) {
      const [a, r] = [Math.random() * Math.PI * 2, l.radius * 0.95 * Math.sqrt(Math.random())];
      this.fire.toss(x + Math.cos(a) * r, 0.3 + Math.random() * 0.5, z + Math.sin(a) * r, -Math.sin(a) * 1.6 + jitter(0.4), 0.7 + Math.random() * 1.2, Math.cos(a) * 1.6 + jitter(0.4), { size: 0.3, life: 1, ramp: 'toxic', lift: 0.6 });
    }
  }

  /** Flames gathering in the hands. For a breath they pool in both hands like water. */
  private gather(f: Flying, dt: number) {
    const orb = f.look === 'void' ? this.eyes.orb(f.caster) : null;
    for (let n = orb ? f.drip.take(120, dt) : 0; n > 0; n--) {
      // Drawn in from all around.
      const way = new THREE.Vector3().randomDirection();
      this.fire.toss(orb!.x + way.x * 1.8, orb!.y + way.y * 1.8, orb!.z + way.z * 1.8, -way.x * 6, -way.y * 6, -way.z * 6, { size: 0.34, life: 0.25, ramp: 'void', lift: 0 });
    }
    if (orb) return;
    const hands = this.eyes.hands(f.caster);
    if (!hands || BOWED.has(f.look) || f.look === 'quake' || f.look === 'swoop' || f.look === 'lance' || f.look === 'smite') return; // the lance sheds its own embers, see seraph.ts
    const [l, r] = hands;
    if (f.look === 'breath') {
      const wide = Math.min(0.75, 0.2 + f.age * 1.4);
      for (let n = f.drip.take(130, dt); n > 0; n--) {
        // Round and round inside the bowl of the hands, spilling a little over the rim.
        const [a, out] = [Math.random() * Math.PI * 2, wide * Math.sqrt(Math.random())];
        this.fire.toss((l.x + r.x) / 2 + Math.cos(a) * out, (l.y + r.y) / 2 + 0.35, (l.z + r.z) / 2 + Math.sin(a) * out, -Math.sin(a) * 2.2, 0.8, Math.cos(a) * 2.2, { size: 0.42, life: 0.24, lift: 4 });
      }
      return;
    }
    for (let n = f.drip.take(170, dt); n > 0; n--) {
      const h = n % 2 ? l : r;
      this.fire.toss(h.x + jitter(0.3), h.y + jitter(0.3), h.z + jitter(0.3), jitter(1), 1.5, jitter(1), { size: 0.6, life: 0.3 });
    }
  }

  /** The crescent begins no wider than her hands, opens as it leaves and sheds flames along its back. */
  private trail(f: Flying, dt: number) {
    const { x, y, z } = f.root.position;
    const open = Math.min(1, 0.3 + f.age * 3.2);
    f.ball.scale.set(open, 1.15 + 0.2 * Math.sin(f.age * 38), open);
    if (!f.root.visible) return;
    const turn = f.root.rotation.y;
    for (let n = f.drip.take(190, dt); n > 0; n--) {
      const a = jitter(1.15);
      const [side, back] = [Math.sin(a) * f.size * 0.52 * open, (Math.cos(a) - 1) * f.size * 0.5 - 0.6];
      this.fire.toss(x + Math.cos(turn) * side + Math.sin(turn) * back, y + jitter(0.4), z - Math.sin(turn) * side + Math.cos(turn) * back,
        Math.sin(turn) * 9 + jitter(1), 1, Math.cos(turn) * 9 + jitter(1), { size: 0.62, life: 0.42 });
    }
  }

  /** The cold that arrows of ice leave in the air. */
  private freeze(f: Flying, dt: number) {
    f.ice?.show(f.age);
    if (!f.root.visible) return;
    const { x, y, z } = f.root.position;
    const [dx, dz] = [Math.sin(f.root.rotation.y), Math.cos(f.root.rotation.y)];
    const [wide, back] = f.ice ? [f.size * 0.42 * Math.min(1, f.age * 4), f.size * 1.5] : [0.25, 1.4];
    for (let n = f.drip.take(f.ice ? 210 : 95, dt); n > 0; n--) {
      const [side, far] = [jitter(wide), back * Math.random()];
      this.fire.toss(x + dz * side - dx * far, y + jitter(wide * 0.6), z - dx * side - dz * far, dx * 14 + jitter(1.2), jitter(1.2), dz * 14 + jitter(1.2), { size: f.ice ? 0.36 : 0.28, life: f.ice ? 0.55 : 0.35, ramp: 'frost', lift: -1.5 });
    }
  }

  /** `blend` is how far we are between two game steps. */
  move(dt: number, blend: number) {
    for (const f of this.shots.values()) {
      const [x, z] = [f.from.x + (f.to.x - f.from.x) * blend, f.from.z + (f.to.z - f.from.z) * blend];
      f.root.position.set(x, f.look === 'crescent' ? SLUNG : 2, z);
      f.age += dt;
      if (f.start) {
        // It stays on the hand or the orb until its path has come that far, then goes down onto the path.
        const [dx, dz] = [f.root.userData.dx as number, f.root.userData.dz as number];
        const past = () => (x - f.start!.x) * dx + (z - f.start!.z) * dz;
        if (past() < 0) f.start = this.leaves(f) ?? f.start;
        f.root.position.lerpVectors(f.start, f.root.position.clone(), Math.min(1, Math.max(0, past() / 5)));
        // It crosses the whole map at the height of her hands.
        if (f.look === 'crescent') f.root.position.y = f.start.y;
        // Arrows keep the height of the bow, and dip only a little.
        if (BOWED.has(f.look) || f.look === 'smite') f.root.position.y = f.start.y - (f.start.y - 2.6) * Math.min(1, Math.max(0, past() / Math.min(f.range, 22)));
        if (f.look === 'lance') {
          // Thrown like a javelin: it keeps the height of the hand and sinks only a little on its way.
          f.root.position.y = f.start.y - SINKS * Math.min(1, Math.max(0, past() / f.range));
          f.ball.rotation.x = Math.atan2(SINKS, f.range);
        }
      }
      if (f.look === 'axe') f.ball.rotation.x += dt * 24;
      else if (f.waits) this.gather(f, dt);
      else if (f.look === 'frost' || f.look === 'comet') this.freeze(f, dt);
      else if (f.star) {
        f.star.show(f.age);
        const [p, w] = [f.root.position, f.size * 0.4];
        for (let n = f.root.visible ? f.drip.take(170, dt) : 0; n > 0; n--) this.holy.rise(p.x + jitter(w), p.y + jitter(w), p.z + jitter(w), jitter(1.2), 0.45 + 0.4 * Math.random(), 0.15, 0.9, 6);
      }
      else if (f.look === 'crescent') this.trail(f, dt);
      else if (f.look === 'void' && f.root.visible) {
        const p = f.root.position;
        for (let n = f.drip.take(150, dt); n > 0; n--) this.fire.toss(p.x + jitter(0.5), p.y + jitter(0.5), p.z + jitter(0.5), jitter(1.5), jitter(1.5), jitter(1.5), { size: 0.46, life: 0.45, ramp: 'void', lift: 0 });
      }
      const hand = f.chain && this.eyes.position(f.caster);
      if (hand) f.chain!.scale.z = Math.max(0.1, Math.hypot(hand.x - x, hand.z - z));
    }
    for (const l of this.zones.values()) {
      l.age += dt;
      if (l.lands) {
        l.left -= dt;
        const grown = Math.min(1, Math.max(0.05, 1 - l.left / l.lands));
        l.fill.scale.setScalar(grown);
        l.swirl?.show(0.45 + 0.4 * grown, 0.35 + 0.65 * grown);
        if (l.thrown && l.age > l.thrown.leaves) {
          const age = l.age - l.thrown.leaves;
          (l.thrown.fly ??= l.thrown.begin())(Math.min(1, age / (l.lands - l.thrown.leaves)), age, dt);
        }
        continue;
      }
      const at = l.caster === null ? null : this.eyes.position(l.caster);
      if (at) l.root.position.set(at.x, 0, at.z);
      // A pool out of the orb spreads from its middle.
      if (l.whirls) l.root.scale.setScalar(Math.min(1, 0.15 + l.age * 3));
      l.fill.material.opacity = (0.24 + 0.08 * Math.sin(l.age * 6)) * Math.min(1, l.left * 2 + 0.2);
      l.slashes?.move(this.eyes.axes(l.caster!), Math.min(1, l.age * 5, l.left * 4));
      l.flowers?.show(l.age, l.left);
      this.circle(l, dt);
      if (l.plague && l.root.visible) this.miasma(l, dt);
      if (l.wings && l.root.visible) this.bless(l, dt);
      const sheds = l.whirls === 'in' && l.root.visible ? l.shed.take(55, dt) : 0;
      for (const m of l.root.children) {
        const i = m.userData.spark as number | undefined;
        if (i !== undefined && l.whirls) {
          // What it sheds along its way stays there, which draws a tail behind it.
          for (let n = 0; n < sheds; n++) {
            whirl(m, i, l, l.age - (dt * n) / sheds);
            m.getWorldPosition(tail);
            this.fire.toss(tail.x, tail.y, tail.z, jitter(0.25), jitter(0.25), jitter(0.25), { size: 0.7 * m.scale.x, life: 0.55, ramp: 'void', lift: 0 });
          }
          whirl(m, i, l);
        }
        else if (i !== undefined && l.flowers) {
          // Petals that wiggle their way up.
          const up = (l.age * 0.45 + i * 0.618) % 1;
          const [turn, out, beat] = [i * 2.4, l.radius * 0.93 * Math.sqrt((i + 0.5) / 46), l.age * 5 + i];
          m.position.set(Math.cos(turn) * out + Math.sin(beat) * 0.45, 0.2 + up * 4.6, Math.sin(turn) * out + Math.cos(beat * 0.8) * 0.3);
          m.scale.setScalar((0.21 + (i % 3) * 0.05) * Math.min(1, up * 6, (1 - up) * 3) * Math.min(1, l.age * 1.5, l.left * 3));
        }
        else if (i !== undefined) m.position.y = 0.4 + ((l.age * 1.6 + i * 0.37) % 1) * 3;
      }
    }
    this.holy.move(dt);
    this.flashes = this.flashes.filter((f) => {
      f.age += dt;
      f.show(Math.min(1, f.age / f.life));
      if (f.age < f.life) return true;
      this.covered = this.covered.filter((c) => c.flash !== f);
      this.halos = this.halos.filter((h) => h.flash !== f);
      this.crowns = this.crowns.filter((c) => c.flash !== f);
      this.scene.remove(f.root);
      free(f.root);
      return false;
    });
  }
}

/** The red circle on the ground and the meteor above it. */
export function meteorModel(at: Point) {
  const ring = new THREE.Mesh(flat(new THREE.RingGeometry(METEOR.radius - 0.35, METEOR.radius, 48)), glass(DANGER, 0.95));
  const fill = new THREE.Mesh(flat(new THREE.CircleGeometry(METEOR.radius, 48)), glass(DANGER, 0.35));
  const rock = new THREE.Mesh(BALL, new THREE.MeshBasicMaterial({ color: 0xff8a3a }));
  rock.scale.setScalar(1.8);
  ring.position.set(at.x, 0.13, at.z);
  fill.position.set(at.x, 0.11, at.z);
  rock.position.set(at.x, 60, at.z);
  return { ring, fill, rock, left: METEOR.delay };
}

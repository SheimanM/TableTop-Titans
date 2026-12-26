// Small details of the last ten wardens.
import * as THREE from 'three';
import type { Slot } from '../sim/wardens';
import { batModel } from './blood';
import type { Butcher } from './butcher';
import type { Captain } from './captain';
import { flare, glaze, type Glaze } from './glaze';
import type { Gunner } from './gunner';
import type { Storm } from './storm';
import { hues, pick, sendFirst, Swarm } from './swarm';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);
const spot = new THREE.Vector3();
const way = new THREE.Vector3();
const size = new THREE.Vector3();
const turned = new THREE.Quaternion();
const round = () => Math.random() * Math.PI * 2;
const near = (n: number) => (Math.random() - 0.5) * 2 * n;

const WIND = hues(0xffffff, 0xe9deff, 0xcbb0ff, 0xa678ff);
const FROST = hues(0xffffff, 0xe6f7ff, 0xbfe8ff, 0x8accf5);
const MIST = hues(0xffffff, 0xeaf6ff, 0xd6ecfb);
const FUR = hues(0x8d93a0, 0x6a707e, 0xb4b9c4, 0xd83a2a, 0xff6a3a);
const VOLTS = hues(0xffffff, 0xd4f0ff, 0x8ad0ff, 0x4aa6ff);
const DARK = hues(0x3a1a5e, 0x6d35c4, 0xb46bff, 0xe9deff);
const RED = hues(0xff2a2a, 0xb80d18, 0xff6a5a);

/** What goes on around a warden, as far as the details care. The board tells it with each step of the game. */
export interface Around {
  /** Whether whoever looks at the screen plays this warden. */
  mine: boolean;
  /** The nearest enemy that can be seen: where, and how far. */
  foe: { x: number; z: number; far: number } | null;
  /** How much health the enemy they are after has left, 0 to 1. */
  prey: number;
  /** An enemy close by is badly hurt. */
  scent: boolean;
  mana: number;
  /** Which of Q, W, E and R could be cast now. */
  ready: boolean[];
  /** Hidden in a bush. */
  hidden: boolean;
  /** The red has them. */
  wild: boolean;
}
const NOTHING: Around = { mine: false, foe: null, prey: 1, scent: false, mana: 1, ready: [true, true, true, true], hidden: false, wild: false };

/** What the body does right now. */
export interface Doing { down: boolean; moving: boolean; idles: number; clip: string; time: number; /** How far through a pair of steps, or null. */ pace: number | null }

/** Turns a bone a little further than its move does. Not every move has a say about every bone, so this remembers what it added. */
class Nudge {
  readonly bone: THREE.Object3D;
  private base = new THREE.Quaternion();
  private put = new THREE.Quaternion();
  private at = new THREE.Vector3();
  private set = new THREE.Vector3();
  constructor(body: THREE.Object3D, name: string) {
    this.bone = body.getObjectByName(name)!;
    this.put.copy(this.base.copy(this.bone.quaternion));
    this.set.copy(this.at.copy(this.bone.position));
  }
  /** The turn that the move alone gives. */
  get plain() { if (!this.bone.quaternion.equals(this.put)) this.base.copy(this.bone.quaternion); return this.base; }
  turn(by: THREE.Quaternion) { const q = this.plain; this.put.copy(this.bone.quaternion.copy(q).multiply(by)); }
  stretch(by: number) { if (!this.bone.position.equals(this.set)) this.at.copy(this.bone.position); this.set.copy(this.bone.position.copy(this.at).multiplyScalar(by)); }
}

/** Places and directions of the model as it was built (x to their left, y up from the feet, z ahead, arms held out sideways), as a bone sees them. */
class Built {
  private from = new THREE.Matrix4();
  private floor: number;
  constructor(private skin: THREE.SkinnedMesh) {
    const { bones, boneInverses } = skin.skeleton;
    const head = boneInverses[bones.findIndex((b) => b.name === 'head')].clone().multiply(skin.bindMatrix);
    const { position } = skin.geometry.attributes;
    this.floor = Infinity;
    for (let i = 0; i < position.count; i++) this.floor = Math.min(this.floor, spot.fromBufferAttribute(position, i).applyMatrix4(head).y);
    this.from.copy(head).invert();
  }
  private to(bone: string) { const { bones, boneInverses } = this.skin.skeleton; return boneInverses[bones.findIndex((b) => b.name === bone)].clone().multiply(this.skin.bindMatrix).multiply(this.from); }
  at(bone: string, x: number, y: number, z: number) { return new THREE.Vector3(x, y + this.floor, z).applyMatrix4(this.to(bone)); }
  way(bone: string, x: number, y: number, z: number) { return new THREE.Vector3(x, y, z).transformDirection(this.to(bone)); }
}

/** Two eyes, or any other small lights that sit on a bone. */
function lights(body: THREE.Object3D, bone: string, places: THREE.Vector3[], color: number, wide: number, rays = 0) {
  const all = places.map((p) => { const f = flare(color, wide, rays); f.mesh.position.copy(p); body.getObjectByName(bone)!.add(f.mesh); return f; });
  return { show: (k: number) => all.forEach((f) => f.show(k)), turn: (a: number) => all.forEach((f) => { f.turn.value = a; }), dispose: () => all.forEach((f) => f.dispose()) };
}

/** One warden's details. Call `move` right after the moves of the body, before anything reads where its bones are. */
export abstract class Extras {
  around: Around = NOTHING;
  /** A short move to do as soon as there is time for it. */
  wants: { clip: string; lasts: number } | null = null;
  protected age = 0;
  protected since: Partial<Record<Slot, number>> = {};
  protected swarms: Swarm[] = [];
  private gone: Array<() => void> = [];
  protected built: Built;

  constructor(protected body: THREE.Object3D, protected skin: THREE.SkinnedMesh) { this.built = new Built(skin); }

  /** What they pass the time with. */
  get lingers(): { clip: string; after: number } | null { return null; }
  cast(slot: Slot) { this.since[slot] = 0; }
  /** How many wardens their R has ended. */
  wins = 0;
  crowned() { this.wins++; }
  calm() { this.since = {}; this.wants = null; for (const s of this.swarms) s.clear(); }
  move(dt: number, doing: Doing) {
    this.age += dt;
    for (const k of Object.keys(this.since) as Slot[]) this.since[k]! += dt;
    this.tick(dt, doing);
    for (const s of this.swarms) s.move(dt);
  }
  protected abstract tick(dt: number, doing: Doing): void;

  protected swarm(most: number, lean = false, shape?: THREE.BufferGeometry, opacity = 1) {
    const s = new Swarm(most, lean, shape, opacity);
    this.swarms.push(s);
    this.body.add(s.mesh);
    this.gone.push(() => s.dispose());
    return s;
  }
  protected keep<T extends { dispose(): void }>(thing: T): T { this.gone.push(() => thing.dispose()); return thing; }
  protected get unit() { return this.body.getWorldScale(size).x; }
  protected bone(name: string, out = new THREE.Vector3()) { return this.body.getObjectByName(name)!.getWorldPosition(out); }
  protected awake() { this.body.updateWorldMatrix(true, true); }
  dispose() { for (const g of this.gone) g(); }
}

const layer = (g: Glaze, lit: number, age?: number) => { g.lit.value = lit; if (age !== undefined) g.age.value = age; g.mesh.visible = lit > 0.004; };

// ---------------------------------------------------------------- Brannoc

/** What lights up on his shield with each warden his R has ended: the pink rays outside, the blue ones, the pink ones inside, the blue ones, and the boss. */
const [PINK, BLUE] = [60, 52];
const RINGS = [
  { color: PINK, from: 0.18, to: 0.27, light: 'vec3(1.0, 0.1, 0.5)' }, { color: BLUE, from: 0.18, to: 0.27, light: 'vec3(0.02, 0.55, 1.0)' },
  { color: PINK, from: 0.09, to: 0.18, light: 'vec3(1.0, 0.1, 0.5)' }, { color: BLUE, from: 0.09, to: 0.18, light: 'vec3(0.02, 0.55, 1.0)' },
  { color: null, from: 0, to: 0.09, light: 'vec3(0.62, 0.2, 1.0)' },
];
/** Where the middle of the shield is in the pose he was built in. */
const HUB = { x: 0.575, y: 1.5, z: 0 };

class BrannocExtras extends Extras {
  private rings: Glaze[] = [];
  private lit = RINGS.map(() => 0);
  /** Seconds since each came on. */
  private fresh = RINGS.map(() => 9);
  private next = 1;
  private runs = 9;
  private ends = 0;
  private starts = 1;
  constructor(body: THREE.Object3D, skin: THREE.SkinnedMesh, private captain: Captain) { super(body, skin); }
  calm() { super.calm(); this.ends = 0; this.captain.comet.value.z = this.captain.dusk.value = 0; }

  protected tick(dt: number, { down }: Doing) {
    // His stars go out as he falls.
    this.ends = down ? this.ends + dt : 0;
    this.captain.dusk.value = down ? smoothstep(this.ends, 0.05, 0.62) : 0;
    // The shield's own paint begins to glow, one ring after the other, and lights up the metal around it.
    if (this.wins && !this.rings.length) for (const { color, from, to, light } of RINGS) this.rings.push(this.keep(glaze(this.skin, (t) => {
      const r = Math.hypot(t.mid.x - HUB.x, t.mid.z - HUB.z);
      return t.bone === 'shield' && t.mid.y > HUB.y && r >= from && r < to;
    }, `
      vec2 off = home.xz - vec2(${HUB.x}, ${HUB.z}.0);
      float r = length(off), a = atan(off.y, off.x) / 6.2832 + 0.5;
      float sweep = smoothstep(0.0, 0.12, age * 1.6 - a);
      float flash = exp(-max(0.0, age * 1.6 - a) * 3.0);
      ${color === null ? `
      float core = smoothstep(0.09, 0.02, r);
      float veins = noiseG(home * 55.0 + vec3(0.0, age * 0.7, 0.0));
      tint = mix(${light}, vec3(1.0, 0.85, 1.0), clamp(0.75 * core * veins + 0.35 * core + flash, 0.0, 1.0));
      shown = lit * (0.55 + 0.3 * core + 0.08 * sin(age * 3.0));` : `
      // The rays of this color, and a little of their light on whatever lies between them.
      float rays = ${from > 0.1 ? 11 : 8}.0, one = ${color === PINK ? 3 : 1}.0;
      float beside = abs(fract(atan(off.y, off.x) / 6.2832 * rays - one / 4.0 + 0.5) - 0.5) / rays * 6.2832 * r;
      float line = smoothstep(0.0085, 0.005, beside);
      tint = mix(${light}, vec3(1.0), clamp(0.75 * smoothstep(0.0055, 0.001, beside) + 0.12 * line + 0.5 * flash, 0.0, 1.0));
      shown = lit * sweep * max(line, 0.85 * exp(-beside * 40.0)) * (0.92 + 0.08 * sin(age * 3.0 + a * 12.0));`}`, 0.0025)));
    this.rings.forEach((ring, i) => {
      const on = i < this.wins && !down;
      this.fresh[i] = i < this.wins ? this.fresh[i] + dt : 0;
      this.lit[i] += clamp((on ? 1 : 0) - this.lit[i], -dt * 2, dt * 6);
      layer(ring, this.lit[i], this.fresh[i]);
    });
    // A shooting star every now and then.
    const comet = this.captain.comet.value;
    this.runs += dt;
    if ((this.next -= dt) <= 0) { this.next = 2.6 + 3.4 * Math.random(); this.runs = 0; this.starts = 0.6 + 1.2 * Math.random(); }
    const k = this.runs / 0.62;
    comet.z = !down && k < 1 ? smoothstep(k, 0, 0.12) * (1 - smoothstep(k, 0.8, 1)) : 0;
    comet.x = lerp(-3, 3.6, k);
    comet.y = this.starts + 1.6 - 5.4 * k;
  }
}

// ---------------------------------------------------------------- Vesper

class VesperExtras extends Extras {
  private blades: Glaze | null = null;
  private shine: ReturnType<typeof lights>[] = [];
  private hurt = 0;
  private motes = this.swarm(140);
  get lingers() { return { clip: 'Twirl', after: 4 }; }
  protected tick(dt: number, { down }: Doing) {
    // The weaker they are, the brighter her daggers
    const wants = !down ? 1 - this.around.prey : 0;
    this.hurt += (wants - this.hurt) * (1 - Math.exp(-dt * 7));
    if (!this.blades) {
      this.blades = this.keep(glaze(this.skin, (t) => t.bone.startsWith('glass') && [93, 50].includes(t.color), 'tint = mix(vec3(0.75, 0.3, 1.0), vec3(1.0, 0.95, 1.0), lit * (0.5 + 0.5 * rim)); shown = lit * (0.75 + 0.25 * sin(age * 9.0 + home.z * 14.0));', 0.006, true));
      for (const [b, x] of [['glassl', 0.77], ['glassr', -0.77]] as const) this.shine.push(this.keep(lights(this.body, b, [0.12, 0.24, 0.36].map((z) => this.built.at(b, x, 1.41, z)), 0xb050ff, 0.24)));
    }
    layer(this.blades, this.hurt, this.age);
    for (const s of this.shine) s.show(this.hurt * (0.62 + 0.1 * Math.sin(this.age * 9)));
    if (this.hurt > 0.45) {
      this.awake();
      for (let n = this.motes.take('glow', 60 * this.hurt, dt); n > 0; n--) {
        const b = pick(['glassl', 'glassr'] as const);
        const p = this.body.getObjectByName(b)!.localToWorld(this.built.at(b, b === 'glassl' ? 0.77 : -0.77, 1.41, 0.05 + 0.4 * Math.random()));
        const [a, r] = [round(), 0.07 * this.unit];
        this.motes.send((k, out) => out.set(p.x + Math.cos(a) * r * k, p.y + 0.14 * this.unit * k, p.z + Math.sin(a) * r * k), 0.35 + 0.3 * Math.random(), 0.009 * this.unit, pick(DARK));
      }
    }
  }
}

// ---------------------------------------------------------------- Kiru

class KiruExtras extends Extras {
  private loose = ['tasl', 'tasr', 'knot'].map((n) => new Nudge(this.body, n));
  private across = ['tasl', 'tasr', 'knot'].map((n) => ({ x: this.built.way(n, 1, 0, 0), z: this.built.way(n, 0, 0, 1) }));
  private sway = { value: 0 };
  private now = { value: 0 };
  private plain = this.skin.material as THREE.Material;
  private airy: THREE.Material | null = null;
  private air = this.swarm(220, true, new THREE.OctahedronGeometry(1, 0).scale(0.5, 3.6, 0.5));
  private eyes: ReturnType<typeof lights> | null = null;
  private gaze: Glaze | null = null;
  private glow = 0;

  /** The wardens' paint, in which the plates of his skirt swing a little. */
  private breezy() {
    if (this.airy) return this.airy;
    glaze(this.skin, () => false, '').dispose(); // this writes down where everything was built
    const paint = this.plain.clone();
    const [base, sway, now] = [this.plain, this.sway, this.now];
    paint.onBeforeCompile = (shader, renderer) => {
      base.onBeforeCompile(shader, renderer);
      Object.assign(shader.uniforms, { sway, now });
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 home;\nuniform float sway, now;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          {
            // The lower a row hangs, the more of the wind it catches. The gusts run round him.
            float low = smoothstep(0.98, 0.7, home.y) * step(0.5, home.y) * smoothstep(0.31, 0.28, abs(home.x));
            float around = atan(home.x, home.z + 1e-4);
            float push = 0.55 + 0.45 * sin(now * 2.6 + around * 2.0) + 0.2 * sin(now * 5.3 + around * 3.0);
            transformed += inverse(mat3(bindMatrix)) * vec3(0.075, 0.014, 0.025) * push * low * sway;
          }`);
    };
    paint.customProgramCacheKey = () => `${base.customProgramCacheKey()} breezy`;
    this.keep(paint);
    return (this.airy = paint);
  }

  protected tick(dt: number, { down, moving, idles }: Doing) {
    const u = this.unit;
    // A light breeze while he stands
    const calm = !down && !moving && idles > 0.25 ? 1 : 0;
    this.sway.value += clamp(calm - this.sway.value, -dt * 2.5, dt * 1.6);
    this.now.value += dt;
    if (this.skin.material === this.plain) this.skin.material = this.breezy();
    const s = this.sway.value;
    if (s > 0) {
      this.loose.forEach((n, i) => {
        const t = this.age * 2.6 + i * 0.7;
        const push = s * (0.3 + 0.24 * Math.sin(t) + 0.1 * Math.sin(t * 2.7));
        n.turn(turned.setFromAxisAngle(this.across[i].z, push * (i === 2 ? 0.55 : 1)).multiply(new THREE.Quaternion().setFromAxisAngle(this.across[i].x, 0.16 * s * Math.sin(t * 1.4 + 1))));
      });
      const here = this.body.getWorldPosition(new THREE.Vector3());
      const side = new THREE.Vector3(1, 0, 0).transformDirection(this.body.matrixWorld);
      for (let n = this.air.take('breeze', 15 * s, dt); n > 0; n--) {
        const [y, off, far, wave] = [(0.2 + 1.5 * Math.random()) * u, near(0.55) * u, (1.5 + 0.5 * Math.random()) * u, round()];
        this.air.send((k, out) => out.set(here.x + side.x * far * (k - 0.5) - side.z * off, here.y + y + 0.05 * u * Math.sin(wave + k * 7), here.z + side.z * far * (k - 0.5) + side.x * off), 0.9 + 0.5 * Math.random(), 0.012 * u, pick(WIND));
      }
    }
    // His eyes burn while the wind holds them up
    if (!this.eyes) {
      const head = [1, -1].map((k) => this.built.at('head', 0.034 * k, 1.746, 0.12));
      this.eyes = this.keep(lights(this.body, 'head', head, 0xb070ff, 0.17));
      this.gaze = this.keep(glaze(this.skin, (t) => t.bone === 'head' && (t.color === 30 || (t.color === 50 && t.mid.y < 1.76)), 'tint = vec3(0.95, 0.85, 1.0); shown = lit;', 0.004));
    }
    const holds = !down && (this.since.r ?? 9) < 1.7 ? 1 : 0;
    this.glow += clamp(holds - this.glow, -dt * 2.5, dt * 5);
    this.eyes?.show(this.glow * (1 + 0.18 * Math.sin(this.age * 21)));
    if (this.gaze) layer(this.gaze, this.glow);
    if (this.glow > 0.3) {
      this.awake();
      for (let n = this.air.take('eyes', 34, dt); n > 0; n--) {
        // Two thin trails of light blow out of them to the sides.
        const k0 = Math.random() < 0.5 ? 1 : -1;
        const p = this.body.getObjectByName('head')!.localToWorld(this.built.at('head', 0.05 * k0, 1.75, 0.12));
        const v = new THREE.Vector3(k0 * 0.28, 0.1 + near(0.05), -0.16).multiplyScalar(u).transformDirection(this.body.matrixWorld).multiplyScalar(0.36 * u);
        this.air.send((k, out) => out.copy(p).addScaledVector(v, k).setY(p.y + 0.12 * u * k * k), 0.3 + 0.15 * Math.random(), 0.0075 * u, pick(WIND));
      }
    }
  }
}

// ---------------------------------------------------------------- Isolde

/** Six pointed petals of ice around a small spike. */
function bloom() {
  const at: number[] = [];
  const tri = (...p: number[][]) => at.push(...p.flat());
  for (let ring = 0; ring < 2; ring++) for (let i = 0; i < 6; i++) {
    const a = ((i + ring * 0.5) / 6) * Math.PI * 2;
    const [c, s, long, up, wide] = [Math.cos(a), Math.sin(a), ring ? 0.62 : 1, ring ? 0.62 : 0.26, ring ? 0.16 : 0.24];
    const put = (r: number, y: number, w: number) => [c * r - s * w, y, s * r + c * w];
    const [foot, tip, l, r, ridge] = [put(0.06, 0.03, 0), put(long, up, 0), put(long * 0.5, up * 0.42, wide), put(long * 0.5, up * 0.42, -wide), put(long * 0.5, up * 0.42 + 0.1, 0)];
    tri(foot, l, ridge); tri(l, tip, ridge); tri(tip, r, ridge); tri(r, foot, ridge); tri(foot, tip, l); tri(foot, r, tip);
  }
  for (let i = 0; i < 5; i++) { const [a, b] = [(i / 5) * Math.PI * 2, ((i + 1) / 5) * Math.PI * 2]; tri([Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12], [0, 0.7, 0], [Math.cos(b) * 0.12, 0, Math.sin(b) * 0.12]); }
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geo.computeVertexNormals();
  return geo;
}

class IsoldeExtras extends Extras {
  private flowers = new THREE.InstancedMesh(this.keep(bloom()), this.keep(new THREE.MeshStandardMaterial({ color: 0xa8dcff, emissive: 0x2f86e8, emissiveIntensity: 0.6, flatShading: true, roughness: 0.2, side: THREE.DoubleSide })), 40);
  private beds: Array<{ x: number; y: number; z: number; turn: number; big: number; age: number }> = [];
  private last: number | null = null;
  private mist = this.swarm(90, false, new THREE.IcosahedronGeometry(1, 1), 0.2);
  private air = this.swarm(220);
  private crown: Glaze | null = null;
  private tips: Array<{ at: number; light: ReturnType<typeof lights> }> = [];
  constructor(body: THREE.Object3D, skin: THREE.SkinnedMesh) {
    super(body, skin);
    this.keep(this.flowers);
    Object.assign(this.flowers, { frustumCulled: false, castShadow: false, count: 0, raycast: () => {} });
    this.flowers.userData.own = true;
    this.body.add(this.flowers);
  }
  calm() { super.calm(); this.beds = []; this.last = null; }

  protected tick(dt: number, { down, pace }: Doing) {
    const u = this.unit;
    this.awake();
    // A flower of frost under each heel, and a few smaller ones beside it
    if (pace !== null && this.last !== null && !down) {
      const foot = pace < this.last ? 'footl' : this.last < 0.5 && pace >= 0.5 ? 'footr' : null;
      if (foot) {
        const p = this.bone(foot);
        for (let i = 0; i < 4; i++) { const [a, r] = [round(), i ? (0.12 + 0.08 * Math.random()) * u : 0]; this.beds.push({ x: p.x + Math.cos(a) * r, y: 0.2, z: p.z + Math.sin(a) * r, turn: round(), big: (i ? 0.07 + 0.04 * Math.random() : 0.16) * u, age: -0.07 * i }); }
        for (let i = 0; i < 14; i++) { const [a, r, up] = [round(), (0.08 + 0.14 * Math.random()) * u, (0.05 + 0.13 * Math.random()) * u]; this.air.send((k, out) => out.set(p.x + Math.cos(a) * r * k, 0.25 + 4 * up * k * (1 - k), p.z + Math.sin(a) * r * k), 0.4 + 0.3 * Math.random(), 0.0085 * u, pick(FROST)); }
      }
    }
    this.last = pace;
    const LIVES = 2.3;
    this.beds = this.beds.filter((b) => (b.age += dt) < LIVES).slice(-40);
    const back = new THREE.Matrix4().copy(this.flowers.matrixWorld).invert();
    const m = new THREE.Matrix4();
    this.beds.forEach((b, i) => {
      // It opens with a jerk, stands, and melts flat.
      const opens = smoothstep(b.age, 0, 0.2) * (1 + 0.25 * (1 - smoothstep(b.age, 0.2, 0.4)));
      const melts = smoothstep(b.age, 1.35, LIVES);
      this.flowers.setMatrixAt(i, m.compose(spot.set(b.x, b.y, b.z), turned.setFromAxisAngle(UP, b.turn), size.set(b.big * opens * (1 - 0.55 * melts), Math.max(0.001, b.big * opens * (1 - melts) ** 1.6), b.big * opens * (1 - 0.55 * melts))).premultiply(back));
    });
    this.flowers.count = this.beds.length;
    if (this.beds.length) sendFirst(this.flowers.instanceMatrix, this.beds.length * 16);
    // Her breath, a little longer out than in
    const breath = this.age % 2.5;
    if (!down && breath < 0.7) {
      const mouth = this.body.getObjectByName('head')!.localToWorld(this.built.at('head', 0, 1.845, 0.13));
      const ahead = this.built.way('head', 0, -0.12, 1).transformDirection(this.body.getObjectByName('head')!.matrixWorld);
      for (let n = this.mist.take('breath', 42 * Math.sin((breath / 0.7) * Math.PI), dt); n > 0; n--) {
        const v = ahead.clone().add(new THREE.Vector3(near(0.24), near(0.16), near(0.24))).multiplyScalar((0.2 + 0.24 * Math.random()) * u);
        this.mist.send((k, out) => { const o = 1 - (1 - k) ** 2; out.copy(mouth).addScaledVector(v, o); out.y += 0.1 * u * k * k; }, 0.9 + 0.6 * Math.random(), (0.022 + 0.03 * Math.random()) * u, pick(MIST));
      }
      for (let n = this.air.take('breath', 26, dt); n > 0; n--) {
        const v = ahead.clone().add(new THREE.Vector3(near(0.3), near(0.25), near(0.3))).multiplyScalar((0.25 + 0.25 * Math.random()) * u);
        this.air.send((k, out) => out.copy(mouth).addScaledVector(v, 1 - (1 - k) ** 2), 0.7 + 0.5 * Math.random(), 0.0055 * u, pick(FROST));
      }
    }
    // Light runs round her crown from spike to spike
    const t = this.since.r ?? 9;
    if (!this.crown) {
      this.crown = this.keep(glaze(this.skin, (q) => q.bone === 'head' && q.mid.y > 2.085, `
        float turn = abs(atan(home.x, home.z + 0.02)) / 3.1416; // from the front to both sides, and round to the back
        float up = smoothstep(2.08, 2.3, home.y);
        float there = smoothstep(0.0, 0.1, age - turn);
        float first = there * exp(-max(0.0, age - turn) * 5.0);
        tint = mix(vec3(0.25, 0.68, 1.0), vec3(1.0), clamp(up * 0.6 + first, 0.0, 1.0));
        shown = lit * there * (0.7 + 0.3 * up);`, 0.004));
      // The point of each spike: the highest places, none of them close to another.
      const found: THREE.Vector3[] = [];
      const { position } = this.skin.geometry.attributes;
      const { bones, boneInverses } = this.skin.skeleton;
      const head = boneInverses[bones.findIndex((b) => b.name === 'head')].clone().multiply(this.skin.bindMatrix);
      const homes = this.skin.geometry.attributes.home as THREE.BufferAttribute;
      const all = Array.from({ length: position.count }, (_, i) => i).filter((i) => homes.getY(i) > 2.13 && Math.hypot(homes.getX(i), homes.getZ(i)) < 0.25).sort((a, b) => homes.getY(b) - homes.getY(a));
      for (const i of all) {
        const p = new THREE.Vector3().fromBufferAttribute(homes, i);
        if (found.length < 11 && found.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 0.05)) {
          found.push(p);
          this.tips.push({ at: Math.abs(Math.atan2(p.x, p.z + 0.02)) / Math.PI, light: this.keep(lights(this.body, 'head', [new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(head)], 0x6cc4ff, 0.34, 4)) });
        }
      }
    }
    const [runs, seen] = [clamp((t - 0.08) / 0.62, 0, 1) * 1.15, !down ? smoothstep(t, 0.04, 0.1) * (1 - smoothstep(t, 1.9, 2.8)) : 0];
    layer(this.crown, seen, runs + Math.max(0, t - 0.7));
    for (const { at, light } of this.tips) { const since = (runs - at) * 0.54; light.show(seen * (since > 0 ? 0.55 + 1.3 * Math.exp(-since * 9) : 0)); }
  }
}

// ---------------------------------------------------------------- Hookmaw

class HookmawExtras extends Extras {
  constructor(body: THREE.Object3D, skin: THREE.SkinnedMesh, private butcher: Butcher) { super(body, skin); }
  protected tick(dt: number, { down }: Doing) {
    // Once R is done, it comes back up.
    const r = this.since.r ?? 9;
    if (r >= 2.15 && r - dt < 2.15 && !down) this.butcher.burp();
  }
}

// ---------------------------------------------------------------- Fenra

class FenraExtras extends Extras {
  private ears = ([['earl', 1], ['earr', -1]] as const).map(([n, side]) => ({ nudge: new Nudge(this.body, n), side, up: this.built.way(n, 0, 1, 0), across: this.built.way(n, 1, 0, 0), yaw: 0, flat: 0, twitch: 2 * Math.random() }));
  private wild = false;
  private fur = this.swarm(260, false, new THREE.OctahedronGeometry(1, 0).scale(0.5, 2.4, 0.5));
  private eyes: ReturnType<typeof lights> | null = null;
  private gaze: Glaze | null = null;
  private glow = 0;
  private blink = 3;
  calm() { super.calm(); this.wild = false; }
  protected tick(dt: number, { down, clip, time }: Doing) {
    // Each ear listens to them by itself, and twitches now and then
    const { foe } = this.around;
    this.body.getWorldDirection(way);
    const here = this.body.getWorldPosition(spot);
    let to = 0;
    if (foe && !down) { const a = Math.atan2(foe.x - here.x, foe.z - here.z) - Math.atan2(way.x, way.z); to = Math.atan2(Math.sin(a), Math.cos(a)); }
    for (const e of this.ears) {
      const hears = foe && !down;
      // An ear turns far to its own side and back, but not much across his face.
      const yaw = hears ? clamp(to * 0.85, e.side > 0 ? -0.45 : -1.9, e.side > 0 ? 1.9 : 0.45) : 0;
      e.yaw += (yaw - e.yaw) * (1 - Math.exp(-dt * 9));
      e.flat += ((hears ? -0.16 : 0) - e.flat) * (1 - Math.exp(-dt * 9));
      if ((e.twitch -= dt) < -0.22) e.twitch = 1.4 + 2.6 * Math.random();
      const flick = hears && e.twitch < 0 ? 0.3 * Math.sin((-e.twitch / 0.22) * Math.PI * 2) : 0;
      e.nudge.turn(turned.setFromAxisAngle(e.up, e.yaw + flick).multiply(new THREE.Quaternion().setFromAxisAngle(e.across, -e.flat)));
    }
    // When the red leaves him, he shakes it off.
    if (this.wild && !this.around.wild && !down) this.wants = { clip: 'Shake', lasts: 1 };
    this.wild = this.around.wild;
    if (clip === 'Shake' && time > 0.08 && time < 0.75) {
      this.awake();
      const u = this.unit;
      for (let n = this.fur.take('fur', 300, dt); n > 0; n--) {
        const p = this.bone(pick(['head', 'chest', 'chest', 'upperarml', 'upperarmr', 'hips', 'tail2']));
        const [a, v, up] = [round(), (0.35 + 0.5 * Math.random()) * u, (0.12 + 0.35 * Math.random()) * u];
        p.x += Math.cos(a) * 0.13 * u; p.z += Math.sin(a) * 0.13 * u; p.y += near(0.08) * u;
        this.fur.send((k, out) => { const o = 1 - (1 - k) ** 2; out.set(p.x + Math.cos(a + 0.6 * o) * v * o, Math.max(0.22, p.y + up * 2 * k - 0.75 * u * k * k), p.z + Math.sin(a + 0.6 * o) * v * o); }, 0.5 + 0.4 * Math.random(), (0.007 + 0.009 * Math.random()) * u, pick(FUR));
      }
    }
    // Two lights in the leaves
    if (!this.eyes) {
      this.eyes = this.keep(lights(this.body, 'head', [1, -1].map((k) => this.built.at('head', 0.068 * k, 1.912, 0.16)), 0xffe04a, 0.2));
      this.gaze = this.keep(glaze(this.skin, (t) => t.bone === 'head' && t.color === 78, 'tint = vec3(1.0, 0.97, 0.6); shown = lit;', 0.004));
    }
    const shines = !down && this.around.hidden ? 1 : 0;
    this.glow += clamp(shines - this.glow, -dt * 4, dt * 2.5);
    if ((this.blink -= dt) < -0.13) this.blink = 1.8 + 2.4 * Math.random();
    const open = this.blink < 0 ? 0 : 1;
    this.eyes?.show(this.glow * open * (0.95 + 0.1 * Math.sin(this.age * 3)));
    if (this.gaze) layer(this.gaze, this.glow * open);
  }
}

// ---------------------------------------------------------------- Bram

class BramExtras extends Extras {
  constructor(body: THREE.Object3D, skin: THREE.SkinnedMesh, private gunner: Gunner) { super(body, skin); }
  get lingers() { return { clip: 'Swig', after: 5 }; }
  private hot: Glaze | null = null;
  private smoke = this.swarm(120, false, new THREE.IcosahedronGeometry(1, 1));
  protected tick(dt: number, { down, clip, time }: Doing) {
    // Red hot at the muzzle, and less and less towards his hands.
    this.hot ??= this.keep(glaze(this.skin, (t) => t.bone === 'barr' && (t.mid.x + 1.1) * 0.73 + (t.mid.z - 0.35) * 0.68 > -0.15, `
      float far = dot(home.xz - vec2(-1.1, 0.35), vec2(-0.68, 0.73));
      float heat = lit * smoothstep(0.75 - 0.62 * lit, 0.814, far) * (0.85 + 0.3 * noiseG(home * 24.0));
      tint = mix(vec3(0.75, 0.05, 0.0), vec3(1.0, 0.62, 0.16), smoothstep(0.35, 1.0, heat));
      shown = smoothstep(0.0, 0.55, heat) * 0.92;`, 0.003));
    layer(this.hot, this.gunner.warm);
    // A moment after the swig it comes back up as smoke.
    if (down || clip !== 'Swig' || time < BURPS || time > BURPS + 0.32) return;
    this.awake();
    const u = this.unit;
    const head = this.body.getObjectByName('head')!;
    const mouth = head.localToWorld(this.built.at('head', 0, MOUTH.y, MOUTH.z));
    const ahead = this.built.way('head', 0, 0.1, 1).transformDirection(head.matrixWorld);
    for (let n = this.smoke.take('burp', 130 * (1 - (time - BURPS) / 0.4), dt); n > 0; n--) {
      const v = ahead.clone().add(new THREE.Vector3(near(0.28), near(0.2), near(0.28))).multiplyScalar((0.25 + 0.4 * Math.random()) * u);
      const [turn, rise] = [round(), (0.16 + 0.22 * Math.random()) * u];
      this.smoke.send((k, out) => { const o = 1 - (1 - k) ** 2.4; out.copy(mouth).addScaledVector(v, o); out.x += Math.sin(turn + k * 4) * 0.04 * u * k; out.y += rise * k * k; }, 0.7 + 0.6 * Math.random(), (0.028 + 0.042 * Math.random()) * u, pick(FUMES));
    }
  }
}
/** When he burps, in seconds into Swig, and where his mouth is in the pose he was built in. */
const BURPS = 3.35;
const MOUTH = { y: 1.42, z: 0.24 };
const FUMES = hues(0xd8d2c8, 0xb8b0a6, 0x968e86, 0x787068);

// ---------------------------------------------------------------- Zephon

class ZephonExtras extends Extras {
  private shards = ['shardl', 'shardr'].map((n) => new Nudge(this.body, n));
  private pads = ['padl', 'padr'].map((n) => new Nudge(this.body, n));
  private air = this.swarm(160);
  private high = 1;
  constructor(body: THREE.Object3D, skin: THREE.SkinnedMesh, private storm: Storm) { super(body, skin); }
  protected tick(dt: number, { down }: Doing) {
    const u = this.unit;
    // Everything on his shoulders draws in before the sky opens, and jumps out with it
    const r = this.since.r ?? 9;
    if (r < 1.6 && !down) {
      const pull = smoothstep(r, 0.02, 0.36) * (1 - smoothstep(r, 0.5, 0.58));
      const jump = smoothstep(r, 0.52, 0.6) * (1 - smoothstep(r, 0.62, 1.3));
      const shake = pull * 0.03 * Math.sin(this.age * 90);
      this.shards.forEach((s) => s.stretch(1 - 0.85 * pull + 1.5 * jump + shake));
      this.pads.forEach((s) => s.stretch(1 - 0.42 * pull + 0.42 * jump + shake));
      if (pull > 0.1) {
        this.awake();
        for (let n = this.air.take('pads', 260 * pull, dt); n > 0; n--) {
          const side = pick(['padl', 'padr']);
          const v = new THREE.Vector3().randomDirection().multiplyScalar((0.35 + 0.3 * Math.random()) * u);
          const p = this.bone(side);
          this.air.send((k, out) => out.copy(p).addScaledVector(v, 1 - k * k), 0.18 + 0.1 * Math.random(), 0.01 * u, pick(VOLTS));
        }
      }
    }
    // His own light, from an ember to a blaze as his mana fills. It would tell his enemies too much, so only he sees it.
    const wants = this.around.mine ? 0.28 + 1.25 * this.around.mana ** 1.2 : 1;
    this.high += (wants - this.high) * (1 - Math.exp(-dt * 5));
    this.storm.power.value = this.high;
  }
}

// ---------------------------------------------------------------- Old Marrow

class MarrowExtras extends Extras {
  private skull = new Nudge(this.body, 'skull');
  private face = this.built.way('skull', 0, -1, 0);
  private axis = this.built.way('skull', 0, 0, 1);
  private yaw = 0;
  private bottles: Array<{ glaze: Glaze; light: ReturnType<typeof lights>; lit: number; was: boolean; at: THREE.Vector3; pops: number }> = [];
  private air = this.swarm(160);
  /** He talks to his staff, and it answers. */
  get lingers() { return { clip: 'Chat', after: 5 }; }
  protected tick(dt: number, { down, clip }: Doing) {
    // The skull keeps an eye on whoever is nearest, whatever he does with the staff, unless the two of them are talking.
    const { foe } = this.around;
    const bone = this.skull.bone;
    const plain = this.skull.plain;
    let want = 0;
    if (foe && !down && clip !== 'Chat') {
      this.awake();
      const all = bone.parent!.getWorldQuaternion(new THREE.Quaternion()).multiply(plain);
      const [a, f] = [this.axis.clone().applyQuaternion(all), this.face.clone().applyQuaternion(all)];
      const d = new THREE.Vector3(foe.x, 2, foe.z).sub(bone.getWorldPosition(spot));
      d.addScaledVector(a, -d.dot(a)).normalize();
      f.addScaledVector(a, -f.dot(a)).normalize();
      if (d.lengthSq() > 0.5) want = Math.atan2(way.crossVectors(f, d).dot(a), f.dot(d));
    }
    this.yaw += Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)) * (1 - Math.exp(-dt * 7));
    if (Math.abs(this.yaw) > 0.001) this.skull.turn(turned.setFromAxisAngle(this.axis, this.yaw));
    // A bottle for each ability: Q and W in front, E and R behind. Only he can read them.
    const { mine } = this.around;
    if (mine && !this.bottles.length) for (const [x, z, color, hot] of [[0.19, -0.1, 0x55ff7a, 59], [-0.19, -0.1, 0xc070ff, 93], [0.19, -0.3, 0xc070ff, 93], [-0.19, -0.3, 0x55ff7a, 59]] as const) this.bottles.push({
      glaze: this.keep(glaze(this.skin, (t) => t.bone === 'hips' && t.color === hot && Math.sign(t.mid.x) === Math.sign(x) && Math.abs(t.mid.z - z) < 0.08,
        `float full = clamp(lit * 2.0 - 1.0, 0.0, 1.0); tint = mix(vec3(0.05, 0.045, 0.06), mix(${color === 0x55ff7a ? 'vec3(0.2, 1.0, 0.4)' : 'vec3(0.7, 0.3, 1.0)'}, vec3(1.0), 0.35 * rim + 0.25 * noiseG(home * 40.0 + vec3(0.0, -age * 2.0, 0.0))), full); shown = 0.93;`, 0.004)),
      light: this.keep(lights(this.body, 'hips', [this.built.at('hips', x * 1.18, 0.79, z + Math.sign(z + 0.2) * 0.03)], color, 0.34)), lit: 0, was: false, at: this.built.at('hips', x * 1.15, 0.8, z), pops: 9,
    });
    this.bottles.forEach((b, i) => {
      const ready = this.around.ready[i];
      b.lit += clamp((ready ? 1 : 0) - b.lit, -dt * 5, dt * 4);
      b.pops += dt;
      if (ready && !b.was && mine) {
        b.pops = 0;
        this.awake();
        const p = this.body.getObjectByName('hips')!.localToWorld(b.at.clone());
        const u = this.unit;
        for (let n = 0; n < 16; n++) { const [a, r] = [round(), 0.1 * u]; this.air.send((k, out) => out.set(p.x + Math.cos(a) * r * k, p.y + (0.08 + 0.25 * k) * u, p.z + Math.sin(a) * r * k), 0.4 + 0.4 * Math.random(), 0.008 * u, i === 0 || i === 3 ? pick(BREWS) : pick(DARK)); }
      }
      b.was = ready;
      layer(b.glaze, mine && !down ? 0.5 + 0.5 * b.lit : 0, this.age);
      b.light.show(mine && !down ? b.lit * (0.55 + 0.08 * Math.sin(this.age * 4 + i)) + 0.8 * Math.max(0, 1 - b.pops / 0.4) : 0);
    });
  }
}
const BREWS = hues(0xe0ffe6, 0x8affa0, 0x3fe060);

// ---------------------------------------------------------------- Vorgath

class VorgathExtras extends Extras {
  private full = 0;
  private stone: Glaze | null = null;
  private shine: ReturnType<typeof lights> | null = null;
  private pet: ReturnType<typeof batModel> | null = null;
  /** 0 while none has come, 1 while it is here, 2 once it has left. */
  private pets = 0;
  private idled = 0;
  private flown = 0;
  private leaves: { at: THREE.Vector3; go: THREE.Vector3; age: number } | null = null;
  private eyes: ReturnType<typeof lights> | null = null;
  private gaze: Glaze | null = null;
  private smell = 0;
  private air = this.swarm(120);
  calm() { super.calm(); this.full = this.pets = 0; if (this.pet) this.pet.bat.visible = false; }

  /** The bat's way: in from above, once round him, and off. It is gone as soon as he does something else. */
  private visit(dt: number, off: boolean) {
    if (off) { this.pets = 2; if (this.pet) this.pet.bat.visible = false; return; }
    if (!this.pet) {
      this.pet = batModel();
      this.pet.bat.traverse((o) => { o.raycast = () => {}; o.userData.own = true; if (o instanceof THREE.Mesh) { this.keep(o.geometry); this.keep(o.material as THREE.Material); } });
      this.body.add(this.pet.bat);
    }
    this.awake();
    const u = this.unit;
    const { bat, wings } = this.pet;
    const [COMES, ROUND] = [0.9, 2.9];
    this.flown += dt;
    const here = this.body.getWorldPosition(new THREE.Vector3());
    const way = (t: number, out: THREE.Vector3) => {
      const far = 1 - smoothstep(t, 0, COMES);
      const [a, r] = [2.4 + (t / ROUND) * Math.PI * 2, 0.64 + 1.5 * far];
      return out.set(here.x + Math.cos(a) * r * u, here.y + (1.74 + 0.1 * Math.sin(t * 3) + 1.5 * far * far) * u, here.z + Math.sin(a) * r * u);
    };
    const at = new THREE.Vector3();
    const go = new THREE.Vector3();
    let tilt = 0.38;
    if (!this.leaves) {
      way(this.flown, at);
      way(this.flown + 0.02, go).sub(at).divideScalar(0.02);
      if (this.flown > COMES * 0.6 + ROUND) this.leaves = { at: at.clone(), go: go.clone().setY(0).normalize(), age: 0 };
    } else {
      const { leaves } = this;
      leaves.age += dt;
      go.copy(leaves.go).multiplyScalar(2 + 2.5 * leaves.age).setY(0.5 + 3 * leaves.age).multiplyScalar(u);
      at.copy(leaves.at.addScaledVector(go, dt));
      tilt *= 1 - smoothstep(leaves.age, 0, 0.4);
      if (leaves.age > 1.3) { this.pets = 2; bat.visible = false; return; }
    }
    const gone = this.leaves ? smoothstep(this.leaves.age, 0.8, 1.3) : 0;
    bat.visible = true;
    bat.position.copy(this.body.worldToLocal(at));
    const back = this.body.getWorldQuaternion(new THREE.Quaternion()).invert();
    bat.quaternion.setFromEuler(new THREE.Euler(-Math.atan2(go.y, Math.hypot(go.x, go.z)) * 0.7, Math.atan2(go.x, go.z), tilt, 'YXZ')).premultiply(back);
    bat.scale.setScalar(0.125 * smoothstep(this.flown, 0, 0.25) * (1 - gone));
    const beat = this.age * 24;
    wings.forEach(({ inner, outer }, i) => { const side = i ? -1 : 1; inner.rotation.z = side * (0.15 + 0.7 * Math.sin(beat)); outer.rotation.z = side * (-0.15 + 0.7 * Math.sin(beat - 0.9)); });
  }

  protected tick(dt: number, { down, idles, clip, time }: Doing) {
    // The stone fills with each sip and is empty again after some eight seconds
    const sips = (clip === 'Siphon' && time > 0.35 && time < 1) || (clip === 'Feast' && time > 0.58 && time < 1.5);
    this.full = clamp(this.full + (sips && !down ? dt / 0.75 : -dt / 8), 0, 1);
    if (!this.stone) {
      this.stone = this.keep(glaze(this.skin, (t) => t.bone === 'staff' && t.color === 97, `
        float level = mix(-0.115, -0.3, lit) + 0.006 * sin(home.x * 60.0 + age * 5.0);
        float wet = smoothstep(-0.003, 0.003, home.z - level);
        float top = exp(-pow((home.z - level) * 160.0, 2.0)) * step(0.02, lit) * step(lit, 0.985);
        vec3 glass = mix(vec3(0.05, 0.015, 0.03), vec3(0.45, 0.4, 0.5), rim * rim * 0.7);
        vec3 blood = mix(vec3(0.62, 0.0, 0.03), vec3(1.0, 0.16, 0.12), 0.5 * rim + 0.5 * noiseG(home * 26.0 + vec3(0.0, 0.0, age * 0.8)));
        tint = mix(glass, blood, wet) + vec3(1.0, 0.5, 0.4) * top;
        shown = 0.97;`, 0.003));
      this.shine = this.keep(lights(this.body, 'staff', [this.built.at('staff', -0.83, 1.5, -0.21)], 0xff2030, 0.42));
    }
    layer(this.stone, this.full, this.age);
    this.stone.mesh.visible = this.skin.visible;
    this.shine!.show(!down && this.skin.visible ? 0.75 * this.full ** 1.5 * (1 + 0.12 * Math.sin(this.age * 6)) : 0);
    // Company while he waits: a bat comes down, flies round him once and goes its way.
    // Whatever he does next, it is gone. One that has been and left comes back the next time he waits.
    if (this.pets === 1 && (down || idles < this.idled)) this.visit(dt, true);
    if (idles < this.idled) this.pets = 0;
    this.idled = idles;
    if (idles > 0.5 && !down && this.pets === 0) { this.pets = 1; this.flown = 0; this.leaves = null; }
    if (this.pets === 1) this.visit(dt, down || idles === 0);
    // He smells blood
    if (!this.eyes) {
      this.eyes = this.keep(lights(this.body, 'head', [1, -1].map((k) => this.built.at('head', 0.038 * k, 1.788, 0.1)), 0xff2018, 0.095));
      this.gaze = this.keep(glaze(this.skin, (t) => t.bone === 'head' && (t.color === 97 || (t.color === 29 && t.mid.y > 1.77)) && t.mid.y > 1.77 && t.mid.y < 1.8, 'tint = vec3(1.0, 0.25, 0.15); shown = lit;', 0.004));
    }
    const wants = !down && this.around.scent && this.skin.visible ? 1 : 0;
    this.smell += clamp(wants - this.smell, -dt * 2, dt * 3);
    this.eyes?.show(this.smell * (1 + 0.15 * Math.sin(this.age * 9)));
    if (this.gaze) layer(this.gaze, this.smell);
    if (this.smell > 0.3) {
      this.awake();
      const u = this.unit;
      for (let n = this.air.take('eyes', 26, dt); n > 0; n--) {
        const p = this.body.getObjectByName('head')!.localToWorld(this.built.at('head', pick([0.045, -0.045]), 1.79, 0.1));
        const [a, r, up] = [round(), 0.025 * u, (0.07 + 0.08 * Math.random()) * u];
        this.air.send((k, out) => out.set(p.x + Math.cos(a) * r * k, p.y + up * k, p.z + Math.sin(a) * r * k), 0.35 + 0.25 * Math.random(), 0.0055 * u, pick(RED));
      }
    }
  }
}

/** The details of a warden, or null for someone who has none here. */
export function extrasOf(who: string, body: THREE.Object3D, skin: THREE.SkinnedMesh, own: { captain: Captain | null; butcher: Butcher | null; gunner: Gunner | null; storm: Storm | null }): Extras | null {
  if (who === 'brannoc' && own.captain) return new BrannocExtras(body, skin, own.captain);
  if (who === 'vesper') return new VesperExtras(body, skin);
  if (who === 'kiru') return new KiruExtras(body, skin);
  if (who === 'isolde') return new IsoldeExtras(body, skin);
  if (who === 'hookmaw' && own.butcher) return new HookmawExtras(body, skin, own.butcher);
  if (who === 'fenra') return new FenraExtras(body, skin);
  if (who === 'bram' && own.gunner) return new BramExtras(body, skin, own.gunner);
  if (who === 'zephon' && own.storm) return new ZephonExtras(body, skin, own.storm);
  if (who === 'marrow') return new MarrowExtras(body, skin);
  if (who === 'vorgath') return new VorgathExtras(body, skin);
  return null;
}

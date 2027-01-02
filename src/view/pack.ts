// Fenra: flames on his claws, his howl, his lunge, the red that comes over him, and the two wolves that answer him.
// The wolves are built by pup.py in the size they have on the board, in pieces. Here they become one skin, and the game moves it by itself.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { slash } from './brawler';
import type { Act } from './captain';
import { hues, pick, Swarm } from './swarm';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
/** Seconds into Q at which the claws start their way round and at which they are through. They fit Rend in fenra.py. */
const [RAKES, RAKED] = [0.2, 0.44];
/** Seconds into Q between which the claws burn. */
const BURNS = [0.06, 0.66] as const;
/** When he lifts his head to howl in W and in R, as in fenra.py. */
export const HOWLS = { w: 0.34, r: 0.26 };

const FLAMES = hues(0xfff3b8, 0xffd04a, 0xff9a2a, 0xff6a14, 0xe83a0c);
const LEAVES = hues(0xe2ffb0, 0xa8e86a, 0x6cc84a, 0x3f9a44, 0x2c6e3a);
const GORE = hues(0xffb0a0, 0xff5a48, 0xf02a28, 0xc01020, 0x7a0a18);
/** A leaf: long, pointed and nearly flat. */
const leaf = () => new THREE.OctahedronGeometry(1, 0).scale(0.5, 1.35, 0.1);

const spot = new THREE.Vector3();
const size = new THREE.Vector3();
const turned = new THREE.Quaternion();
const ACROSS = new THREE.Vector3(1, 0, 0);
const near = (n: number) => (Math.random() - 0.5) * 2 * n;
const round = () => Math.random() * Math.PI * 2;
const light = (color: number) => new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false });

// ---------------------------------------------------------------- his skin

/** Places in the wardens' color chart, by the order of PAL in wkit.py: his fur, his eyes, and what stays as it is: teeth, claws and gold. */
const [FUR, EYES, KEPT] = [[30, 56, 57, 98], 78, [13, 17, 29, 33, 61]];
const among = (list: readonly number[]) => list.map((c) => `slot == ${c}.0`).join(' || ');

/** The wardens' paint for him alone. As `rage` goes to 1, his fur turns red and glows at its edges, his clothes darken and his eyes burn. */
function feral(base: THREE.Material) {
  const paint = base.clone();
  const rage = { value: 0 };
  paint.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    shader.uniforms.rage = rage;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float rage;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float slot = floor(vMapUv.x * 32.0) + 32.0 * floor(vMapUv.y * 4.0);
        float tone = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        bool pelt = ${among(FUR)};
        // The pale fur goes darkest, or he would look like a fox.
        if (pelt) diffuseColor.rgb = mix(diffuseColor.rgb, (slot == 30.0 || slot == 98.0 ? 0.3 : 0.75) * tone * vec3(1.9, 0.08, 0.1), rage);
        else if (!(${among([...KEPT, EYES])})) diffuseColor.rgb = mix(diffuseColor.rgb, tone * vec3(1.25, 0.2, 0.2), rage * 0.8);`)
      .replace('#include <lights_physical_fragment>', `
        float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.5);
        totalEmissiveRadiance += rage * (pelt ? 0.09 + 0.75 * rim : 0.3 * rim) * vec3(1.0, 0.07, 0.03);
        if (slot == ${EYES}.0) totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(2.4, 0.3, 0.05), rage);
        #include <lights_physical_fragment>`);
  };
  paint.customProgramCacheKey = () => `${base.customProgramCacheKey()} feral`;
  return { paint, rage };
}

const tips = new WeakMap<THREE.BufferGeometry, THREE.Vector3[]>();
/** The points of the four claws on his right hand, as the hand's bone sees them. */
function clawsOf(skin: THREE.SkinnedMesh, hand: number): THREE.Vector3[] {
  const known = tips.get(skin.geometry);
  if (known) return known;
  const { position, uv, skinIndex, skinWeight } = skin.geometry.attributes;
  const place = skin.skeleton.boneInverses[hand].clone().multiply(skin.bindMatrix);
  const black: THREE.Vector3[] = [];
  for (let i = 0; i < position.count; i++) {
    if (skinIndex.getX(i) !== hand || skinWeight.getX(i) < 0.9 || Math.floor(uv.getX(i) * 32) + 32 * Math.floor(uv.getY(i) * 4) !== 29) continue;
    black.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(place));
  }
  // The points are the farthest from the wrist, one for each finger.
  const found: THREE.Vector3[] = [];
  for (const p of black.sort((a, b) => b.length() - a.length())) if (found.length < 4 && found.every((q) => q.distanceTo(p) > 0.024)) found.push(p);
  tips.set(skin.geometry, found);
  return found;
}

export class Wolfman {
  /** He has given in to the beast. */
  wild = false;
  /** He has just come down on someone, sooner than the move expects. */
  lands = false;
  readonly paint: THREE.Material;
  private rage: { value: number };
  private fire = new Swarm(420);
  private motes = new Swarm(260);
  private hand: number;
  private since: { slot: string; age: number } | null = null;
  private last: THREE.Vector3[] = [];

  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh, base: THREE.Material) {
    const { paint, rage } = feral(base);
    skin.material = this.paint = paint;
    this.rage = rage;
    this.hand = skin.skeleton.bones.findIndex((b) => b.name === 'handr');
    body.add(this.fire.mesh, this.motes.mesh);
  }

  /** How much bigger than usual he stands. */
  get size() { return 1 + 0.1 * smoothstep(this.rage.value, 0, 1); }

  cast(slot: string) { this.since = { slot, age: 0 }; this.last = []; this.lands = false; }
  calm() { this.wild = this.lands = false; this.rage.value = 0; this.since = null; this.fire.clear(); this.motes.clear(); }

  /** Where his voice comes from, on the board. */
  mouth(out = new THREE.Vector3()) { return this.body.getObjectByName('jaw')!.getWorldPosition(out); }

  /** Call each frame after the moves. */
  move(dt: number, down = false) {
    // The red comes with the howl, and leaves more slowly.
    const early = this.since?.slot === 'r' && this.since.age < HOWLS.r;
    this.rage.value = clamp(this.rage.value + (this.wild && !down && !early ? dt / 0.6 : early ? 0 : -dt / 0.9), 0, 1);
    this.body.updateWorldMatrix(true, true);
    const unit = this.body.getWorldScale(size).x;
    if (this.since) {
      this.since.age += dt;
      if (this.since.slot === 'q' && !down) this.scorch(dt, unit);
      if (this.since.age > 2) this.since = null;
    }
    if (this.rage.value > 0.3 && !down) for (let n = this.motes.take('red', 55 * this.rage.value, dt); n > 0; n--) {
      const bone = pick(this.skin.skeleton.bones);
      const p = bone.getWorldPosition(new THREE.Vector3());
      const [a, r, up] = [round(), (0.08 + 0.12 * Math.random()) * unit, (0.2 + 0.3 * Math.random()) * unit];
      this.motes.send((k, out) => out.set(p.x + Math.cos(a + k) * r, p.y + up * k, p.z + Math.sin(a + k) * r), 0.45 + 0.4 * Math.random(), (0.012 + 0.014 * Math.random()) * unit, pick(GORE));
    }
    this.fire.move(dt);
    this.motes.move(dt);
  }

  /** The claws burn, and leave a trail of flames wherever they go. */
  private scorch(dt: number, unit: number) {
    const { age } = this.since!;
    if (age < BURNS[0] || age > BURNS[1]) { this.last = []; return; }
    const bone = this.skin.skeleton.bones[this.hand];
    const at = clawsOf(this.skin, this.hand).map((c) => bone.localToWorld(c.clone()));
    const much = smoothstep(age, BURNS[0], 0.16) * (1 - smoothstep(age, 0.5, BURNS[1]));
    at.forEach((to, i) => {
      const from = this.last[i] ?? to;
      for (let n = this.fire.take(`claw${i}`, 230 * much, dt); n > 0; n--) {
        const p = new THREE.Vector3().lerpVectors(from, to, Math.random()).add(spot.set(near(0.012), near(0.012), near(0.012)).multiplyScalar(unit));
        const go = new THREE.Vector3(near(0.05), 0.08 + 0.14 * Math.random(), near(0.05)).multiplyScalar(unit);
        this.fire.send((k, out) => out.copy(p).addScaledVector(go, k), 0.18 + 0.24 * Math.random(), (0.01 + 0.016 * Math.random()) * unit, pick(FLAMES));
      }
    });
    this.last = at;
  }

  dispose() { this.fire.dispose(); this.motes.dispose(); this.paint.dispose(); }
}

// ---------------------------------------------------------------- what he does

/** Q: four burning cuts side by side, from his right all the way round to his left. The root is at the height of his claws and looks along +z. It begins with the press. */
export function rake(range: number, arc: number, unit = 1): Act {
  const root = new THREE.Group();
  const lean = new THREE.Group();
  const long = arc * 0.8;
  const cuts = [0, 1, 2, 3].flatMap((i) => {
    const r = range * (1 - 0.135 * i);
    return [slash(r, range * 0.11, long * (1 - 0.06 * i), 0xff5a14), slash(r * 0.996, range * 0.034, long * (0.82 - 0.06 * i), 0xffe27a)].map((m, k) => {
      m.position.y = (0.32 - 0.21 * i + 0.01 * k) * unit;
      m.userData.lag = 0.07 * Math.abs(i - 1);
      return m;
    });
  });
  const sparks = new Swarm(420);
  sparks.carried = true;
  lean.add(...cuts, sparks.mesh);
  lean.rotation.z = -0.16;
  root.add(lean);
  root.visible = false;
  const ends = RAKED + 0.22;
  return { root, life: ends + 0.35, move: (age, dt) => {
    root.visible = age > RAKES;
    const t = clamp((age - RAKES) / (RAKED - RAKES), 0, 1);
    const at = lerp(Math.PI / 2 + arc / 2, Math.PI / 2 - arc / 2, 1 - (1 - t) ** 1.7);
    const seen = 1 - smoothstep(age, RAKED - 0.03, ends);
    for (const c of cuts) {
      c.rotation.y = -(at + c.userData.lag);
      c.scale.setScalar(0.86 + 0.14 * t);
      c.material.opacity = seen;
      c.visible = seen > 0;
    }
    if (t > 0 && t < 1) for (let n = sparks.take('burn', 950, dt); n > 0; n--) {
      const a = at + Math.random() * 0.5;
      const r = range * (0.55 + 0.47 * Math.random());
      const p = new THREE.Vector3(Math.cos(a) * r, near(0.35) * unit, Math.sin(a) * r);
      const go = new THREE.Vector3(Math.sin(a) * 1.6 + Math.cos(a), 0.8 + 1.5 * Math.random(), Math.sin(a) - Math.cos(a) * 1.6).multiplyScalar(unit);
      sparks.send((k, out) => out.copy(p).addScaledVector(go, k), 0.25 + 0.4 * Math.random(), (0.05 + 0.11 * Math.random()) * unit, pick(FLAMES));
    }
    sparks.move(dt);
  } };
}

/** The sound of a howl: rings that swell on their way out of his mouth. `mouth` says where that is, or null to stop. In red it comes with a storm of its own. */
export function howl(mouth: () => THREE.Vector3 | null, facing: number, red: boolean, unit = 1): Act {
  const root = new THREE.Group();
  const [starts, seconds, count] = red ? [HOWLS.r, 0.55, 6] : [HOWLS.w, 0.7, 6];
  const up = new THREE.Vector3(Math.sin(facing) * 0.45, 0.9, Math.cos(facing) * 0.45).normalize();
  const rings = Array.from({ length: count }, (_, i) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 5, 40), light(red ? (i % 2 ? 0xff8a6a : 0xff2a24) : i % 2 ? 0xe8ffd0 : 0x8ee86a));
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), up);
    m.visible = false;
    root.add(m);
    return { m, begins: starts + (seconds * i) / count, from: null as THREE.Vector3 | null };
  });
  const wind = new Swarm(420, false, red ? undefined : leaf());
  wind.carried = true;
  root.add(wind.mesh);
  return { root, life: starts + seconds + 0.75, move: (age, dt) => {
    const p = mouth();
    for (const r of rings) {
      const t = (age - r.begins) / 0.62;
      r.m.visible = t > 0 && t < 1 && (r.from !== null || p !== null);
      if (!r.m.visible) continue;
      r.from ??= p!.clone();
      r.m.position.copy(r.from).addScaledVector(up, unit * (0.5 + 6.5 * t));
      r.m.scale.setScalar(unit * (0.35 + 2.7 * t ** 0.8));
      r.m.material.opacity = 0.85 * (1 - t) ** 1.3;
    }
    // Leaves, or red embers, are drawn up round him while he howls.
    if (p && age < starts + seconds) for (let n = wind.take('up', red ? 330 : 190, dt); n > 0; n--) {
      const [a, r, high, turn, x, z] = [round(), unit * (2 + 1.6 * Math.random()), unit * (4 + 5 * Math.random()), 2.2 + Math.random(), p.x, p.z];
      wind.send((k, out) => out.set(x + Math.cos(a + turn * k) * r * (1 - 0.45 * k), 0.3 * unit + high * k * k, z + Math.sin(a + turn * k) * r * (1 - 0.45 * k)), 0.6 + 0.5 * Math.random(), unit * (0.1 + 0.13 * Math.random()), pick(red ? GORE : LEAVES));
    }
    wind.move(dt);
  } };
}

/** Leaves that burst apart where a wolf goes back to the woods. */
export function scatter(at: THREE.Vector3, unit = 1): Act {
  const root = new THREE.Group();
  const leaves = new Swarm(130, false, leaf());
  leaves.carried = true;
  root.add(leaves.mesh);
  for (let i = 0; i < 130; i++) {
    const [a, y, r, up, turn] = [round(), unit * (0.5 + 1.8 * Math.random()), unit * (0.8 + 2.4 * Math.random()), unit * (0.6 + 2.6 * Math.random()), near(2)];
    leaves.send((k, out) => { const o = 1 - (1 - k) ** 2.5; out.set(at.x + Math.cos(a + turn * o) * (0.5 * unit + r * o), y + up * o - 1.6 * unit * k * k, at.z + Math.sin(a + turn * o) * (0.5 * unit + r * o)); }, 0.6 + 0.6 * Math.random(), unit * (0.1 + 0.12 * Math.random()), pick(LEAVES));
  }
  return { root, life: 1.2, move: (_, dt) => leaves.move(dt) };
}

/** Seconds a fallen one needs to go down, and to get up again. */
const [DROPS, RISES] = [0.16, 0.28];
/** How far someone who is knocked down has tipped over, from 0 to 1. `left` is how long they still can't move. */
export const toppled = (age: number, left: number) => {
  const falls = Math.min(1, age / DROPS);
  return falls * falls * Math.min(1, Math.max(0, left / RISES)) + (age > DROPS && age < DROPS + 0.14 ? -0.06 * Math.sin(((age - DROPS) / 0.14) * Math.PI) : 0);
};

// ---------------------------------------------------------------- the wolves

/** Seconds a wolf takes to come out of the leaves. */
export const FORMS = 0.85;
let whole: { root: THREE.Group; paint: THREE.Material } | null = null;

/** Call once, before anything is drawn. `paint` is what the wardens wear. */
export async function loadPups(glb: ArrayBuffer, paint: THREE.Material) {
  const { scene } = await new GLTFLoader().parseAsync(glb, '');
  scene.updateMatrixWorld(true);
  const [bones, at, out, map, on, much, map1]: [THREE.Bone[], number[], number[], number[], number[], number[], number[]] = [[], [], [], [], [], [], []];
  const root = new THREE.Group();
  const grow = (from: THREE.Object3D, to: THREE.Object3D) => {
    for (const o of from.children) {
      if (!(o instanceof THREE.Mesh)) continue;
      if (o.name === 'band') {
        const band = new THREE.Mesh(o.geometry, paint);
        band.name = 'band';
        band.position.copy(o.position);
        band.castShadow = true;
        band.raycast = () => {};
        to.add(band);
        continue;
      }
      const bone = new THREE.Bone();
      bone.name = o.name;
      bone.position.copy(o.position);
      to.add(bone);
      const { position, normal, uv } = o.geometry.attributes as Record<string, THREE.BufferAttribute>;
      const index = o.geometry.index;
      for (let k = 0; k < (index?.count ?? position.count); k++) {
        const v = index ? index.getX(k) : k;
        spot.fromBufferAttribute(position, v).applyMatrix4(o.matrixWorld);
        at.push(spot.x, spot.y, spot.z);
        out.push(normal.getX(v), normal.getY(v), normal.getZ(v));
        map.push(uv.getX(v), uv.getY(v));
        const { uv1 } = o.geometry.attributes;
        if (uv1) map1.push(uv1.getX(v), uv1.getY(v));
        on.push(bones.length, 0, 0, 0);
        much.push(1, 0, 0, 0);
      }
      bones.push(bone);
      grow(o, bone);
    }
  };
  grow(scene, root);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(out, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(map, 2));
  if (map1.length) geo.setAttribute('uv1', new THREE.Float32BufferAttribute(map1, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(on, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(much, 4));
  const skin = new THREE.SkinnedMesh(geo, paint);
  skin.name = 'pup';
  skin.castShadow = skin.receiveShadow = true;
  skin.raycast = () => {};
  root.add(skin);
  root.updateMatrixWorld(true);
  skin.bind(new THREE.Skeleton(bones));
  skin.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.4, 0), 3.6);
  whole = { root, paint };
}

/** The wardens' paint, with everything above `front` missing and a bright green edge. In places on the board. */
function sprouting(base: THREE.Material) {
  const paint = base.clone();
  const front = { value: 0 };
  paint.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    shader.uniforms.front = front;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vStands;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvStands = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float front;\nvarying vec3 vStands;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float below = front - vStands.y + 0.22 * sin(vStands.x * 5.0 + vStands.y * 3.0) * sin(vStands.z * 6.0);
        if (below < 0.0) discard;`)
      .replace('#include <lights_physical_fragment>', 'totalEmissiveRadiance += vec3(0.35, 1.3, 0.2) * (1.0 - smoothstep(0.0, 0.55, below));\n#include <lights_physical_fragment>');
  };
  paint.customProgramCacheKey = () => `${base.customProgramCacheKey()} sprouting`;
  return { paint, front };
}

const LEGS = ['arm', 'fore', 'paw', 'thigh', 'shin', 'hock', 'toes'] as const;
/** When each paw is farthest ahead, as a share of a bound: both hind paws nearly together, then the front ones. */
const LEADS = { thighr: 0, thighl: 0.09, armr: 0.46, arml: 0.56 } as const;
/** The lowest joint of each leg and how high it is while the paw stands, as in pup.py. */
const SOLES = [['pawl', 0.3], ['pawr', 0.3], ['toesl', 0.16], ['toesr', 0.16]] as const;
/** How far one bound carries a wolf. */
const BOUND = 5.4;

/** One wolf. Put `root` where it stands: it faces +z. */
export class Pup {
  readonly root: THREE.Object3D;
  private skin: THREE.SkinnedMesh;
  private bones: Record<string, THREE.Object3D> = {};
  private rest: THREE.Vector3;
  private age = 0;
  private beat = Math.random();
  /** 0 standing, 1 at full gallop. */
  private runs = 0;
  private bit = 9;
  private sprout: ReturnType<typeof sprouting> | null;
  private leaves: Swarm | null;

  constructor(cloth: THREE.Material) {
    this.root = clone(whole!.root);
    this.skin = this.root.getObjectByName('pup') as THREE.SkinnedMesh;
    (this.root.getObjectByName('band') as THREE.Mesh).material = cloth;
    for (const b of this.skin.skeleton.bones) this.bones[b.name] = b;
    this.rest = this.bones.chest.position.clone();
    this.sprout = sprouting(whole!.paint);
    this.skin.material = this.sprout.paint;
    this.skin.castShadow = false;
    this.leaves = new Swarm(420, false, leaf());
    this.leaves.carried = true;
    this.root.add(this.leaves.mesh);
    this.gather();
    this.move(0, 0);
  }

  /** Every leaf flies in on a curve of its own and settles somewhere on the wolf. */
  private gather() {
    const { position } = this.skin.geometry.attributes;
    for (let i = 0; i < 420; i++) {
      const to = new THREE.Vector3().fromBufferAttribute(position, Math.floor(Math.random() * position.count));
      const [a, r, turn, y] = [round(), 1.6 + 2.6 * Math.random(), 2.5 + 2 * Math.random(), 0.1 + 0.8 * Math.random()];
      // The low parts come first, just before the wolf itself is there.
      const life = FORMS * (0.35 + 0.55 * clamp(to.y / 2.4, 0, 1)) + 0.12 * Math.random();
      this.leaves!.send((k, out) => {
        const o = smoothstep(k, 0, 0.85);
        out.set(lerp(Math.cos(a + turn * k) * r * (1 - 0.5 * k), to.x, o), lerp(y + 1.6 * k, to.y, o), lerp(Math.sin(a + turn * k) * r * (1 - 0.5 * k), to.z, o));
      }, life, 0.09 + 0.12 * Math.random(), pick(LEAVES));
    }
  }

  bite() { this.bit = 0; }

  private turn(name: string, x: number, y = 0) {
    this.bones[name].quaternion.setFromAxisAngle(ACROSS, x);
    if (y) this.bones[name].quaternion.multiply(turned.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, y));
  }

  /** `speed` is how fast it goes over the ground, in its own size. */
  move(dt: number, speed: number) {
    this.age += dt;
    this.bit += dt;
    if (this.sprout) {
      const t = this.age / FORMS;
      this.root.updateWorldMatrix(true, false);
      const e = this.root.matrixWorld.elements;
      this.sprout.front.value = e[13] + 3.6 * smoothstep(t, 0.22, 1) * e[5];
      (this.bones.neck.getObjectByName('band')!).visible = t > 0.6;
      this.leaves!.move(dt);
      if (t >= 1) {
        this.skin.material = this.skin.userData.paint = whole!.paint;
        this.skin.castShadow = true;
        this.sprout.paint.dispose();
        this.sprout = null;
      }
    } else if (this.leaves && this.age > FORMS + 0.4) { this.leaves.mesh.removeFromParent(); this.leaves.dispose(); this.leaves = null; }
    this.runs += clamp((speed > 0.3 ? 1 : 0) - this.runs, -dt * 6, dt * 8);
    this.beat = (this.beat + (dt * Math.max(speed, 5)) / BOUND) % 1;
    const g = this.runs;
    const idle = 1 - g;
    const wave = (shift: number) => Math.cos((this.beat - shift) * Math.PI * 2);
    const breath = Math.sin(this.age * 2.6);
    // A bite: it crouches back, throws itself forward with open jaws, and shakes its head.
    const s = this.bit;
    const lunge = smoothstep(s, 0, 0.1) * (1 - smoothstep(s, 0.18, 0.5));
    const jaws = s < 0.5 ? smoothstep(s, 0, 0.07) * (1 - smoothstep(s, 0.12, 0.17)) : 0;
    const shake = s > 0.16 && s < 0.46 ? Math.sin((s - 0.16) * 42) * (1 - (s - 0.16) / 0.3) : 0;
    // The back bends and stretches with each bound.
    const flex = g * wave(0.93);
    this.turn('chest', -0.13 * g * wave(0.32) - 0.02 * breath * idle - 0.16 * lunge, 0);
    this.turn('rump', -0.3 * flex + 0.02 * breath * idle + 0.1 * lunge);
    this.bones.chest.position.set(this.rest.x, this.rest.y + g * (0.16 * wave(0.12) - 0.06) + 0.015 * breath * idle - 0.12 * lunge, this.rest.z + 0.75 * lunge);
    this.turn('neck', 0.36 * g + 0.1 * g * wave(0.4) + 0.05 * breath * idle + 0.5 * lunge, 0.12 * Math.sin(this.age * 0.9) * idle);
    this.turn('head', -0.22 * g - 0.42 * lunge, 0.25 * Math.sin(this.age * 0.7 + 1) * idle + 0.4 * shake);
    this.turn('jaw', 0.1 + 0.12 * g + 0.06 * breath * idle + 0.75 * jaws);
    // The tail streams out level behind, whatever the back is doing.
    this.turn('tail1', 0.62 * g + 0.2 * flex + 0.12 * g * wave(0.2), (0.22 + 0.2 * idle) * Math.sin(this.age * (2 + 5 * g)));
    this.turn('tail2', 0.02 * g + 0.16 * g * wave(0.4), (0.26 + 0.2 * idle) * Math.sin(this.age * (2 + 5 * g) - 0.9));
    for (const side of ['l', 'r'] as const) {
      const front = LEADS[`arm${side}`];
      const hind = LEADS[`thigh${side}`];
      // A leg that is on its way forward is off the ground and folded.
      const lift = (shift: number) => Math.max(0, Math.sin((shift - this.beat) * Math.PI * 2)) ** 0.8;
      const [f, h] = [lift(front), lift(hind)];
      const pose: Record<(typeof LEGS)[number], number> = {
        arm: g * (-0.78 * wave(front) + 0.08) - 0.25 * lunge, fore: g * 1.35 * f - 0.05 * lunge, paw: g * (1.1 * f - 0.15 * wave(front)) + 0.2 * lunge,
        thigh: g * (-0.72 * wave(hind) - 0.05) + 0.45 * lunge, shin: g * (1.05 * h - 0.1) - 0.3 * lunge, hock: g * (-0.7 * h + 0.35 * Math.max(0, -wave(hind))), toes: g * (0.9 * h + 0.3 * wave(hind)),
      };
      for (const n of LEGS) this.turn(n + side, pose[n]);
    }
    // No paw goes into the ground: if one would, the whole wolf comes up.
    this.root.updateWorldMatrix(true, true);
    let deep = 0;
    for (const [name, high] of SOLES) deep = Math.max(deep, high - this.root.worldToLocal(this.bones[name].getWorldPosition(spot)).y);
    this.bones.chest.position.y += deep;
  }

  dispose() {
    this.leaves?.dispose();
    this.sprout?.paint.dispose();
    this.skin.skeleton.dispose();
  }
}

/** What is left of Fenra: a wolf of nothing but green leaves that gets up where he lies and runs off ahead. Its root belongs on his body. */
export class Spirit {
  readonly root = new THREE.Group();
  private pup = new Pup(whole!.paint);
  private skin: THREE.SkinnedMesh;
  private under = new THREE.MeshStandardMaterial({ color: 0x2f7d2a, emissive: 0x1f5a18, emissiveIntensity: 0.6, flatShading: true, roughness: 0.8 });
  private coat: THREE.InstancedMesh;
  private trail = new Swarm(300, false, leaf());
  private grows: Array<{ at: number; turn: THREE.Quaternion; wide: number; when: number }> = [];
  private age = 0;
  private way = 0;
  private at = new THREE.Vector3();
  /** It has reached the jungle. */
  arrived = false;

  /** `to` is where it runs, as the body that it hangs on sees it. */
  constructor(private to: THREE.Vector3) {
    const { root } = this.pup;
    this.skin = root.getObjectByName('pup') as THREE.SkinnedMesh;
    const { position, normal } = this.skin.geometry.attributes;
    const most = 1700;
    // Under the leaves is the same wolf in dark green, so that there are no holes in it.
    this.skin.material = this.under;
    this.coat = new THREE.InstancedMesh(leaf(), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, flatShading: true, roughness: 0.7, emissive: 0x2f7a1c, emissiveIntensity: 0.55 }), most);
    this.coat.frustumCulled = false;
    this.coat.castShadow = true;
    this.coat.raycast = () => {};
    this.coat.userData.own = true;
    for (let i = 0; i < most; i++) {
      const at = Math.floor(Math.random() * position.count);
      // Flat on the coat, with the point towards the tail.
      const out = new THREE.Vector3().fromBufferAttribute(normal, at);
      const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), out).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5 + near(0.4), near(0.4), near(0.7))));
      this.grows.push({ at, turn, wide: 0.1 + 0.1 * Math.random(), when: 0.1 + 0.34 * Math.random() });
      this.coat.setColorAt(i, pick(GREENS));
    }
    this.root.add(root, this.coat, this.trail.mesh);
  }

  /** `unit` is how big the body it hangs on is, and `fades` from 0 to 1 how much of it the wind has taken. */
  move(dt: number, unit: number, fades: number) {
    this.age += dt;
    const speed = 15 * smoothstep(this.age, 0.42, 0.8);
    // It turns towards the jungle while it speeds up, and straightens out on the way.
    const turn = Math.atan2(this.to.x - this.at.x, this.to.z - this.at.z) - this.way;
    if (!this.arrived) this.way += clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -dt * 7, dt * 7) * smoothstep(this.age, 0.3, 0.5);
    this.at.add(new THREE.Vector3(Math.sin(this.way), 0, Math.cos(this.way)).multiplyScalar(speed * dt / unit));
    this.arrived ||= this.at.distanceTo(this.to) < 2.5 / unit;
    const big = 1.45;
    const { root } = this.pup;
    root.scale.setScalar(big / unit);
    root.position.copy(this.at);
    root.rotation.y = this.way;
    this.pup.move(dt, speed / big);
    this.skin.material = this.under;
    this.skin.visible = this.age > 0.36 && fades <= 0.02;
    root.getObjectByName('band')!.visible = false;
    root.updateWorldMatrix(true, true);
    this.root.updateWorldMatrix(true, false);
    const to = new THREE.Matrix4().copy(this.root.matrixWorld).invert().multiply(this.skin.matrixWorld);
    const [m, p, s] = [new THREE.Matrix4(), new THREE.Vector3(), new THREE.Vector3()];
    this.grows.forEach(({ at, turn, wide, when }, i) => {
      this.skin.getVertexPosition(at, p);
      const k = smoothstep(this.age, when, when + 0.16) * (1 - smoothstep(fades, i / this.grows.length * 0.7, i / this.grows.length * 0.7 + 0.3));
      if (k > 0 && k < 1 && fades > 0 && Math.random() < 0.12) this.shed(p.clone().applyMatrix4(this.skin.matrixWorld), unit);
      this.coat.setMatrixAt(i, m.compose(p, turn, s.setScalar(Math.max(0.0001, wide * k))).premultiply(to));
    });
    this.coat.instanceMatrix.needsUpdate = true;
    if (speed > 1 && fades < 1) for (let n = this.trail.take('trail', 110, dt); n > 0; n--) this.shed(this.skin.getVertexPosition(pick(this.grows).at, new THREE.Vector3()).applyMatrix4(this.skin.matrixWorld), unit);
    this.trail.move(dt);
  }

  private shed(at: THREE.Vector3, unit: number) {
    const [a, r, fall] = [round(), 0.25 * unit * Math.random(), Math.min(at.y - 0.25, 0.4 * unit)];
    this.trail.send((k, out) => out.set(at.x + Math.cos(a + 3 * k) * r * k, at.y - fall * k * k + 0.15 * unit * k * (1 - k), at.z + Math.sin(a + 3 * k) * r * k), 0.6 + 0.5 * Math.random(), 0.04 * unit * (0.8 + 0.5 * Math.random()), pick(GREENS));
  }

  dispose() {
    this.root.removeFromParent();
    this.pup.dispose();
    this.under.dispose();
    this.coat.geometry.dispose();
    (this.coat.material as THREE.Material).dispose();
    this.coat.dispose();
    this.trail.dispose();
  }
}
const GREENS = hues(0x4fae3a, 0x74cf4e, 0x9be86a, 0x358a34, 0xb9f08a);

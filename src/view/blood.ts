// Vorgath: he melts into a pool of blood and rises from it again, draws the blood of others into the stone of his cane, leaps at their throats, and calls a bat down from the sky.
import * as THREE from 'three';
import type { Act } from './captain';
import { hues, pick, Swarm } from './swarm';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
/** Seconds into W at which he is gone, begins to rise, stands again, and is clean of blood. They fit Melt in vorgath.py and `takes` in wardens.ts. */
const MELTS = { gone: 0.36, rises: 0.55, stands: 1.7, clean: 2 };
/** Seconds into R in the air, as in Feast in vorgath.py and `pounce` in wardens.ts. */
const FLIES = [0.2, 0.5] as const;
/** Seconds into R at which he bites. The same as `bites` in wardens.ts. */
const BITES = [0.58, 0.85, 1.12, 1.4];

/** How high he reaches in his own size, with his cane up. */
const TALL = 2.15;

const FRESH = hues(0xff5a5a, 0xe8202c, 0xc8101e, 0xa80a18);
const OLD = hues(0x5a0410, 0x7a0814, 0x40020a);
/** Place of the stone's color in the wardens' chart. */
const RUBY = 97;

const spot = new THREE.Vector3();
const size = new THREE.Vector3();
const near = (n: number) => (Math.random() - 0.5) * 2 * n;
const round = () => Math.random() * Math.PI * 2;
type Place = () => THREE.Vector3 | null;

/** Long drops that point the way they go. */
const drops = (most: number) => new Swarm(most, true, new THREE.OctahedronGeometry(1, 0).scale(0.75, 1.7, 0.75));

/** The wardens' paint for him alone: everything below `line` is covered in wet blood. */
function bloodied(base: THREE.Material) {
  const paint = base.clone();
  const line = { value: -1 };
  paint.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    shader.uniforms.line = line;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlace;')
      .replace('#include <skinning_vertex>', '#include <skinning_vertex>\nvPlace = transformed;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float line;\nvarying vec3 vPlace;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        bool wet = vPlace.y < line + 0.05 * sin(vPlace.x * 31.0) + 0.04 * sin(vPlace.z * 43.0 + vPlace.x * 17.0);
        if (wet) diffuseColor.rgb = vec3(0.30, 0.004, 0.012);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (wet) roughnessFactor = 0.16;')
      .replace('#include <lights_physical_fragment>', `
        if (wet) totalEmissiveRadiance = vec3(0.10, 0.0, 0.004) + vec3(0.75, 0.02, 0.03) * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
        #include <lights_physical_fragment>`);
  };
  paint.customProgramCacheKey = () => `${base.customProgramCacheKey()} bloodied`;
  return { paint, line };
}

const [RINGS, SPOKES] = [7, 44];
/** A puddle that never lies quite still. It is one unit wide to each side. */
class Pool {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private age = Math.random() * 9;

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RINGS * SPOKES + 1) * 3), 3));
    const sides: number[] = [];
    for (let i = 0; i < SPOKES; i++) {
      const j = (i + 1) % SPOKES;
      sides.push(0, 1 + j, 1 + i);
      for (let r = 0; r < RINGS - 1; r++) {
        const [a, b] = [1 + r * SPOKES, 1 + (r + 1) * SPOKES];
        sides.push(a + i, a + j, b + i, b + i, a + j, b + j);
      }
    }
    geo.setIndex(sides);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x8a0a18, emissive: 0x3a0208, roughness: 0.2, flatShading: true, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.raycast = () => {};
    this.mesh.userData.own = true;
  }

  /** `wide` and heights are in the size of whatever carries it. `stir` is how hard it bubbles. */
  move(dt: number, wide: number, stir: number, unit: number) {
    this.mesh.visible = wide > 0.02;
    if (!this.mesh.visible) return;
    this.age += dt;
    const { position } = this.mesh.geometry.attributes;
    const t = this.age;
    position.setXYZ(0, 0, 0.1 * unit, 0);
    for (let r = 0; r < RINGS; r++) for (let i = 0; i < SPOKES; i++) {
      const [a, k] = [(i / SPOKES) * Math.PI * 2, (r + 1) / RINGS];
      const edge = 1 + k * (0.07 * Math.sin(a * 3 + t * 1.7) + 0.06 * Math.sin(a * 5 - t * 2.3) + 0.04 * Math.sin(a * 9 + t * 3.1)) - 0.12 * k;
      const wave = Math.sin(k * 11 - t * 9 + 1.3 * Math.sin(a * 2)) * 0.6 + Math.sin(a * 4 + t * 5 + k * 5) * 0.4;
      const high = r === RINGS - 1 ? 0 : (0.1 * (1 - k * k) + 0.075 * stir * wave * (1 - k)) * unit;
      position.setXYZ(1 + r * SPOKES + i, Math.cos(a) * k * edge * wide, Math.max(0, high), Math.sin(a) * k * edge * wide);
    }
    position.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

/** The middle of the stone, as the cane's bone sees it. */
const stones = new WeakMap<THREE.BufferGeometry, THREE.Vector3>();
function stoneOf(skin: THREE.SkinnedMesh): THREE.Vector3 {
  const known = stones.get(skin.geometry);
  if (known) return known;
  const { position, uv, skinIndex, skinWeight } = skin.geometry.attributes;
  const staff = skin.skeleton.bones.findIndex((b) => b.name === 'staff');
  const box = new THREE.Box3();
  for (let i = 0; i < position.count; i++) {
    if (skinIndex.getX(i) === staff && skinWeight.getX(i) > 0.9 && Math.floor(uv.getX(i) * 32) + 32 * Math.floor(uv.getY(i) * 4) === RUBY) box.expandByPoint(spot.fromBufferAttribute(position, i));
  }
  const mid = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3()).applyMatrix4(skin.bindMatrix).applyMatrix4(skin.skeleton.boneInverses[staff]);
  stones.set(skin.geometry, mid);
  return mid;
}

// ---------------------------------------------------------------- on him

export class Vampire {
  readonly paint: THREE.Material;
  private line: { value: number };
  private air = drops(520);
  private pool = new Pool();
  private stone: THREE.Vector3;
  private tip = new THREE.Vector3();
  private rest: number;
  /** How far up in his leap he is, in his own size. */
  lift = 0;

  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh, base: THREE.Material) {
    ({ paint: this.paint, line: this.line } = bloodied(base));
    skin.material = this.paint;
    this.stone = stoneOf(skin);
    this.rest = body.scale.x;
    body.add(this.air.mesh);
  }

  /** How much bigger than his own size he is on the board, however flat he is. */
  private get unit() { return (this.body.parent ? this.body.parent.getWorldScale(size).x : 1) * this.rest / 3.8; }
  /** The stone on his cane. */
  jewel(out = new THREE.Vector3()) {
    const staff = this.body.getObjectByName('staff')!;
    staff.updateWorldMatrix(true, false);
    return out.copy(this.stone).applyMatrix4(staff.matrixWorld);
  }
  /** Just in front of his fangs. */
  mouth(out = new THREE.Vector3()) {
    const head = this.body.getObjectByName('head')!;
    head.updateWorldMatrix(true, false);
    head.getWorldPosition(out);
    this.body.getWorldDirection(spot).setY(0).normalize();
    return out.addScaledVector(spot, 0.9 * this.unit).setY(out.y + 0.4 * this.unit);
  }

  calm() {
    this.air.clear();
    this.lift = 0;
    this.pool.mesh.visible = false;
    this.shape(0, 0);
    this.line.value = -1;
    this.skin.visible = true;
  }

  /** `flat` from 0 to 1 is how far he has melted down, and `under` how deep in the ground he is. */
  private shape(flat: number, under: number) {
    const s = this.rest;
    this.body.scale.set(s * (1 + 0.2 * flat), s * (1 - 0.96 * flat), s * (1 + 0.2 * flat));
    this.body.position.y = (this.lift - under * TALL) * s;
  }

  /** Call each frame after the moves, with the one his arms are in and how far it has come. */
  move(dt: number, down: boolean, clip: string, time: number) {
    const { unit, air } = this;
    if (this.pool.mesh.parent !== this.body.parent) this.body.parent?.add(this.pool.mesh);
    const melts = !down && clip === 'Melt' && time < MELTS.clean;
    this.lift = !down && clip === 'Feast' && time > FLIES[0] && time < FLIES[1] ? 0.85 * Math.sin(((time - FLIES[0]) / (FLIES[1] - FLIES[0])) * Math.PI) : 0;
    let [flat, under, line, wide, stir] = [0, 0, -1, 0, 1];
    if (melts) {
      const rise = smoothstep(time, MELTS.rises, MELTS.stands);
      const whole = time < MELTS.gone;
      flat = whole ? smoothstep(time, 0.1, MELTS.gone) : 0;
      under = whole ? 0 : 1 - rise;
      // It runs up him from the feet, and down again at the end.
      line = whole ? TALL * 1.1 * smoothstep(time, 0, 0.16) : TALL * 1.1 * (1 - smoothstep(time, MELTS.stands - 0.1, MELTS.clean - 0.03));
      wide = smoothstep(time, 0.04, 0.4) * (1 - 0.95 * smoothstep(time, MELTS.stands - 0.15, MELTS.clean));
      stir = 1.6;
    }
    this.line.value = line < 0.01 ? -1 : line;
    this.shape(flat, under);
    // How he looks while he ends is up to ruin.ts.
    if (!down) {
      this.skin.visible = flat < 0.995 && under < 0.995;
      this.skin.castShadow = flat < 0.5 && under < 0.6;
    }
    const parent = this.body.parent?.getWorldScale(size).x ?? 1;
    this.pool.mesh.position.set(this.body.position.x, 0.17 * unit / parent, this.body.position.z);
    this.pool.move(dt, (wide * 4.1 * unit) / parent, stir, unit / parent);
    this.body.updateWorldMatrix(true, true);
    this.body.getWorldPosition(spot);
    const [bx, by, bz] = [spot.x, spot.y - this.body.position.y * parent, spot.z];
    if (wide > 0.1) {
      // Drops leap out of it, most of them where he goes in and comes out.
      const busy = time < 0.45 ? 210 : time < MELTS.stands ? 90 : 50;
      for (let n = air.take('spray', busy, dt); n > 0; n--) {
        const [a, r, up, out] = [round(), Math.sqrt(Math.random()) * wide * 3.4 * unit, (0.6 + 2 * Math.random()) * unit, (0.3 + 0.9 * Math.random()) * unit];
        const [x, z] = [bx + Math.cos(a) * r, bz + Math.sin(a) * r];
        air.send((k, at) => at.set(x + Math.cos(a) * out * k, by + 0.15 * unit + up * 4 * k * (1 - k), z + Math.sin(a) * out * k), 0.4 + 0.3 * Math.random(), (0.07 + 0.09 * Math.random()) * unit, pick(FRESH), pick(OLD));
      }
    }
    if (melts && time > MELTS.rises) {
      // It runs down him as he comes up.
      for (let n = air.take('runs', 150, dt); n > 0; n--) {
        const [a, r, top] = [round(), (0.35 + 0.75 * Math.random()) * unit, clamp((1 - under) * 6.6 * Math.random(), 0, 6.4) * unit];
        air.send((k, at) => at.set(bx + Math.cos(a) * r, by + top * (1 - k * k) + 0.1 * unit, bz + Math.sin(a) * r), 0.3 + 0.25 * Math.random(), (0.06 + 0.07 * Math.random()) * unit, pick(FRESH), pick(OLD));
      }
    }
    // The end of the cane leaves a red streak in the air as it strikes.
    const cane = this.body.getObjectByName('staff');
    const swings = !down && ((clip === 'Cut' && time > 0.3 && time < 0.54) || (clip === 'Riposte' && time > 0.32 && time < 0.56));
    if (cane && !down) {
      const now = this.foot(new THREE.Vector3(), cane);
      // The blood on it flies on to whoever stands further off than it reaches.
      const flies = clip === 'Cut' ? 3.2 * unit : 1.2 * unit;
      this.body.getWorldDirection(spot).setY(0).normalize();
      const [fx, fz] = [spot.x * flies, spot.z * flies];
      if (swings && this.tip.distanceTo(now) < 9 * unit) for (let n = 0; n < 9; n++) {
        const p = this.tip.clone().lerp(now, n / 9);
        const [a, b, c] = [near(0.12) * unit, near(0.12) * unit, near(0.12) * unit];
        air.send((k, at) => at.set(p.x + a * (1 + 3 * k) + fx * k, p.y + b * (1 + 3 * k) - 0.8 * k * k * unit, p.z + c * (1 + 3 * k) + fz * k), 0.18 + 0.16 * Math.random(), (0.09 + 0.08 * Math.random()) * unit, pick(FRESH), pick(OLD));
      }
      this.tip.copy(now);
    }
    air.move(dt);
  }

  /** The other end of the cane, seen from the stone through the hand. */
  private foot(out: THREE.Vector3, cane: THREE.Object3D) { return out.copy(this.stone).multiplyScalar(-4.4).applyMatrix4(cane.matrixWorld); }

  dispose() { this.air.dispose(); this.pool.dispose(); this.pool.mesh.removeFromParent(); this.paint.dispose(); }
}

// ---------------------------------------------------------------- what he draws out of others

function spurt(air: Swarm, at: THREE.Vector3, n: number, far: number, unit: number) {
  const { x, y, z } = at;
  for (; n > 0; n--) {
    const [a, v, up] = [round(), far * (0.3 + 0.7 * Math.random()) * unit, (0.2 + 1.3 * Math.random()) * unit];
    air.send((k, out) => out.set(x + Math.cos(a) * v * k, Math.max(0.15 * unit, y + up * 2.2 * k - 6.5 * k * k * unit), z + Math.sin(a) * v * k), 0.35 + 0.3 * Math.random(), (0.09 + 0.12 * Math.random()) * unit, pick(FRESH), pick(OLD));
  }
}

/** Where the cane has met someone. */
export function bled(unit = 1): Act & { root: THREE.Group } {
  const air = drops(40);
  const root = new THREE.Group();
  root.add(air.mesh);
  let done = false;
  return { root, life: 0.7, move(_, dt) { if (!done) { done = true; root.updateWorldMatrix(true, false); spurt(air, root.getWorldPosition(new THREE.Vector3()), 22, 2, unit); } air.move(dt); } };
}

/** Q: blood flows through the air from someone into the stone. `from` is the middle of their body. */
export function drawn(from: Place, to: Place, bites: readonly number[], unit = 1): Act {
  const air = drops(460);
  const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
  let bitten = 0;
  const lasts = bites[bites.length - 1];
  return {
    root: air.mesh, life: lasts + 0.6,
    move(age, dt) {
      const [f, t] = [from(), to()];
      if (f) a.copy(f);
      if (t) b.copy(t);
      if (t && a.lengthSq() && age > 0.14 && age < lasts - 0.05) {
        for (let n = air.take('flow', 420, dt); n > 0; n--) {
          const v = new THREE.Vector3().randomDirection().multiply(size.set(0.9, 1.7, 0.9)).multiplyScalar(unit * Math.sqrt(Math.random()));
          const [turn, wide, arch] = [round(), (0.15 + 0.3 * Math.random()) * unit, (0.9 + near(0.35)) * unit];
          air.send((k, out) => {
            const go = k ** 1.5;
            const [loose, bend] = [(1 - k) ** 2.2, Math.sin(go * Math.PI)];
            const [dx, dz] = [b.x - a.x, b.z - a.z];
            const far = Math.hypot(dx, dz) || 1;
            const [c, s] = [Math.cos(turn + go * 9) * wide * bend, Math.sin(turn + go * 9) * wide * bend];
            out.set(lerp(a.x, b.x, go) + v.x * loose - (dz / far) * c, lerp(a.y, b.y, go) + v.y * loose + arch * bend + s, lerp(a.z, b.z, go) + v.z * loose + (dx / far) * c);
          }, 0.34 + 0.16 * Math.random(), (0.09 + 0.13 * Math.random()) * unit, pick(FRESH), pick(FRESH));
        }
        // It turns round the stone before it sinks in.
        for (let n = age > 0.4 ? air.take('stone', 90, dt) : 0; n > 0; n--) {
          const [q, r, h] = [round(), (0.55 + 0.3 * Math.random()) * unit, near(0.45) * unit];
          air.send((k, out) => out.set(b.x + Math.cos(q + k * 6) * r * (1 - k), b.y + h * (1 - k), b.z + Math.sin(q + k * 6) * r * (1 - k)), 0.3, (0.07 + 0.06 * Math.random()) * unit, pick(FRESH));
        }
      }
      if (f && bitten < bites.length && age >= bites[bitten]) { bitten++; spurt(air, a, 12, 1.6, unit); }
      air.move(dt);
    },
  };
}

/** R: he drinks from one, while the blood of everyone else around runs along the ground and up his cane. */
export function feast(prey: Place, mouth: Place, jewel: Place, ground: Place, others: () => THREE.Vector3[], unit = 1): Act {
  const air = drops(900);
  const [bite, stone, foot] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let bitten = 0;
  return {
    root: air.mesh, life: 2.3,
    move(age, dt) {
      const [m, j, g] = [mouth(), jewel(), ground()];
      if (m) bite.copy(m);
      if (j) stone.copy(j);
      if (g) foot.copy(g);
      if (m && j && g && age > FLIES[1] && age < BITES[3] + 0.05) {
        const from = others();
        for (let n = from.length ? air.take('seep', Math.min(620, 170 * from.length), dt) : 0; n > 0; n--) {
          const o = pick(from);
          const [a, r] = [round(), 0.8 * Math.sqrt(Math.random()) * unit];
          const [x, y, z] = [o.x + Math.cos(a) * r, o.y * (0.5 + 0.7 * Math.random()), o.z + Math.sin(a) * r];
          const [bend, wave, low] = [near(1.1) * unit, round(), (0.12 + 0.2 * Math.random()) * unit];
          air.send((k, out) => {
            // Down off them, along the ground, and up to the stone.
            const [falls, creeps, climbs] = [Math.min(1, k / 0.2), smoothstep(k, 0.1, 0.8), smoothstep(k, 0.74, 1)];
            const [dx, dz] = [stone.x - x, stone.z - z];
            const far = Math.hypot(dx, dz) || 1;
            const side = (bend * Math.sin(creeps * Math.PI) + 0.22 * unit * Math.sin(creeps * 16 + wave)) * (1 - climbs);
            out.set(x + dx * creeps - (dz / far) * side, Math.max(foot.y + low, lerp(y, foot.y + low, falls * falls)) * (1 - climbs) + stone.y * climbs, z + dz * creeps + (dx / far) * side);
          }, 0.6 + 0.25 * Math.random(), (0.12 + 0.13 * Math.random()) * unit, pick(FRESH), pick(FRESH));
        }
        const p = prey();
        if (p) for (let n = air.take('drink', 130, dt); n > 0; n--) {
          const v = new THREE.Vector3().randomDirection().multiplyScalar(0.7 * unit);
          const s = { x: p.x + v.x, y: p.y + v.y, z: p.z + v.z };
          air.send((k, out) => out.set(lerp(s.x, bite.x, k), lerp(s.y, bite.y, k), lerp(s.z, bite.z, k)), 0.22 + 0.15 * Math.random(), (0.07 + 0.08 * Math.random()) * unit, pick(FRESH));
        }
      }
      if (m && bitten < BITES.length && age >= BITES[bitten]) { bitten++; spurt(air, bite, bitten === 1 ? 34 : 18, 2.2, unit); }
      air.move(dt);
    },
  };
}

// ---------------------------------------------------------------- the bat

/** A wing in two parts, spread to the right of a bat that looks along +z. */
function wing(side: 1 | -1, skin: THREE.Material, bone: THREE.Material) {
  const flap = (points: Array<[number, number, number]>, faces: number[][]) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(faces.flatMap((f) => f.flatMap((i) => [points[i][0] * side, points[i][1], points[i][2]])), 3));
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, skin);
  };
  const rod = (a: [number, number, number], b: [number, number, number], thick: number) => {
    const [from, to] = [new THREE.Vector3(a[0] * side, a[1], a[2]), new THREE.Vector3(b[0] * side, b[1], b[2])];
    const m = new THREE.Mesh(new THREE.CylinderGeometry(thick * 0.45, thick, from.distanceTo(to), 5), bone);
    m.position.lerpVectors(from, to, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.sub(from).normalize());
    return m;
  };
  const inner = new THREE.Group();
  inner.position.set(0.2 * side, 0.1, 0.18);
  // Shoulder, elbow, wrist, then along the back edge from the outer finger to the hip.
  inner.add(flap([[0, 0, 0], [0.5, 0.1, -0.12], [0.98, 0.04, 0.24], [1.12, -0.06, -0.62], [0.74, -0.05, -0.44], [0.46, -0.05, -0.72], [0.02, -0.06, -0.66]],
    [[0, 1, 6], [1, 5, 6], [1, 4, 5], [1, 2, 4], [2, 3, 4]]),
  rod([0, 0, 0], [0.5, 0.1, -0.12], 0.05), rod([0.5, 0.1, -0.12], [0.98, 0.04, 0.24], 0.045), rod([0.98, 0.04, 0.24], [1.12, -0.06, -0.62], 0.028), rod([0.5, 0.1, -0.12], [0.46, -0.05, -0.72], 0.028));
  const outer = new THREE.Group();
  outer.position.set(0.98 * side, 0.04, 0.24);
  outer.add(flap([[0, 0, 0], [0.62, 0.03, 0.04], [1.2, -0.04, -0.3], [0.86, -0.06, -0.42], [0.74, -0.08, -0.8], [0.42, -0.07, -0.62], [0.14, -0.1, -0.86]],
    [[0, 1, 3], [1, 2, 3], [0, 3, 4], [0, 4, 5], [0, 5, 6]]),
  rod([0, 0, 0], [0.62, 0.03, 0.04], 0.04), rod([0.62, 0.03, 0.04], [1.2, -0.04, -0.3], 0.03), rod([0, 0, 0], [0.74, -0.08, -0.8], 0.028),
  rod([0, 0, 0], [0.03, 0.02, 0.16], 0.03));
  inner.add(outer);
  return { inner, outer };
}

/** A bat that looks along +z, with its wings spread. */
export function batModel() {
  const bat = new THREE.Group();
  const paint = (color: number, more: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.6, side: THREE.DoubleSide, ...more });
  const [fur, chest, skin, bone, eye, tooth] = [paint(0x2a1420), paint(0x5a2030), paint(0x8a1428, { emissive: 0x2a0408 }), paint(0x1c0c14), new THREE.MeshBasicMaterial({ color: 0xff5030, toneMapped: false }), paint(0xf0e4d0)];
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, tilt = 0, roll = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(tilt, 0, roll); bat.add(o); return o; };
  add(new THREE.IcosahedronGeometry(0.3, 1).scale(0.95, 0.9, 1.65), fur, 0, 0, -0.12);
  add(new THREE.IcosahedronGeometry(0.25, 1).scale(0.95, 0.9, 1.1), chest, 0, -0.06, 0.12);
  add(new THREE.IcosahedronGeometry(0.21, 1).scale(1, 0.95, 1.05), fur, 0, 0.12, 0.5);
  add(new THREE.ConeGeometry(0.1, 0.16, 5).rotateX(Math.PI / 2), chest, 0, 0.07, 0.74);
  for (const s of [1, -1]) {
    add(new THREE.ConeGeometry(0.1, 0.36, 4).scale(1, 1, 0.45), fur, 0.12 * s, 0.38, 0.44, -0.2, -0.35 * s);
    add(new THREE.ConeGeometry(0.055, 0.24, 4).scale(1, 1, 0.45), chest, 0.12 * s, 0.36, 0.47, -0.2, -0.35 * s);
    add(new THREE.OctahedronGeometry(0.05), eye, 0.1 * s, 0.17, 0.67);
    add(new THREE.ConeGeometry(0.018, 0.1, 4).rotateX(Math.PI), tooth, 0.04 * s, -0.02, 0.74);
    add(new THREE.ConeGeometry(0.04, 0.26, 4).rotateX(-Math.PI / 2), bone, 0.1 * s, -0.12, -0.62);
  }
  const wings = [wing(1, skin, bone), wing(-1, skin, bone)];
  bat.add(wings[0].inner, wings[1].inner);
  bat.traverse((o) => { o.castShadow = true; o.raycast = () => {}; });
  return { bat, wings };
}

/** E: one great bat out of the sky behind him. It is over his head when `leaves` seconds have passed, skims along the line and climbs away. */
export function swoop(leaves: number, range: number, speed: number, unit = 1): Act & { root: THREE.Group } {
  const root = new THREE.Group();
  const { bat, wings } = batModel();
  const air = drops(260);
  root.add(bat, air.mesh);
  const [back, low, climbs] = [9, 7, range - 3];
  const life = leaves + (range + 13) / speed;
  const height = (s: number) => 2.9 + (s < low ? 17 * ((low - s) / (low + back)) ** 1.2 : s > climbs ? 17 * ((s - climbs) / 16) ** 1.5 : 0);
  return {
    root, life,
    move(age, dt) {
      const s = age < leaves ? lerp(-back, 0, age / leaves) : (age - leaves) * speed;
      const [y, slope] = [height(s), height(s + 0.5) - height(s - 0.5)];
      bat.position.set(0, y * unit, s * unit);
      bat.rotation.x = -Math.atan(slope) * 0.85;
      bat.rotation.z = 0.35 * Math.sin(clamp((s + back) / (low + back), 0, 1) * Math.PI);
      bat.scale.setScalar(1.55 * unit * smoothstep(age, 0, 0.1) * (1 - smoothstep(age, life - 0.14, life)));
      // Wings half shut in the dive, wide along the line, beating hard on the way up.
      const [dive, up] = [1 - smoothstep(s, 0, low), smoothstep(s, climbs - 2, climbs + 2)];
      const beat = Math.sin(age * 34) * (0.16 + 0.75 * up) * (1 - 0.8 * dive);
      wings.forEach(({ inner, outer }, i) => {
        const side = i ? -1 : 1;
        inner.rotation.set(0, side * (0.45 * dive), side * (0.1 + 0.5 * dive + beat));
        outer.rotation.set(0, side * (0.75 * dive), side * (-0.15 - 0.35 * dive + 0.8 * Math.sin(age * 34 - 0.9) * (0.12 + 0.6 * up) * (1 - dive)));
      });
      bat.updateWorldMatrix(true, true);
      for (let n = air.take('mist', 190, dt); n > 0; n--) {
        const p = new THREE.Vector3(near(1.9), near(0.1), -0.5).applyMatrix4(bat.matrixWorld);
        const [a, b, c] = [near(0.5) * unit, (0.4 + Math.random()) * unit, near(0.5) * unit];
        air.send((k, out) => out.set(p.x + a * k, p.y - b * k * k, p.z + c * k), 0.25 + 0.3 * Math.random(), (0.07 + 0.1 * Math.random()) * unit, pick(FRESH), pick(OLD));
      }
      air.move(dt);
    },
  };
}

// How Sythar and Lyris end: he is dragged under by the hand he calls up for others, and they come apart into leaves and feathers. What is left behind falls as a loose piece.
import * as THREE from 'three';
import { graspingHand } from './fallen';
import { Motes, PLUME } from './seraph';
import { hues, pick, Swarm } from './swarm';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const TOXIC = hues(0xf2ffc8, 0xc4ff7a, 0x7be84e, 0x3fae3a, 0x1f6b34);
const LEAVES = hues(0x6d8a35, 0x8aa048, 0x4f6b2a, 0xa8843a, 0x7cc07e);
const PLUMES = hues(0xf4f1e8, 0xcfc8ba, 0x4a3026, 0x8e8a83);
/** How hard the pieces are pulled down, in the model's own size. */
const PULL = 19;

// Places in the color chart.
const FACE = [41, 42, 45, 32];
const PLUMAGE = [115, 116, 21, 10];

const spot = new THREE.Vector3();
const from = new THREE.Vector3();
const way = new THREE.Vector3();
const size = new THREE.Vector3();
const turn = new THREE.Quaternion();
const AHEAD = new THREE.Vector3(0, 0, 1);
const toBody = new THREE.Matrix4();
const round = () => Math.random() * Math.PI * 2;
const near = (n: number) => (Math.random() - 0.5) * 2 * n;

/** Which piece a side of the model belongs to. Null leaves it on the body, and '' takes it away. */
type Sort = (side: Side) => string | null;
interface Side { corners: [number, number, number]; color: number; bone: string; mid: THREE.Vector3; whole: Whole }
/** Sides that touch each other. */
interface Whole { id: number; mid: THREE.Vector3; min: THREE.Vector3; max: THREE.Vector3; count: number }

const known = new WeakMap<THREE.BufferGeometry, Side[]>();
/** How high the head bone is above the feet. Sideways, places are measured from it. */
const heads = new WeakMap<THREE.BufferGeometry, number>();
/** Every side of the model as it was built, in the size of the body and with its feet at 0. */
function study(skin: THREE.SkinnedMesh): Side[] {
  const geo = skin.geometry;
  const old = known.get(geo);
  if (old) return old;
  const { position, uv, skinIndex, skinWeight } = geo.attributes;
  const { bones, boneInverses } = skin.skeleton;
  const head = bones.findIndex((b) => b.name === 'head');
  const seen = boneInverses[head].clone().multiply(skin.bindMatrix);
  const places = Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(seen));
  const floor = places.reduce((low, p) => Math.min(low, p.y), 0);
  const flat = new Float32Array(position.count * 3);
  places.forEach((p, i) => { p.y -= floor; p.toArray(flat, i * 3); });
  geo.setAttribute('place', new THREE.BufferAttribute(flat, 3));

  const spots = new Map<string, number>();
  const spotOf = places.map((p) => {
    const key = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;
    if (!spots.has(key)) spots.set(key, spots.size);
    return spots.get(key)!;
  });
  const root = Array.from({ length: spots.size }, (_, i) => i);
  const find = (i: number): number => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  const count = geo.index?.count ?? position.count;
  const corner = (i: number) => (geo.index ? geo.index.getX(i) : i);
  const main = (i: number) => {
    let best = 0;
    for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
    return bones[skinIndex.getComponent(i, best)].name;
  };
  const threes: Array<[number, number, number]> = [];
  for (let t = 0; t < count; t += 3) {
    const three: [number, number, number] = [corner(t), corner(t + 1), corner(t + 2)];
    threes.push(three);
    root[find(spotOf[three[1]])] = find(spotOf[three[0]]);
    root[find(spotOf[three[2]])] = find(spotOf[three[0]]);
  }
  const wholes = new Map<number, Whole>();
  const sides = threes.map((corners): Side => {
    const id = find(spotOf[corners[0]]);
    if (!wholes.has(id)) wholes.set(id, { id, mid: new THREE.Vector3(), min: new THREE.Vector3(9, 9, 9), max: new THREE.Vector3(-9, -9, -9), count: 0 });
    const whole = wholes.get(id)!;
    const mid = new THREE.Vector3();
    for (const i of corners) { mid.add(places[i]); whole.min.min(places[i]); whole.max.max(places[i]); }
    mid.divideScalar(3);
    whole.mid.add(mid);
    whole.count++;
    return { corners, color: Math.floor(uv.getX(corners[0]) * 32) + 32 * Math.floor(uv.getY(corners[0]) * 4), bone: main(corners[0]), mid, whole };
  });
  for (const w of wholes.values()) w.mid.divideScalar(w.count);
  known.set(geo, sides);
  heads.set(geo, -floor);
  return sides;
}
// ---------------------------------------------------------------- paint

/** How far up the body has turned to leaves, and how far from `seat` a loose piece has burnt away. */
interface Look { leaves: number; ash: number }
const PLAIN: Look = { leaves: -1, ash: -1 };

/** The model's paint with the changes that come over it. */
function changing(base: THREE.Material) {
  const paint = base.clone() as THREE.MeshStandardMaterial;
  paint.flatShading = true;
  paint.side = THREE.DoubleSide;
  const now = Object.fromEntries(Object.entries(PLAIN).map(([k, v]) => [k, { value: v }])) as Record<keyof Look, { value: number }>;
  const extra = { ...now, seat: { value: new THREE.Vector3() } };
  paint.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    Object.assign(shader.uniforms, extra);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 place;\nvarying vec3 vWas;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWas = place;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWas;\nuniform float leaves;\nuniform float ash;\nuniform vec3 seat;
        float hashR(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float noiseR(vec3 x) {
          vec3 i = floor(x), f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hashR(i), hashR(i + vec3(1, 0, 0)), f.x), mix(hashR(i + vec3(0, 1, 0)), hashR(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(hashR(i + vec3(0, 0, 1)), hashR(i + vec3(1, 0, 1)), f.x), mix(hashR(i + vec3(0, 1, 1)), hashR(i + vec3(1, 1, 1)), f.x), f.y), f.z);
        }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float rough = noiseR(vWas * 9.0);
        float burns = 0.0;
        if (leaves > -0.5) {
          float edge = leaves - vWas.y - 0.5 * (rough - 0.5) - 0.25 * (noiseR(vWas * 31.0) - 0.5);
          if (edge > 0.0) discard;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.36, 0.07), smoothstep(-0.3, 0.0, edge));
        }
        if (ash > -0.5) {
          float edge = distance(vWas, seat) + 0.16 * (rough - 0.5) + 0.1 * (noiseR(vWas * 34.0) - 0.5) - ash;
          if (edge < 0.0) discard;
          diffuseColor.rgb *= 0.08 + 0.92 * smoothstep(0.03, 0.4, edge);
          burns = 1.0 - smoothstep(0.0, 0.09, edge);
        }`)
      .replace('#include <lights_physical_fragment>', `
        totalEmissiveRadiance += vec3(0.4, 1.0, 0.1) * burns * 1.6;
        #include <lights_physical_fragment>`);
  };
  paint.customProgramCacheKey = () => `${base.customProgramCacheKey()} ruin`;
  return { paint, now, seat: extra.seat.value };
}

// ---------------------------------------------------------------- loose pieces

interface Piece {
  bone: THREE.Bone; key: string; start: THREE.Vector3; mid: THREE.Vector3; shape: THREE.Vector3[];
  go: THREE.Vector3; turn: THREE.Quaternion; axis: THREE.Vector3; spin: number; rest: THREE.Quaternion; bed: number; waits: number; landed: boolean; pull: number;
}
/** The pieces are the bones of one more skin, so that they cost a single drawing. */
class Rubble {
  readonly mesh: THREE.SkinnedMesh;
  readonly pieces: Piece[] = [];

  /** `mats` are the bones of the body as they are now, as the body sees them. */
  constructor(skin: THREE.SkinnedMesh, groups: Map<string, Side[]>, mats: THREE.Matrix4[], paint: THREE.Material) {
    const { position, uv, skinIndex, skinWeight } = skin.geometry.attributes;
    const [spots, maps, places, owners, weights]: number[][] = [[], [], [], [], []];
    const bones: THREE.Bone[] = [];
    for (const [key, sides] of groups) {
      const [min, max, start] = [new THREE.Vector3(1e9, 1e9, 1e9), new THREE.Vector3(-1e9, -1e9, -1e9), spots.length];
      for (const { corners } of sides) for (const i of corners) {
        spot.set(0, 0, 0);
        for (let k = 0; k < 4; k++) {
          const w = skinWeight.getComponent(i, k);
          if (w) spot.addScaledVector(from.fromBufferAttribute(position, i).applyMatrix4(mats[skinIndex.getComponent(i, k)]), w);
        }
        min.min(spot);
        max.max(spot);
        spots.push(spot.x, spot.y, spot.z);
        maps.push(uv.getX(i), uv.getY(i));
        places.push(spot.x, spot.y, spot.z);
        owners.push(bones.length, 0, 0, 0);
        weights.push(1, 0, 0, 0);
      }
      const mid = min.clone().add(max).multiplyScalar(0.5);
      for (let i = start; i < spots.length; i += 3) { spots[i] -= mid.x; spots[i + 1] -= mid.y; spots[i + 2] -= mid.z; }
      const bone = new THREE.Bone();
      bones.push(bone);
      // A few of its corners are enough to tell how it lies.
      const corners = (spots.length - start) / 3;
      const every = Math.ceil(corners / (corners > 300 ? 240 : 24)) * 3;
      const shape: THREE.Vector3[] = [];
      for (let i = start; i < spots.length; i += every) shape.push(new THREE.Vector3().fromArray(spots, i));
      // It comes to lie on its broad side: across its longest line, and whatever is farthest from that.
      const long = shape.reduce((a, b) => (b.lengthSq() > a.lengthSq() ? b : a));
      way.set(0, 0, 0);
      for (const p of shape) if (from.crossVectors(long, p).lengthSq() > way.lengthSq()) way.copy(from);
      if (way.lengthSq() < 1e-12) way.set(0, 1, 0);
      if (way.normalize().y < 0) way.negate();
      const big = corners > 1500;
      const rest = new THREE.Quaternion().setFromUnitVectors(way, big ? THREE.Object3D.DEFAULT_UP : spot.set(near(0.3), 1, near(0.3)).normalize()).premultiply(turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, big ? 0 : round()));
      this.pieces.push({ bone, key, start: mid.clone(), mid, shape, go: new THREE.Vector3(), turn: new THREE.Quaternion(), axis: new THREE.Vector3().randomDirection(), spin: 3 + 6 * Math.random(), rest, bed: 0, waits: 0, landed: false, pull: PULL });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(maps, 2));
    geo.setAttribute('place', new THREE.Float32BufferAttribute(places, 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(owners, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    geo.computeVertexNormals();
    this.mesh = new THREE.SkinnedMesh(geo, paint);
    this.mesh.bindMode = THREE.DetachedBindMode;
    this.mesh.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
    this.mesh.frustumCulled = false;
    this.mesh.boundingSphere = new THREE.Sphere(); // or three.js goes through every point to find it
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.raycast = () => {};
    this.mesh.userData.own = true;
    this.move(0);
  }

  /** How far a piece reaches down from its middle. */
  low(p: Piece) {
    let far = 0;
    for (const corner of p.shape) far = Math.max(far, -spot.copy(corner).applyQuaternion(p.turn).y);
    return far;
  }

  move(dt: number) {
    for (const p of this.pieces) {
      p.waits -= dt;
      if (p.waits <= 0 && dt > 0) {
        p.go.y -= p.pull * dt;
        p.mid.addScaledVector(p.go, dt);
        if (p.landed) p.turn.slerp(p.rest, 1 - Math.exp(-dt * 10));
        else p.turn.premultiply(turn.setFromAxisAngle(p.axis, p.spin * dt));
        const under = p.bed + this.low(p) - p.mid.y;
        if (under > 0) {
          p.mid.y += under;
          const slows = Math.exp(-dt * 9);
          p.go.set(p.go.x * (p.landed ? slows : 0.55), p.landed || p.go.y > -1.2 ? 0 : -p.go.y * 0.2, p.go.z * (p.landed ? slows : 0.55));
          p.landed = true;
        }
      }
      p.bone.matrixWorld.compose(p.mid, p.turn, size.set(1, 1, 1));
    }
  }

  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.skeleton.dispose(); }
}

// ---------------------------------------------------------------- the mark on the ground

/** A stain with a ragged edge that glows while `hot` is above 0. */
function stain(core: number, rim: number) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { wide: { value: 0 }, hot: { value: 0 }, shown: { value: 0 }, core: { value: new THREE.Color(core) }, rim: { value: new THREE.Color(rim) } },
    vertexShader: 'varying vec2 p; void main() { p = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float wide, hot, shown; uniform vec3 core, rim; varying vec2 p;
      void main() {
        float a = atan(p.y, p.x);
        float r = length(p) + 0.05 * sin(a * 5.0 + 1.0) + 0.045 * sin(a * 11.0 + 2.0) + 0.03 * sin(a * 23.0);
        float in_ = 1.0 - smoothstep(wide * 0.84, wide * 0.9, r);
        float edge = exp(-pow((r - wide * 0.84) * 16.0, 2.0));
        float lit = clamp(edge * hot, 0.0, 1.0);
        gl_FragColor = vec4(mix(core, rim, lit), max(in_ * 0.88, lit) * shown);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, toneMapped: false,
  }));
  m.renderOrder = 1;
  m.visible = false;
  m.userData.own = true;
  m.raycast = () => {};
  return m;
}

/** A small leaf, folded along its middle. */
export function leaf() {
  const spots: number[] = [];
  const rows = [[-0.5, 0], [-0.2, 0.2], [0.1, 0.23], [0.5, 0]];
  rows.slice(1).forEach(([y1, w1], i) => {
    const [y0, w0] = rows[i];
    for (const s of [-1, 1]) spots.push(0, y0, 0, s * w0, y0, w0 * 0.4, s * w1, y1, w1 * 0.4, 0, y0, 0, s * w1, y1, w1 * 0.4, 0, y1, 0);
  });
  const shape = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
  shape.computeVertexNormals();
  return shape;
}

// ---------------------------------------------------------------- the endings

type Ending = (r: Ruin, t: number, was: number) => void;
/** By who it is. The move for each is `falls` in LOOKS, and how long it takes `lies`. */
export const ENDINGS: Partial<Record<string, Ending>> = {
  sythar: (r, t, was) => r.taken(t, was),
  lyris: (r, t, was) => r.forest(t, was),
};

export class Ruin {
  private live: ReturnType<typeof changing>;
  private dead: ReturnType<typeof changing>;
  private specks = new Swarm(700);
  private leaves = new Motes(leaf(), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, flatShading: true, roughness: 0.8 }), 420, true, [0.9, 1.1]);
  private plumes = new Motes(PLUME(), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, flatShading: true, roughness: 0.8 }), 200, true);
  private burn = stain(0x0b0f08, 0x9dff5a);
  private rubble: Rubble | null = null;
  private whole: THREE.BufferGeometry;
  private part: THREE.BufferGeometry | null = null;
  private hand: ReturnType<typeof graspingHand> | null = null;
  private ending: Ending | null = null;
  private t = 0;
  private high: number;
  /** Where the lantern hangs, as the body sees it. */
  private hook = new THREE.Vector3();
  /** Both ends of the staff's shaft, as seen from its middle. */
  private shaft = [new THREE.Vector3(), new THREE.Vector3()];
  /** Places on the body as it was built, from low to high, that leaves and feathers come from. */
  private spots: number[] = [];

  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh, private base: THREE.Material) {
    this.whole = skin.geometry;
    this.high = body.position.y;
    this.live = changing(base);
    this.dead = changing(base);
    body.add(this.specks.mesh, this.leaves.mesh, this.plumes.mesh, this.burn);
    for (const m of [this.leaves.mesh, this.plumes.mesh]) { m.castShadow = true; m.visible = false; }
  }

  start(ending: Ending) {
    this.calm();
    this.ending = ending;
  }

  calm() {
    this.ending = null;
    this.t = 0;
    this.rubble?.dispose();
    this.rubble = null;
    this.part?.dispose();
    this.part = null;
    this.skin.geometry = this.whole;
    this.skin.visible = true;
    if (this.skin.material === this.live.paint) this.skin.material = this.base;
    this.skin.castShadow = true;
    this.body.position.y = this.high;
    for (const w of [this.live, this.dead]) for (const k in PLAIN) w.now[k as keyof Look].value = PLAIN[k as keyof Look];
    this.burn.visible = false;
    this.specks.clear();
    this.leaves.move(99);
    this.plumes.move(99);
    if (this.hand) {
      this.hand.root.removeFromParent();
      this.hand.root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); } });
      this.hand = null;
    }
  }

  /** Call each frame after the moves. `ground` is where the board is. */
  move(dt: number, ground = 0.19) {
    if (!this.ending) return;
    const was = this.t;
    this.t += dt;
    if (this.skin.material !== this.live.paint) { study(this.skin); this.skin.material = this.live.paint; }
    this.body.updateWorldMatrix(true, true);
    this.ending(this, this.t, was);
    this.body.updateWorldMatrix(true, true);
    this.burn.position.y = (ground + 0.02 - this.body.getWorldPosition(spot).y) / this.unit;
    this.rubble?.move(dt);
    this.specks.move(dt);
    this.leaves.move(dt);
    this.plumes.move(dt);
  }

  private get unit() { return this.body.getWorldScale(size).x; }
  /** A bone's place on the board. */
  private bone(name: string, out = new THREE.Vector3()) { return this.body.getObjectByName(name)!.getWorldPosition(out); }

  private pose() {
    toBody.copy(this.body.matrixWorld).invert();
    const { bones, boneInverses } = this.skin.skeleton;
    return bones.map((b, i) => new THREE.Matrix4().multiplyMatrices(toBody, b.matrixWorld).multiply(boneInverses[i]).multiply(this.skin.bindMatrix));
  }

  /** The body comes apart where it is now. */
  private break(sort: Sort, each: (p: Piece) => void) {
    const groups = new Map<string, Side[]>();
    const stays: number[] = [];
    for (const side of study(this.skin)) {
      const key = sort(side);
      if (key === null) stays.push(...side.corners);
      else if (key) { if (!groups.has(key)) groups.set(key, []); groups.get(key)!.push(side); }
    }
    this.rubble = new Rubble(this.skin, groups, this.pose(), this.dead.paint);
    this.rubble.pieces.forEach(each);
    this.rubble.move(0);
    this.body.add(this.rubble.mesh);
    if (!stays.length) { this.skin.visible = false; return; }
    this.part = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(this.whole.attributes)) this.part.setAttribute(name, a);
    this.part.setIndex(stays);
    this.skin.geometry = this.part;
  }

  /** Where a corner of the model is on the board now. */
  private corner(i: number, mats: THREE.Matrix4[], out: THREE.Vector3) {
    const { position, skinIndex, skinWeight } = this.whole.attributes;
    out.set(0, 0, 0);
    for (let k = 0; k < 4; k++) { const w = skinWeight.getComponent(i, k); if (w) out.addScaledVector(from.fromBufferAttribute(position, i).applyMatrix4(mats[skinIndex.getComponent(i, k)]), w); }
    return out.applyMatrix4(this.body.matrixWorld);
  }

  /** Specks that burst out of a place on the board. */
  private burst(at: THREE.Vector3, many: number, far: number, tint: THREE.Color[], wide: number, spread = 0, lasts = 0.5) {
    const u = this.unit;
    for (let n = 0; n < many; n++) {
      const [x, y, z] = [at.x + near(spread) * u, at.y + near(spread) * u, at.z + near(spread) * u];
      const w = new THREE.Vector3().randomDirection().multiplyScalar(far * u * (0.3 + 0.7 * Math.random()));
      const floor = this.body.getWorldPosition(spot).y + 0.02 * u;
      this.specks.send((k, out) => { const o = 1 - (1 - k) ** 2.2; out.set(x + w.x * o, Math.max(floor, y + w.y * o - 0.5 * u * k * k), z + w.z * o); }, lasts * (0.6 + 0.8 * Math.random()), wide * u * (0.6 + 0.8 * Math.random()), pick(tint));
    }
  }

  // ---- Sythar: what he called up for others comes for him

  taken(t: number, was: number) {
    const [COMES, TORN, PULLS, UNDER, BURNS, ASHES] = [0.12, 0.34, 0.74, 1.14, 2.1, 2.75];
    const u = this.unit;
    if (was < COMES && t >= COMES) {
      this.hand = graspingHand(99, 0.37);
      for (const m of this.hand.root.children) m.userData.own = true;
      this.body.add(this.hand.root);
    }
    if (this.hand) {
      this.hand.show(t - COMES);
      this.hand.root.visible = t < UNDER + 0.1;
    }
    const k = clamp((t - PULLS) / (UNDER - PULLS), 0, 1);
    this.body.position.y = this.high - 3 * k * k * this.body.scale.y;
    this.skin.visible = k < 1;
    Object.assign(this.burn, { visible: t > 0.04 });
    this.burn.scale.setScalar(0.78);
    const paint = this.burn.material.uniforms;
    paint.wide.value = 0.95 * smoothstep(t, 0.04, 0.3) * (1 - 0.25 * smoothstep(t, UNDER, UNDER + 0.25));
    paint.hot.value = 1.6 * (1 - smoothstep(t, UNDER + 0.25, 2.5));
    paint.shown.value = 1 - smoothstep(t, 2.85, 3.2);
    // It boils around him while he goes.
    const here = this.body.getWorldPosition(new THREE.Vector3());
    here.y += (this.high - this.body.position.y) * (u / this.body.scale.y);
    const rate = t < 0.3 ? 260 : t < UNDER + 0.05 ? 170 : t < 2.1 ? 26 * (2.1 - t) : 0;
    for (let n = this.specks.take('boils', rate, t - was); n > 0; n--) {
      const [a, r, up] = [round(), (0.5 + 0.25 * Math.random()) * u, (0.15 + 0.45 * Math.random()) * u];
      this.specks.send((q, out) => out.set(here.x + Math.cos(a) * r * (1 + 0.25 * q), here.y + up * 4 * q * (1 - q) + 0.02 * u, here.z + Math.sin(a) * r * (1 + 0.25 * q)), 0.35 + 0.35 * Math.random(), (0.012 + 0.016 * Math.random()) * u, pick(TOXIC));
    }
    if (was < UNDER && t >= UNDER) this.burst(here, 110, 0.75, TOXIC, 0.02, 0.1, 0.5);

    // He is torn away from his staff, which stays standing in the ground. Then the flame in the lantern gets out.
    if (was < TORN && t >= TORN) {
      const hook = this.bone('lantern').applyMatrix4(toBody.copy(this.body.matrixWorld).invert());
      this.break(({ bone }) => (bone === 'staff' || bone === 'lantern' ? bone : null), (p) => {
        p.waits = Infinity; // they are moved from here
        if (p.key === 'lantern') { p.go.copy(p.start).sub(hook); return; }
        // The shaft runs from its lowest corner past the grip.
        const foot = p.shape.reduce((a, b) => (b.y < a.y ? b : a));
        const grip = p.shape.filter((c) => c.y > foot.y + 0.7 && c.y < foot.y + 1.3);
        const up = grip.reduce((sum, c) => sum.add(c), new THREE.Vector3()).divideScalar(grip.length || 1).sub(foot);
        this.shaft = [foot.clone(), up.multiplyScalar(1.75 / (up.y || 1)).add(foot)];
      });
      this.hook.copy(hook);
      this.dead.seat.copy(hook).setY(hook.y - 0.05);
    }
    if (!this.rubble) return;
    // It quivers, and the lantern swings on for a while.
    const since = t - TORN;
    const quiver = 0.05 * Math.sin(since * 42) * Math.exp(-since * 6);
    const staff = this.rubble.pieces.find((p) => p.key === 'staff')!;
    const lantern = this.rubble.pieces.find((p) => p.key === 'lantern')!;
    const foot = from.copy(staff.start).setY(0);
    staff.turn.setFromAxisAngle(AHEAD, quiver);
    staff.mid.copy(staff.start).sub(foot).applyQuaternion(staff.turn).add(foot);
    way.copy(this.hook).sub(foot).applyQuaternion(staff.turn).add(foot);
    lantern.turn.setFromAxisAngle(AHEAD, 0.42 * Math.sin(since * 9) * Math.exp(-since * 1.7));
    lantern.mid.copy(lantern.go).applyQuaternion(lantern.turn).add(way);
    const lamp = new THREE.Vector3(0, -0.185, 0).applyQuaternion(lantern.turn).add(way);
    this.rubble.mesh.position.y = (this.high - this.body.position.y) / this.body.scale.y;
    this.rubble.mesh.visible = t < ASHES;
    this.rubble.mesh.castShadow = t < (BURNS + ASHES) / 2;
    const far = 2.2;
    const front = lerp(-0.1, far, clamp((t - BURNS) / (ASHES - BURNS), 0, 1) ** 1.3);
    this.dead.now.ash.value = t < BURNS ? -1 : Math.max(0, front);
    if (t < TORN + 0.05 || t > ASHES + 0.05) return;
    this.rubble.move(0);
    this.rubble.mesh.updateWorldMatrix(true, false);
    const flame = (at: THREE.Vector3, high: number, wide: number) => {
      const { x, y, z } = at.applyMatrix4(this.rubble!.mesh.matrixWorld);
      const [a, sway, up, lasts] = [round(), (0.02 + 0.05 * Math.random()) * u, high * (0.5 + 0.7 * Math.random()) * u, 0.3 + 0.35 * Math.random()];
      this.specks.send((k, out) => out.set(x + Math.sin(a + k * 6) * sway * k, y + up * k, z + Math.cos(a + k * 5) * sway * k), lasts, wide * (0.6 + 0.8 * Math.random()) * u, pick(TOXIC));
    };
    // A small flame stays alive in the lantern, and grows just before it breaks out.
    const grows = smoothstep(t, BURNS - 0.35, BURNS);
    if (t < BURNS + 0.15) for (let n = this.specks.take('wick', 75 + 200 * grows, t - was); n > 0; n--)
      flame(new THREE.Vector3(near(0.03), near(0.03), near(0.03)).add(lamp), 0.13 + 0.3 * grows, 0.021 + 0.012 * grows);
    if (t >= BURNS) for (let n = this.specks.take('blaze', 2600, t - was); n > 0; n--) {
      // Either the lantern, or any place on the shaft that the fire has just reached.
      const p = Math.random() < 0.25 ? lantern : staff;
      const at = p === lantern ? pick(p.shape).clone() : this.shaft[0].clone().lerp(this.shaft[1], Math.random());
      at.applyQuaternion(p.turn).add(p.mid);
      const gone = front - at.distanceTo(lamp);
      if (gone < -0.1 || gone > 0.28) continue;
      flame(at, 0.42, 0.036);
    }
  }

  // ---- Lyris: leaves and feathers, and the skull last of all

  forest(t: number, was: number) {
    const [GOES, GONE, DROPS] = [0.38, 0.92, 0.86];
    const front = (at: number) => (at < GOES ? -1 : lerp(-0.25, 2.75, (at - GOES) / (GONE - GOES)));
    this.live.now.leaves.value = front(t);
    const skull = ({ bone, whole, color }: Side) => {
      if (bone !== 'head' || FACE.includes(color)) return false;
      if (PLUMAGE.includes(color)) return false;
      const up = heads.get(this.whole)!;
      return whole.max.y > up + 0.42 || whole.mid.z > 0.03;
    };
    // The skull is a piece of its own from the start, but hangs where it was until there is nobody under it.
    if (was < GOES && t >= GOES) {
      this.break((s) => (skull(s) ? 'skull' : null), (p) => {
        p.waits = DROPS - GOES;
        p.go.set(0, 0.3, 0.12);
        p.axis.set(1, 0, 0.35).normalize();
        p.spin = 0.9;
        // It lies on its jaw and looks ahead.
        p.rest.setFromEuler(new THREE.Euler(-0.95, 0.35, 0.12));
      });
      this.spots = this.part ? Array.from({ length: 460 }, () => this.part!.index!.getX(Math.floor(Math.random() * this.part!.index!.count))) : [];
      const { place } = this.whole.attributes;
      this.spots.sort((a, b) => place.getY(a) - place.getY(b));
    }
    if (t >= GOES && this.spots.length) {
      const { place } = this.whole.attributes;
      const mats = this.pose();
      const u = this.unit;
      while (this.spots.length && place.getY(this.spots[0]) < front(t) + 0.05) {
        this.corner(this.spots.shift()!, mats, spot);
        const at = spot.clone();
        // The wind takes them up and away to one side.
        way.set(-0.55 + near(0.4), 0.35 + 0.65 * Math.random(), -0.15 + near(0.45)).multiplyScalar(u);
        const lasts = 0.9 + 0.8 * Math.random();
        if (Math.random() < 0.3) this.plumes.toss(at, way, lasts, (0.11 + 0.07 * Math.random()) * u, PLUMES, 0.08 * u);
        else this.leaves.toss(at, way, lasts, (0.075 + 0.05 * Math.random()) * u, LEAVES, 0.08 * u);
      }
    }
    if (t > GONE + 0.05) this.skin.visible = false;
  }

  dispose() {
    this.calm();
    for (const w of [this.live, this.dead]) w.paint.dispose();
    this.specks.dispose();
    this.leaves.dispose();
    this.plumes.dispose();
    this.burn.geometry.dispose();
    this.burn.material.dispose();
  }
}

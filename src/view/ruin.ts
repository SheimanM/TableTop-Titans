// How wardens end who do more than fall: dragged under, blown away, shattered, dissolved or taken into the sky. What is left behind falls as loose pieces.
import * as THREE from 'three';
import { alsoPainted } from './handpaint';
import { jungleFrom } from '../sim/map';
import { batModel } from './blood';
import { rift } from './captain';
import { graspingHand } from './fallen';
import { flare } from './glaze';
import { Spirit } from './pack';
import { Motes, PLUME } from './seraph';
import { corners, dropBorrowed, facets, pose } from './skin';
import { hues, pick, Swarm } from './swarm';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const TOXIC = hues(0xf2ffc8, 0xc4ff7a, 0x7be84e, 0x3fae3a, 0x1f6b34);
const LEAVES = hues(0x6d8a35, 0x8aa048, 0x4f6b2a, 0xa8843a, 0x7cc07e);
const VOLTS = hues(0xffffff, 0xd4f0ff, 0x8ad0ff, 0x4aa6ff);
const DUSK = hues(0x12081f, 0x1d0d33, 0x2e1452, 0x47207e);
const GLASS = hues(0xffffff, 0xf0dcff, 0xd9a8ff, 0xb46bff, 0x9340f0);
const SHARDS = hues(0xf0dcff, 0xc070ff, 0x9340f0, 0x6a20c8);
const WIND = hues(0xffffff, 0xe9deff, 0xcbb0ff, 0xa678ff, 0x6a4aa8);
const ICE = hues(0xffffff, 0xe6f7ff, 0xbfe8ff, 0x8accf5);
const BILE = hues(0xe8ffb0, 0xb6f060, 0x7ccf3a, 0x4d9a2c, 0x9a2a2a);
const FLAME = hues(0xffffff, 0xfff2b8, 0xffd25a, 0xff9a2a, 0xff5a1a);
const SMOKE = hues(0xb8aea2, 0x9a9088, 0x7c746e, 0x625b57);
const SOUL = hues(0xffffff, 0xf4e0ff, 0xe0b0ff, 0xc880ff, 0x7a2ad8);
const BLOOD = hues(0xff5a5a, 0xe01828, 0xb00818, 0x7a0410);
const NIGHT = hues(0xffffff, 0xd8f4ff, 0x7fe0ff, 0x7a4bff, 0xff6fd0, 0xffd98a);
const DARKWOOD = hues(0x3a1c22, 0x1e1014, 0x8a1428, 0xc8b070);
const SPRING = hues(0x7fd04a, 0x4f9a30, 0xa8e060, 0x2f7d2a);
const RAGS = hues(0xc8303a, 0x8e2430, 0xe0a030, 0xf0e4c8);
const PLUMES = hues(0xf4f1e8, 0xcfc8ba, 0x4a3026, 0x8e8a83);
/** How hard the pieces are pulled down, in the model's own size. */
const PULL = 19;

// Places in the color chart.
const FACE = [41, 42, 45, 32];
const PLUMAGE = [115, 116, 21, 10];
const LIGHTNING = [73, 78];
const FLESH = [90, 91];
const RUBY = 97;

const spot = new THREE.Vector3();
const from = new THREE.Vector3();
const way = new THREE.Vector3();
const size = new THREE.Vector3();
const turn = new THREE.Quaternion();
const AHEAD = new THREE.Vector3(0, 0, 1);
const toBody = new THREE.Matrix4();
const one = new Float32Array(3);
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
function study(skin: THREE.SkinnedMesh, geo = skin.geometry): Side[] {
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

/** How far up the body has turned to leaves, or to wind, how far from `seat` it has burnt away, whether that goes for bare skin alone, how far up it is frozen, how cracked that ice is, and how far from `maw` there is still something of it. */
interface Look { leaves: number; wind: number; ash: number; flesh: number; frost: number; cracks: number; draws: number }
const PLAIN: Look = { leaves: -1, wind: -1, ash: -1, flesh: 0, frost: -1, cracks: 0, draws: -1 };

/** The model's paint with the changes that come over it. */
function changing(base: THREE.Material) {
  const paint = base.clone() as THREE.MeshStandardMaterial;
  paint.flatShading = true;
  paint.side = THREE.DoubleSide;
  const now = Object.fromEntries(Object.entries(PLAIN).map(([k, v]) => [k, { value: v }])) as Record<keyof Look, { value: number }>;
  const extra = {
    ...now, seat: { value: new THREE.Vector3() }, maw: { value: new THREE.Vector3() }, grain: { value: 1 },
    /** The color of the burning edge. */
    glow: { value: new THREE.Color() },
    /** Only what lies in front of this plane on the board is there. */
    plane: { value: new THREE.Vector4(0, 0, 0, 1) },
  };
  paint.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    Object.assign(shader.uniforms, extra);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 place;\nvarying vec3 vWas;\nvarying vec3 vHere;\nvarying float vFar;\nuniform float draws, grain;\nuniform vec3 maw;')
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        vFar = 0.0;
        if (draws > -0.5) {
          // Before something goes, it stretches towards the place that draws it in.
          vec3 off = transformed - maw;
          vFar = length(off) / grain;
          transformed = maw + off * (1.0 - 0.35 * smoothstep(draws - 0.45, draws + 0.05, vFar));
        }
        vHere = (modelMatrix * vec4(transformed, 1.0)).xyz;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWas = place;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWas, vHere;\nvarying float vFar;\nuniform float leaves, wind, frost, cracks, ash, flesh, draws;\nuniform vec3 seat, glow;\nuniform vec4 plane;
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
        if (dot(plane.xyz, vHere) + plane.w < 0.0) discard;
        float cell = floor(vMapUv.x * 32.0) + 32.0 * floor(vMapUv.y * 4.0);
        bool goes = flesh < 0.5 || cell == ${FLESH[0]}.0 || cell == ${FLESH[1]}.0;
        if (draws > -0.5) {
          float edge = draws - vFar + 0.3 * (rough - 0.5) + 0.16 * (noiseR(vWas * 34.0) - 0.5);
          if (edge < 0.0) discard;
          diffuseColor.rgb = mix(vec3(0.25, 0.0, 0.01), diffuseColor.rgb, smoothstep(0.02, 0.3, edge));
          burns = 1.0 - smoothstep(0.0, 0.08, edge);
        }
        if (leaves > -0.5) {
          float edge = leaves - vWas.y - 0.5 * (rough - 0.5) - 0.25 * (noiseR(vWas * 31.0) - 0.5);
          if (edge > 0.0) discard;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.36, 0.07), smoothstep(-0.3, 0.0, edge));
        }
        if (wind > -0.5) {
          float edge = wind - vWas.y - 0.6 * (noiseR(vec3(vWas.x * 5.0, vWas.y * 22.0, vWas.z * 5.0)) - 0.5) - 0.2 * (noiseR(vWas * 34.0) - 0.5);
          if (edge > 0.0) discard;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.45, 1.0), smoothstep(-0.28, 0.0, edge));
          totalEmissiveRadiance += vec3(0.5, 0.32, 1.0) * smoothstep(-0.16, 0.0, edge);
        }
        if (ash > -0.5 && goes) {
          float edge = distance(vWas, seat) + 0.16 * (rough - 0.5) + 0.1 * (noiseR(vWas * 34.0) - 0.5) - ash;
          if (edge < 0.0) discard;
          diffuseColor.rgb *= 0.08 + 0.92 * smoothstep(0.03, 0.4, edge);
          burns = 1.0 - smoothstep(0.0, 0.09, edge);
        }`)
      .replace('#include <lights_physical_fragment>', `
        totalEmissiveRadiance += glow * burns * 1.6;
        if (frost > -0.5) {
          float ices = smoothstep(-0.04, 0.1, frost - vWas.y - 0.45 * (rough - 0.5));
          float grey = clamp(dot(diffuseColor.rgb + totalEmissiveRadiance, vec3(0.3, 0.59, 0.11)), 0.0, 1.0);
          float n = noiseR(vWas * 6.5 + 1.6 * noiseR(vWas * 13.0));
          float split = (1.0 - smoothstep(0.012, 0.05, abs(n - 0.5))) * cracks;
          vec3 ice = mix(vec3(0.3, 0.62, 0.9), vec3(0.93, 0.98, 1.0), clamp(sqrt(grey) * 0.7 + 0.45 * noiseR(vWas * 22.0), 0.0, 1.0));
          ice = mix(ice, vec3(0.03, 0.2, 0.5), split);
          diffuseColor.rgb = mix(diffuseColor.rgb, ice * 0.7, ices);
          totalEmissiveRadiance = mix(totalEmissiveRadiance, ice * 0.3, ices) + vec3(0.5, 0.8, 1.0) * 0.6 * smoothstep(0.12, 0.0, abs(frost - vWas.y - 0.45 * (rough - 0.5)));
          roughnessFactor = mix(roughnessFactor, 0.25, ices);
        }
        #include <lights_physical_fragment>`);
  };
  paint.customProgramCacheKey = () => `${base.customProgramCacheKey()} ruin`;
  return { paint, now, seat: extra.seat.value, maw: extra.maw.value, grain: extra.grain, glow: extra.glow.value, plane: extra.plane.value };
}

// ---------------------------------------------------------------- loose pieces

interface Piece {
  bone: THREE.Bone; key: string; start: THREE.Vector3; mid: THREE.Vector3; shape: THREE.Vector3[];
  go: THREE.Vector3; turn: THREE.Quaternion; axis: THREE.Vector3; spin: number; rest: THREE.Quaternion; bed: number; waits: number; landed: boolean; pull: number; /** Its size, 1 to begin with. */ wide: number;
}
/** The pieces are the bones of one more skin, so that they cost a single drawing. */
class Rubble {
  readonly mesh: THREE.SkinnedMesh;
  readonly pieces: Piece[] = [];

  /** `now` are the bones of the body, see pose(). */
  constructor(skin: THREE.SkinnedMesh, groups: Map<string, Side[]>, now: Float64Array, paint: THREE.Material) {
    const { uv } = skin.geometry.attributes;
    let count = 0;
    for (const sides of groups.values()) count += sides.length * 3;
    const which = new Uint32Array(count);
    let n = 0;
    for (const sides of groups.values()) for (const { corners: c } of sides) { which[n++] = c[0]; which[n++] = c[1]; which[n++] = c[2]; }
    const places = new Float32Array(count * 3);
    corners(skin.geometry, now, which, count, places);
    const [spots, maps, owners, weights] = [places.slice(), new Float32Array(count * 2), new (groups.size > 256 ? Uint16Array : Uint8Array)(count * 4), new Uint8Array(count * 4)];
    for (let i = 0; i < count; i++) { maps[i * 2] = uv.getX(which[i]); maps[i * 2 + 1] = uv.getY(which[i]); weights[i * 4] = 255; }
    const bones: THREE.Bone[] = [];
    let start = 0;
    for (const [key, sides] of groups) {
      const end = start + sides.length * 9;
      const [min, max] = [new THREE.Vector3(1e9, 1e9, 1e9), new THREE.Vector3(-1e9, -1e9, -1e9)];
      for (let i = start; i < end; i += 3) { spot.set(spots[i], spots[i + 1], spots[i + 2]); min.min(spot); max.max(spot); }
      const mid = min.clone().add(max).multiplyScalar(0.5);
      for (let i = start; i < end; i += 3) { spots[i] -= mid.x; spots[i + 1] -= mid.y; spots[i + 2] -= mid.z; owners[(i / 3) * 4] = bones.length; }
      const bone = new THREE.Bone();
      bones.push(bone);
      // A few of its corners are enough to tell how it lies.
      const many = sides.length * 3;
      const every = Math.ceil(many / (many > 300 ? 240 : 24)) * 3;
      const shape: THREE.Vector3[] = [];
      for (let i = start; i < end; i += every) shape.push(new THREE.Vector3().fromArray(spots, i));
      start = end;
      // It comes to lie on its broad side: across its longest line, and whatever is farthest from that.
      const long = shape.reduce((a, b) => (b.lengthSq() > a.lengthSq() ? b : a));
      way.set(0, 0, 0);
      for (const p of shape) if (from.crossVectors(long, p).lengthSq() > way.lengthSq()) way.copy(from);
      if (way.lengthSq() < 1e-12) way.set(0, 1, 0);
      if (way.normalize().y < 0) way.negate();
      const big = many > 1500;
      const rest = new THREE.Quaternion().setFromUnitVectors(way, big ? THREE.Object3D.DEFAULT_UP : spot.set(near(0.3), 1, near(0.3)).normalize()).premultiply(turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, big ? 0 : round()));
      this.pieces.push({ bone, key, start: mid.clone(), mid, shape, go: new THREE.Vector3(), turn: new THREE.Quaternion(), axis: new THREE.Vector3().randomDirection(), spin: 3 + 6 * Math.random(), rest, bed: 0, waits: 0, landed: false, pull: PULL, wide: 1 });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(spots, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(maps, 2));
    alsoPainted(skin.geometry, geo, which);
    geo.setAttribute('place', new THREE.BufferAttribute(places, 3));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(owners, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4, true));
    geo.setAttribute('normal', new THREE.BufferAttribute(facets(spots), 3));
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
      p.bone.matrixWorld.compose(p.mid, p.turn, size.setScalar(p.wide));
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

type Act = (r: Ruin, t: number, was: number) => void;
/** What happens to them, and if it isn't as LOOKS has it, which move goes with it, how fast, and how long it all takes. */
interface Ending { act?: Act; clip?: string; speed?: number; lies?: number }
const ENDINGS: Partial<Record<string, Ending>> = {
  sythar: { act: (r, t, was) => r.taken(t, was) },
  lyris: { act: (r, t, was) => r.forest(t, was) },
  zephon: { act: (r, t, was) => r.unplugged(t, was) },
  brannoc: { act: (r, t, was) => r.sky(t, was), clip: 'Taken', speed: 0.82, lies: 2.2 },
  vesper: { act: (r, t, was) => r.under(t, was), clip: 'Sink', speed: 2.1, lies: 2.2 },
  kiru: { act: (r, t, was) => r.wind(t, was), clip: 'Depart', lies: 2.6 },
  isolde: { act: (r, t, was) => r.frozen(t, was), clip: 'Freeze', lies: 2.2 },
  hookmaw: { act: (r, t, was) => r.digested(t, was), lies: 3.4 },
  fenra: { act: (r, t, was) => r.spirit(t, was), clip: 'Prowl', lies: 3 },
  bram: { act: (r, t, was) => r.brewed(t, was), lies: 2.9 },
  marrow: { act: (r, t, was) => r.unmasked(t, was), clip: 'Idle', lies: 3 },
  vorgath: { act: (r, t, was) => r.drunk(t, was), clip: 'Siphon', lies: 2.7 },
};
/** How someone ends, or null for no more than a move. */
export const endingOf = (who: string): Ending | null => ENDINGS[who] ?? null;

/** Long bones, a skull and the arch of some ribs, each around its own middle. Bones lie along x, and the skull looks along z. */
const makeRelics = () => {
  const [bone, dark] = [new THREE.MeshStandardMaterial({ color: 0xe9dcb8, flatShading: true, roughness: 0.85 }), new THREE.MeshStandardMaterial({ color: 0x2a2118, flatShading: true, roughness: 1 })];
  const add = (to: THREE.Group, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; o.raycast = () => {}; o.userData.own = true; to.add(o); return o; };
  const long = (size: number) => {
    const g = new THREE.Group();
    add(g, new THREE.CylinderGeometry(0.02, 0.024, size, 7).rotateZ(Math.PI / 2), bone);
    for (const s of [1, -1]) for (const k of [1, -1]) add(g, new THREE.IcosahedronGeometry(0.036, 1), bone, (s * size) / 2, 0, 0.022 * k);
    return g;
  };
  const skull = new THREE.Group();
  add(skull, new THREE.IcosahedronGeometry(0.125, 1).scale(0.9, 0.92, 1.08), bone, 0, 0.02, -0.02);
  add(skull, new THREE.BoxGeometry(0.13, 0.085, 0.1), bone, 0, -0.065, 0.07);
  for (const s of [1, -1]) {
    add(skull, new THREE.IcosahedronGeometry(0.036, 1).scale(1, 0.9, 0.7), dark, 0.047 * s, 0.012, 0.098);
    add(skull, new THREE.ConeGeometry(0.017, 0.09, 5), bone, 0.05 * s, -0.045, 0.125).rotation.x = 0.25; // his tusks
  }
  add(skull, new THREE.ConeGeometry(0.018, 0.034, 3), dark, 0, -0.026, 0.118);
  for (let i = -2; i <= 2; i++) add(skull, new THREE.BoxGeometry(0.004, 0.034, 0.01), dark, i * 0.018, -0.09, 0.118);
  const ribs = new THREE.Group();
  add(ribs, new THREE.CylinderGeometry(0.024, 0.024, 0.46, 6).rotateX(Math.PI / 2), bone, 0, 0.02, 0);
  for (let i = 0; i < 4; i++) for (const s of [1, -1]) {
    const r = 0.2 - 0.022 * Math.abs(i - 1);
    // Up from the spine and round, with a gap at the top.
    const m = add(ribs, new THREE.TorusGeometry(r, 0.0135, 5, 9, 2.35), bone, 0, r, 0.17 - i * 0.115);
    m.rotation.set(0, s > 0 ? 0 : Math.PI, 0);
    m.geometry.rotateZ(-Math.PI / 2);
  }
  return { skull, ribs, thigh: long(0.42), shin: long(0.36), arm: long(0.3) };
};
let made: ReturnType<typeof makeRelics> | null = null;
/** Copies of them, which share their shapes. Those stay for the next one who ends like this. */
const relics = () => {
  made ??= makeRelics();
  const copy = (g: THREE.Group) => { const c = g.clone(); c.traverse((o) => { o.raycast = () => {}; }); return c; };
  return { skull: copy(made.skull), ribs: copy(made.ribs), thigh: copy(made.thigh), shin: copy(made.shin), arm: copy(made.arm) };
};

export class Ruin {
  private live: ReturnType<typeof changing>;
  private dead: ReturnType<typeof changing>;
  private specks = new Swarm(700);
  private leaves = new Motes(leaf(), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, flatShading: true, roughness: 0.8 }), 420, true, [0.9, 1.1]);
  private plumes = new Motes(PLUME(), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, flatShading: true, roughness: 0.8 }), 200, true);
  private burn = stain(0x0b0f08, 0x9dff5a);
  /** Kept apart, because the board paints everything on a hidden warden like a ghost. */
  private scorch = this.burn.material;
  private rubble: Rubble | null = null;
  private whole: THREE.BufferGeometry;
  private part: THREE.BufferGeometry | null = null;
  private hand: ReturnType<typeof graspingHand> | null = null;
  private ending: Act | null = null;
  private t = 0;
  private ground = 0.19;
  private high: number;
  /** Where the lantern hangs, as the body sees it. */
  private hook = new THREE.Vector3();
  /** Both ends of the staff's shaft, as seen from its middle. */
  private shaft = [new THREE.Vector3(), new THREE.Vector3()];
  /** Places on the body as it was built, from low to high, that leaves and feathers come from. */
  private spots: number[] = [];
  private smoke = new Swarm(160, false, new THREE.IcosahedronGeometry(1, 1), 0.45);
  private streaks = new Swarm(700, true, new THREE.OctahedronGeometry(1, 0).scale(0.5, 3.2, 0.5));
  private flash = flare(0xffd08a, 1.1, 8);
  private ghost: Spirit | null = null;
  /** When his wolf reached the jungle. */
  private home = Infinity;
  private tear: ReturnType<typeof rift> | null = null;
  private bat: ReturnType<typeof batModel> | null = null;
  private relics: THREE.Group | null = null;
  /** Hookmaw's belly mouth: 1 is as wide as it goes, and -1 shut. */
  gapes = 0;

  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh, private base: THREE.Material) {
    this.whole = skin.geometry;
    this.high = body.position.y;
    this.live = changing(base);
    this.dead = changing(base);
    body.add(this.specks.mesh, this.leaves.mesh, this.plumes.mesh, this.burn, this.streaks.mesh, this.smoke.mesh, this.flash.mesh);
    for (const m of [this.leaves.mesh, this.plumes.mesh]) { m.castShadow = true; m.visible = false; }
  }

  start(ending: Act) {
    this.calm();
    this.ending = ending;
  }

  calm() {
    this.ending = null;
    this.t = 0;
    this.rubble?.dispose();
    this.rubble = null;
    if (this.part) dropBorrowed(this.part);
    this.part = null;
    this.skin.geometry = this.whole;
    this.skin.visible = true;
    if (this.skin.material === this.live.paint) this.skin.material = this.base;
    this.skin.castShadow = true;
    this.body.position.y = this.high;
    for (const w of [this.live, this.dead]) for (const k in PLAIN) w.now[k as keyof Look].value = PLAIN[k as keyof Look];
    for (const w of [this.live, this.dead]) { w.glow.setRGB(0.4, 1, 0.1); w.plane.set(0, 0, 0, 1); }
    this.body.position.z = 0;
    this.tear?.dispose();
    this.tear = null;
    this.relics?.removeFromParent();
    this.bat?.bat.removeFromParent();
    this.bat?.bat.traverse((m) => { if (m instanceof THREE.Mesh) { m.geometry.dispose(); m.material.dispose(); } });
    this.bat = this.relics = null;
    this.burn.visible = false;
    this.burn.position.z = 0;
    this.stains(0x0b0f08, 0x9dff5a);
    this.tints(0xffd08a);
    this.gapes = 0;
    this.ghost?.dispose();
    this.ghost = null;
    this.home = Infinity;
    this.flash.show(0);
    this.streaks.clear();
    this.smoke.clear();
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
    this.ground = ground;
    this.t += dt;
    if (this.skin.material !== this.live.paint && this.skin.visible) { study(this.skin); this.skin.material = this.live.paint; }
    this.body.updateWorldMatrix(true, true);
    this.ending(this, this.t, was);
    this.body.updateWorldMatrix(true, true);
    this.burn.position.y = (ground + 0.02 - this.body.getWorldPosition(spot).y) / this.unit;
    this.rubble?.move(dt);
    this.specks.move(dt);
    this.streaks.move(dt);
    this.smoke.move(dt);
    this.leaves.move(dt);
    this.plumes.move(dt);
  }

  private tints(color: number) { this.flash.mesh.material.uniforms.color.value.set(color); }
  private stains(core: number, rim: number) {
    const { uniforms } = this.scorch;
    uniforms.core.value.set(core);
    uniforms.rim.value.set(rim);
  }

  /** All of the model, also after it has come apart. */
  private get sides() { return study(this.skin, this.whole); }
  private get unit() { return this.body.getWorldScale(size).x; }
  /** A bone's place on the board. */
  private bone(name: string, out = new THREE.Vector3()) { return this.body.getObjectByName(name)!.getWorldPosition(out); }

  private pose() { return pose(this.body, this.skin); }

  /** The body comes apart where it is now. */
  private break(sort: Sort, each: (p: Piece) => void) {
    const groups = new Map<string, Side[]>();
    const stays: number[] = [];
    for (const side of this.sides) {
      const key = sort(side);
      if (key === null) stays.push(...side.corners);
      else if (key) { const g = groups.get(key); if (g) g.push(side); else groups.set(key, [side]); }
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
  private corner(i: number, now: Float64Array, out: THREE.Vector3) {
    corners(this.whole, now, [i], 1, one);
    return out.fromArray(one).applyMatrix4(this.body.matrixWorld);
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

  /** The middle of what hangs on a bone, as it was built, in the measure of `ash`. */
  private seat(wanted: (s: Side) => boolean, out: THREE.Vector3) {
    out.set(0, 0, 0);
    let n = 0;
    for (const s of this.sides) if (wanted(s)) { out.add(s.mid); n++; }
    return out.divideScalar(n || 1);
  }
  /** Places on the body, sorted by when it will be their turn, for `due`. */
  private line(count: number, when: (s: Side) => number, wanted?: (s: Side) => boolean) {
    const sides = wanted ? this.sides.filter(wanted) : this.sides;
    this.queue = Array.from({ length: count }, () => { const s = pick(sides); return { corner: s.corners[0], when: when(s) }; }).sort((a, b) => a.when - b.when);
  }
  private queue: Array<{ corner: number; when: number }> = [];
  /** Those whose turn has come by now, where they are on the board. */
  private due(now: number, each: (at: THREE.Vector3) => void) {
    if (!this.queue.length || this.queue[0].when > now) return;
    const mats = this.pose();
    while (this.queue.length && this.queue[0].when <= now) each(this.corner(this.queue.shift()!.corner, mats, new THREE.Vector3()));
  }
  /** How far below the body the board is, in the body's own size. */
  private get floor() { return (this.ground - this.body.getWorldPosition(spot).y) / this.unit; }

  // ---- Brannoc: the sky he wears goes out, and a tear in it opens behind him and takes him back

  sky(t: number, was: number) {
    const [OPENS, TAKES, GONE, SHUT] = [0.06, 0.58, 1.24, 1.54];
    const u = this.unit;
    if (!this.tear) { this.tear = rift(); this.body.add(this.tear.mesh); this.tints(0xa070ff); }
    const { mesh, now } = this.tear;
    // Its near end is at his heels, and from there it rises behind him.
    const tilt = 0.62;
    const long = 1.3;
    const k = clamp((t - TAKES) / (GONE - TAKES), 0, 1) ** 1.4;
    const goes = 1.25 * k;
    this.body.position.y = this.high - goes * Math.cos(tilt) * this.body.scale.y;
    this.body.position.z = -goes * Math.sin(tilt) * this.body.scale.z;
    const lift = (this.high - this.body.position.y) / this.body.scale.y;
    const ahead = -this.body.position.z / this.body.scale.z;
    mesh.position.set(0, 0.05 + Math.sin(tilt) * long * 0.84 + lift, -0.12 - Math.cos(tilt) * long * 0.84 + ahead);
    mesh.rotation.set(-Math.PI / 2 + tilt, 0, 0);
    mesh.scale.set(1.0, long, 1);
    now.open.value = smoothstep(t, OPENS, 0.42) * (1 - smoothstep(t, GONE, SHUT));
    now.time.value = t;
    mesh.visible = t > OPENS && t < SHUT;
    mesh.updateWorldMatrix(true, false);
    const n = way.set(0, 0, 1).transformDirection(mesh.matrixWorld);
    const mid = mesh.getWorldPosition(new THREE.Vector3());
    this.live.plane.set(n.x, n.y, n.z, -n.dot(mid));
    this.skin.visible = t < GONE;
    this.skin.castShadow = t < TAKES + 0.15;
    // The stars of his armor run ahead of him into it.
    if (was === 0) this.line(260, () => 0.12 + 0.6 * Math.random());
    const right = new THREE.Vector3(1, 0, 0).transformDirection(mesh.matrixWorld);
    this.due(t, (at) => {
      const { x, y, z } = at;
      const [a, r] = [round(), 0.3 * Math.sqrt(Math.random()) * u];
      const to = mid.clone().addScaledVector(right, Math.cos(a) * r).setY(mid.y + Math.sin(a) * r * 0.5);
      const up = (0.1 + 0.3 * Math.random()) * u;
      this.specks.send((q, out) => out.set(lerp(x, to.x, q * q), lerp(y, to.y, q * q) + up * 4 * q * (1 - q), lerp(z, to.z, q * q)), 0.35 + 0.3 * Math.random(), (0.012 + 0.014 * Math.random()) * u, pick(NIGHT));
    });
    // Air and dust go in after him.
    if (t > 0.3 && t < GONE) for (let i = this.streaks.take('in', 150, t - was); i > 0; i--) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar((0.7 + 0.7 * Math.random()) * u);
      if (v.dot(n) < 0) v.negate();
      this.streaks.send((q, out) => out.copy(mid).addScaledVector(v, 1 - q * q).setY(Math.max(this.ground, out.y)), 0.22 + 0.12 * Math.random(), 0.0085 * u, pick(NIGHT));
    }
    this.flash.mesh.position.copy(mesh.position);
    this.flash.show(t > GONE ? smoothstep(t, SHUT - 0.12, SHUT) * (1 - smoothstep(t, SHUT, SHUT + 0.28)) * 1.2 : 0);
    if (was < SHUT && t >= SHUT) this.burst(mid, 80, 0.6, NIGHT, 0.016, 0.05, 0.5);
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
    const paint = this.scorch.uniforms;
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

  // ---- Zephon: the lightning goes out, and nothing holds the armor up any more

  unplugged(t: number, was: number) {
    const GOES = 0.46;
    if (was >= GOES || t < GOES) return;
    const u = this.unit;
    const down = (this.ground - this.body.getWorldPosition(spot).y) / u;
    const mid = this.bone('chest').applyMatrix4(toBody.copy(this.body.matrixWorld).invert());
    // Stones, rims and spikes go with whatever they sit on.
    this.break(({ color, bone }) => (LIGHTNING.includes(color) ? '' : bone.startsWith('shard') ? `pad${bone.slice(-1)}` : bone), (p) => {
      p.bed = down;
      const light = p.key.startsWith('plate') ? 1.5 : p.key === 'chest' ? 0.35 : 1;
      p.go.copy(p.start).sub(mid).setY(0).normalize().multiplyScalar(p.key === 'chest' ? 0 : 0.55 + 0.5 * Math.random()).multiplyScalar(light);
      p.go.y = (p.key === 'head' ? 1.7 : 0.9) * light;
      p.spin = p.key === 'chest' ? 0.8 : 2 + 3 * Math.random();
    });
    this.burst(this.bone('chest'), 150, 1.1, VOLTS, 0.022, 0.12, 0.45);
    for (const name of ['tail1', 'tail3', 'lowerarml', 'lowerarmr', 'head']) this.burst(this.bone(name), 40, 0.7, VOLTS, 0.018, 0.1, 0.5);
  }

  // ---- Vesper: her shadow opens under her and swallows her, and the daggers she drops stay in the ground until they burst

  under(t: number, was: number) {
    const [LETS, PULLS, GONE, STUCK, BURSTS] = [0.05, 0.1, 0.5, 0.4, 1.05];
    const u = this.unit;
    if (was === 0) this.stains(0x07030d, 0x9340f0);
    if (was < LETS && t >= LETS) {
      const floor = this.floor;
      const held = ['glassl', 'glassr'].map((n) => [n, this.body.worldToLocal(this.bone(n))] as const);
      this.break(({ bone }) => (bone === 'glassl' || bone === 'glassr' ? bone : null), (p) => {
        p.waits = Infinity; // they are moved from here
        const hand = held.find(([n]) => n === p.key)![1].clone().sub(p.start);
        const tip = p.shape.reduce((a, b) => (b.distanceTo(hand) > a.distanceTo(hand) ? b : a));
        const side = p.key === 'glassl' ? 1 : -1;
        // Point first, a little aslant.
        p.rest.setFromUnitVectors(tip.clone().normalize(), way.set(-0.16 * side, -1, 0.12).normalize());
        p.go.set(0.42 * side, floor - 0.09, 0.2).sub(spot.copy(tip).applyQuaternion(p.rest));
      });
    }
    const k = clamp((t - PULLS) / (GONE - PULLS), 0, 1);
    this.body.position.y = this.high - 2.3 * k ** 1.5 * this.body.scale.y;
    this.skin.visible = k < 1;
    this.burn.visible = true;
    this.burn.scale.setScalar(0.72);
    const paint = this.scorch.uniforms;
    paint.wide.value = 0.95 * smoothstep(t, 0, 0.14) * (1 - smoothstep(t, GONE + 0.03, GONE + 0.3));
    paint.hot.value = 0.9 + 0.3 * Math.sin(t * 17);
    paint.shown.value = 1;
    const lift = (this.high - this.body.position.y) / this.body.scale.y;
    const here = this.body.getWorldPosition(new THREE.Vector3());
    here.y += lift * u;
    // Long fingers of it wind up around her and go down with her.
    const reach = smoothstep(t, 0.03, 0.2) * (1 - smoothstep(t, GONE - 0.1, GONE + 0.08));
    if (reach > 0) for (let n = this.specks.take('arms', 1700 * reach, t - was); n > 0; n--) {
      const [arm, s] = [Math.floor(Math.random() * 6), Math.random()];
      const a = arm * 1.05 + 0.6 * Math.sin(t * 5 + arm * 2) + s * (2.4 + 0.5 * Math.sin(arm * 5));
      const r = (0.5 - 0.3 * Math.sin(s * 2.6)) * u;
      const y = s * (1.05 + 0.3 * Math.sin(arm * 3.3)) * reach * (1 - 0.7 * k) * u;
      const [x, z] = [here.x + Math.cos(a) * r, here.z + Math.sin(a) * r];
      this.specks.send((q, out) => out.set(x, here.y + Math.max(0, y - 0.25 * u * q), z), 0.12, 0.05 * (1.1 - s) * u, pick(Math.random() < 0.12 ? GLASS : DUSK));
    }
    if (was < GONE && t >= GONE) this.burst(here, 90, 0.5, DUSK, 0.024, 0.06, 0.45);
    if (!this.rubble) return;
    this.rubble.mesh.position.y = lift;
    this.rubble.mesh.updateWorldMatrix(true, false);
    this.rubble.pieces.forEach((p, i) => {
      const [sticks, bursts] = [STUCK + i * 0.07, BURSTS + i * 0.09];
      const q = clamp((t - LETS) / (sticks - LETS), 0, 1);
      p.mid.lerpVectors(p.start, p.go, q).setY(lerp(p.start.y, p.go.y, q * q) + 0.5 * q * (1 - q));
      p.turn.identity().slerp(p.rest, smoothstep(q, 0, 0.8));
      const since = t - sticks;
      if (since > 0) p.turn.premultiply(turn.setFromAxisAngle(AHEAD, 0.16 * Math.sin(since * 48) * Math.exp(-since * 8)));
      // It strains for a moment before it goes.
      const strain = smoothstep(t, bursts - 0.22, bursts);
      p.mid.x += 0.008 * strain * Math.sin(t * 160);
      const at = p.mid.clone().applyMatrix4(this.rubble!.mesh.matrixWorld);
      if (was < sticks && t >= sticks) this.burst(at.clone().setY(this.ground), 14, 0.22, GLASS, 0.01, 0.02, 0.3);
      if (was < bursts && t >= bursts) {
        this.burst(at, 40, 0.5, GLASS, 0.014, 0.05, 0.4);
        for (let n = 0; n < 60; n++) {
          const from = pick(p.shape).clone().applyQuaternion(p.turn).multiplyScalar(u).add(at);
          const v = from.clone().sub(at).setY(0).normalize().add(new THREE.Vector3(near(0.8), 0, near(0.8))).multiplyScalar((0.2 + 0.6 * Math.random()) * u).setY((0.3 + 0.9 * Math.random()) * u);
          this.streaks.send((k2, out) => out.set(from.x + v.x * k2, Math.max(this.ground + 0.02 * u, from.y + v.y * k2 - 1.5 * u * k2 * k2), from.z + v.z * k2), 0.4 + 0.3 * Math.random(), (0.02 + 0.024 * Math.random()) * u, pick(SHARDS));
        }
      }
      if (t >= bursts) p.mid.y = -50;
    });
  }

  // ---- Kiru: the wind he fought with carries him off

  wind(t: number, was: number) {
    const [GOES, GONE] = [0.56, 1.3];
    const front = (at: number) => (at < GOES ? -1 : lerp(-0.3, 2.45, ((at - GOES) / (GONE - GOES)) ** 1.15));
    this.live.now.wind.value = front(t);
    if (t > (GOES + GONE) / 2) this.skin.castShadow = false;
    const u = this.unit;
    const { place, position } = this.whole.attributes;
    if (was < GOES && t >= GOES) {
      this.spots = Array.from({ length: 900 }, () => Math.floor(Math.random() * position.count));
      this.spots.sort((a, b) => place.getY(a) - place.getY(b));
    }
    // It comes from behind him, winds once round and goes on to the side.
    const here = this.body.getWorldPosition(new THREE.Vector3());
    if (t > 0.3 && t < GONE) for (let n = this.streaks.take('air', 190, t - was); n > 0; n--) {
      const [a, r, y, turn] = [round(), (0.3 + 0.25 * Math.random()) * u, (0.05 + 1.5 * Math.random()) * u, 2.4 + Math.random()];
      this.streaks.send((k, out) => out.set(here.x + Math.cos(a - turn * k) * r - 0.5 * u * k * k, here.y + y + 0.35 * u * k, here.z + Math.sin(a - turn * k) * r), 0.35 + 0.25 * Math.random(), 0.011 * u, pick(WIND));
    }
    if (t >= GOES && this.spots.length) {
      const mats = this.pose();
      while (this.spots.length && (place.getY(this.spots[0]) < front(t) + 0.05 || t > GONE)) {
        this.corner(this.spots.shift()!, mats, spot);
        const [x, y, z, far, up, turn, side] = [spot.x, spot.y, spot.z, (1.1 + 1.2 * Math.random()) * u, (0.25 + 0.75 * Math.random()) * u, round(), 0.14 * u];
        const go = (k: number, out: THREE.Vector3) => out.set(x - far * k * k + side * Math.sin(turn + 5 * k) * k, y + up * k, z + side * Math.cos(turn + 5 * k) * k - 0.25 * far * k);
        const lasts = 0.7 + 0.7 * Math.random();
        if (Math.random() < 0.55) this.streaks.send(go, lasts, (0.01 + 0.008 * Math.random()) * u, pick(WIND));
        else this.specks.send(go, lasts, (0.014 + 0.016 * Math.random()) * u, pick(Math.random() < 0.5 ? DUSK : WIND));
      }
    }
    if (t > GONE + 0.05) this.skin.visible = false;
  }

  // ---- Isolde: her own cold climbs up her, and she breaks

  frozen(t: number, was: number) {
    const [CLIMBS, STIFF, BREAKS] = [0.02, 0.5, 0.88];
    const u = this.unit;
    const front = lerp(-0.3, 3.1, clamp((t - CLIMBS) / (STIFF - CLIMBS), 0, 1));
    for (const w of [this.live, this.dead]) { w.now.frost.value = front; w.now.cracks.value = smoothstep(t, STIFF, BREAKS); }
    if (was === 0) this.stains(0xbfe8ff, 0xffffff);
    this.burn.visible = true;
    this.burn.scale.setScalar(0.95);
    const paint = this.scorch.uniforms;
    paint.wide.value = 0.75 * smoothstep(t, 0, 0.3) + 0.15 * smoothstep(t, BREAKS, BREAKS + 0.2);
    paint.hot.value = 0.8;
    paint.shown.value = 0.55 * (1 - smoothstep(t, BREAKS + 0.3, BREAKS + 0.9));
    if (t < STIFF) for (let n = this.specks.take('rime', 230, t - was); n > 0; n--) {
      this.body.getWorldPosition(way);
      const [a, r, y] = [round(), (0.16 + 0.2 * Math.random()) * u, (front * 0.95 + near(0.1)) * u];
      const [x, z] = [way.x + Math.cos(a) * r, way.z + Math.sin(a) * r];
      const high = way.y + Math.max(0.03 * u, y);
      this.specks.send((k, out) => out.set(x, high - 0.12 * u * k * k, z), 0.3 + 0.3 * Math.random(), (0.01 + 0.014 * Math.random()) * u, pick(ICE));
    }
    if (was < BREAKS && t >= BREAKS) {
      const mats = this.pose();
      const floor = this.floor;
      const cell = (p: THREE.Vector3, wide: number) => `${Math.round(p.x / wide)} ${Math.round(p.y / wide)} ${Math.round(p.z / wide)}`;
      this.break(({ mid }) => cell(mid, 0.1), (p) => {
        // It bursts from the middle outwards.
        const out = 2.2 + 2.6 * Math.random();
        p.bed = floor;
        p.go.set(p.start.x * out * 2 + near(1.1), 0.4 + 2.4 * Math.random(), p.start.z * out * 2 + near(1.1));
        p.spin *= 1.8;
        p.wide = 0.95;
      });
      const sides = this.sides;
      for (let n = 0; n < 260; n++) this.burst(this.corner(pick(sides).corners[0], mats, new THREE.Vector3()), 1, 0.7, ICE, 0.022, 0.02, 0.5);
    }
    // Each bit is gone before it can come to rest.
    const since = t - BREAKS;
    this.rubble?.pieces.forEach((p, i) => { const ends = 0.2 + 0.34 * ((i * 0.618) % 1); p.wide = 0.95 * (1 - smoothstep(since, ends * 0.35, ends)); if (since > ends) { p.waits = Infinity; p.mid.y = -50; } });
    if (this.rubble && since > 0.05) this.rubble.mesh.castShadow = false;
  }

  // ---- Hookmaw: flat on his back, his belly belches once more, and what comes up eats him

  digested(t: number, was: number) {
    const [LANDS, BELCH, EATS, EATEN] = [0.7, 0.8, 0.9, 1.6];
    const u = this.unit;
    const opens = smoothstep(t, LANDS - 0.1, BELCH) * (1 - 0.45 * smoothstep(t, 1.1, 1.5));
    this.gapes = lerp(0.2, 1.35, opens) + 0.12 * Math.sin(t * 38) * opens;
    if (was === 0) { this.stains(0x25300c, 0xa8f040); this.seat((s) => s.bone === 'lipl' || s.bone === 'lipr', this.live.seat); }
    const lips = this.bone('lipl', new THREE.Vector3()).lerp(this.bone('lipr', spot), 0.5);
    if (t > BELCH && t < EATEN) {
      // A column of it that falls back over him.
      for (let n = this.specks.take('belch', t < 1.15 ? 620 : 130, t - was); n > 0; n--) {
        const [a, r, up] = [round(), (0.08 + 0.55 * Math.random() ** 1.5) * u, (0.45 + 0.75 * Math.random()) * u * (t < 1.15 ? 1 : 0.4)];
        const { x, y, z } = lips;
        this.specks.send((k, out) => out.set(x + Math.cos(a) * r * k, Math.max(this.ground + 0.02 * u, y + 4 * up * k * (1 - k) - 0.3 * u * k * k), z + Math.sin(a) * r * k), 0.45 + 0.3 * Math.random(), (0.014 + 0.026 * Math.random()) * u, pick(BILE));
      }
    }
    if (was < EATS && t >= EATS) {
      const floor = this.floor;
      // Hook, chain and cleaver outlast him.
      this.break(({ bone, color }) => (bone === 'hook' || bone === 'chain' || bone === 'handslotl' ? 'hook' : bone === 'handslotr' && color !== 31 ? 'cleaver' : null), (p) => { p.bed = floor; p.go.set(0, 0.1, 0); p.spin = 0.4; });
      this.line(420, (s) => s.mid.distanceTo(this.live.seat));
      this.lay(floor);
    }
    const front = lerp(0, 1.55, clamp((t - EATS) / (EATEN - EATS), 0, 1) ** 0.85);
    if (t >= EATS) this.live.now.ash.value = front;
    if (t > EATS) this.due(front + 0.03, ({ x, y, z }) => {
      const [a, r, up] = [round(), 0.12 * Math.random() * u, (0.06 + 0.2 * Math.random()) * u];
      this.specks.send((k, out) => out.set(x + Math.cos(a) * r * k, Math.max(this.ground + 0.02 * u, y + 4 * up * k * (1 - k) - 0.2 * u * k), z + Math.sin(a) * r * k), 0.3 + 0.3 * Math.random(), (0.014 + 0.018 * Math.random()) * u, pick(BILE));
    });
    if (t > EATEN) this.skin.visible = false;
    if (t > EATS + 0.3) this.skin.castShadow = false;
    // It soaks into the ground around what is left.
    const paint = this.scorch.uniforms;
    this.burn.visible = t > EATS;
    this.burn.position.z = -0.75;
    this.burn.scale.setScalar(1.05);
    paint.wide.value = 0.85 * smoothstep(t, EATS, EATEN);
    paint.hot.value = 1.1 * (1 - smoothstep(t, EATEN, 2.4));
    paint.shown.value = 0.8 * (1 - smoothstep(t, 2.6, 3.3));
  }

  /** His bones, where the flesh is that hides them. */
  private lay(floor: number) {
    const { skull, ribs, thigh, shin, arm } = relics();
    const at = (name: string) => this.body.worldToLocal(this.bone(name, new THREE.Vector3()));
    const group = (this.relics = new THREE.Group());
    group.add(skull, ribs, thigh, shin, arm);
    const [head, chest, hips] = [at('head'), at('chest'), at('hips')];
    const up = way.copy(chest).sub(hips).setY(0).normalize();
    const yaw = Math.atan2(up.x, up.z);
    // On its side, as heads roll.
    skull.position.set(head.x, floor + 0.125, head.z).addScaledVector(up, 0.12);
    skull.rotation.set(-0.7, yaw + Math.PI + 0.5, 0.55, 'YXZ');
    ribs.position.set(chest.x, floor + 0.02, chest.z);
    ribs.rotation.set(0, yaw, 0.12);
    const put = (g: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, off: number) => { g.position.lerpVectors(a, b, 0.5).setY(floor + 0.035); g.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x) + off; };
    put(thigh, at('upperlegl'), at('lowerlegl'), 0.25);
    put(shin, at('upperlegr'), at('lowerlegr'), -0.5);
    put(arm, at('upperarmr'), at('lowerarmr'), 0.35);
    this.body.add(group);
  }

  // ---- Fenra: he goes down on all fours, and by the time his paws touch the ground he is the wolf of green leaves. It runs off to the nearest jungle

  spirit(t: number, was: number) {
    const [TURNS, TURNED, GONE] = [0.14, 0.5, 2.55];
    const u = this.unit;
    // Lower down a little later, so that he is on all fours before the leaves have reached his back.
    const front = lerp(-0.25, 2.5, clamp((t - TURNS) / (TURNED - TURNS), 0, 1));
    if (t >= TURNS) this.live.now.leaves.value = front;
    if (was < TURNS && t >= TURNS) {
      const to = jungleFrom(this.body.getWorldPosition(spot));
      this.ghost = new Spirit(this.body.worldToLocal(new THREE.Vector3(to.x, spot.y, to.z)));
      this.body.add(this.ghost.root);
      this.line(330, (s) => s.mid.y);
    }
    if (t >= TURNS) this.due(front + 0.05, (at) => {
      const here = this.body.getWorldPosition(spot);
      way.copy(at).sub(here).setY(0).normalize().multiplyScalar(0.25 + 0.3 * Math.random()).setY(0.25 + 0.5 * Math.random()).multiplyScalar(u);
      this.leaves.toss(at, way, 0.5 + 0.5 * Math.random(), (0.05 + 0.05 * Math.random()) * u, SPRING, 0.06 * u);
    });
    if (t > TURNED) this.skin.visible = false;
    if (!this.ghost) return;
    // Once it is there it goes up in leaves, or on the way if that is far.
    if (this.ghost.arrived) this.home = Math.min(this.home, t);
    const gone = Math.min(GONE, this.home + 0.5);
    this.ghost.move(t - was, u, smoothstep(t, gone - 0.5, gone));
    this.ghost.root.visible = t < gone;
  }

  // ---- Bram: the flask on his hip goes off as he tips over, and the fire has him before he can lie down

  brewed(t: number, was: number) {
    const [POPS, BURNT] = [0.2, 1.15];
    const u = this.unit;
    if (was === 0) { this.stains(0x14100d, 0xff7a1a); this.live.glow.setRGB(1, 0.42, 0.06); this.seat((s) => s.bone === 'flk', this.live.seat); }
    const flask = this.bone('flk', new THREE.Vector3());
    if (was < POPS && t >= POPS) {
      const floor = this.floor;
      this.break(({ bone }) => (bone === 'handslotr' || bone === 'barr' ? 'gun' : bone === 'flk' ? '' : null), (p) => { p.bed = floor; p.go.set(-0.5, 0.9, 0.7); p.axis.set(1, 0, 0.2).normalize(); p.spin = -1.4; });
      this.line(620, (s) => s.mid.distanceTo(this.live.seat));
      this.flash.mesh.position.copy(this.body.worldToLocal(flask.clone()));
      this.burst(flask, 130, 0.75, FLAME, 0.034, 0.05, 0.35);
      for (let i = 0; i < 26; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar((0.3 + 0.7 * Math.random()) * u); this.streaks.send((k, out) => out.copy(flask).addScaledVector(v, 1 - (1 - k) ** 2).setY(Math.max(this.ground, out.y - 0.5 * u * k * k)), 0.3 + 0.2 * Math.random(), 0.013 * u, pick(FLAME)); }
    }
    this.flash.show(t >= POPS ? 1.2 * (1 - smoothstep(t, POPS, POPS + 0.22)) : 0);
    const front = lerp(0.02, 1.5, clamp((t - POPS) / (BURNT - POPS), 0, 1));
    if (t >= POPS) this.live.now.ash.value = front;
    this.due(t >= POPS ? front + 0.06 : -1, ({ x, y, z }) => {
      for (let i = 0; i < 2; i++) {
        const [a, sway, up] = [round(), (0.03 + 0.07 * Math.random()) * u, (0.2 + 0.4 * Math.random()) * u];
        this.specks.send((k, out) => out.set(x + Math.sin(a + k * 6) * sway * k, y + up * k, z + Math.cos(a + k * 5) * sway * k), 0.28 + 0.3 * Math.random(), (0.022 + 0.03 * Math.random()) * u, pick(FLAME));
      }
      if (Math.random() < 0.16) { const [a, r, up] = [round(), 0.16 * u, (0.6 + 0.6 * Math.random()) * u]; this.smoke.send((k, out) => out.set(x + Math.cos(a + 2 * k) * r * k, y + 0.15 * u + up * k, z + Math.sin(a + 2 * k) * r * k), 0.8 + 0.6 * Math.random(), (0.03 + 0.04 * Math.random()) * u, pick(SMOKE)); }
    });
    if (t > BURNT) this.skin.visible = false;
    if (t > 0.65) this.skin.castShadow = false;
    // A patch of soot with a few last flames.
    const paint = this.scorch.uniforms;
    this.burn.visible = t > 0.5;
    this.burn.position.z = -0.45;
    this.burn.scale.setScalar(0.85);
    paint.wide.value = 0.85 * smoothstep(t, 0.5, BURNT);
    paint.hot.value = 1.3 * (1 - smoothstep(t, BURNT, 1.9));
    paint.shown.value = 0.85 * (1 - smoothstep(t, 2.3, 2.85));
    if (t > 0.8 && t < 2) for (let n = this.specks.take('embers', 70 * (2 - t), t - was); n > 0; n--) {
      const [a, r, up] = [round(), 0.55 * Math.sqrt(Math.random()), (0.1 + 0.25 * Math.random()) * u];
      const at = this.body.localToWorld(new THREE.Vector3(Math.cos(a) * r, 0, -0.45 + Math.sin(a) * r)).setY(this.ground);
      this.specks.send((k, out) => out.copy(at).setY(at.y + up * k), 0.25 + 0.25 * Math.random(), (0.016 + 0.018 * Math.random()) * u, pick(FLAME));
    }
  }

  // ---- Old Marrow: his body goes up in the purple light of his skulls. Mask, beads and feathers drop, and the staff stands among them

  unmasked(t: number, was: number) {
    const [GOES, DROPS, GONE] = [0.06, 0.42, 0.62];
    const u = this.unit;
    const { live } = this;
    if (was === 0) {
      live.glow.setRGB(0.85, 0.4, 1);
      live.now.flesh.value = 1;
      live.seat.set(0, 0, 0);
      this.line(520, (s) => s.mid.length(), (s) => FLESH.includes(s.color));
    }
    const front = lerp(0, 2.1, clamp((t - GOES) / (GONE - GOES), 0, 1));
    if (t > GOES) live.now.ash.value = front;
    // All of it gathers over his head, where the ghost comes together.
    const over = this.bone('head', new THREE.Vector3());
    if (t > GOES) this.due(front + 0.04, ({ x, y, z }) => {
      const [a, r, side] = [round(), 0.16 * Math.random() * u, (0.25 + 0.3 * Math.random()) * u];
      const to = new THREE.Vector3(over.x + Math.cos(a) * r, over.y + (0.35 + 0.4 * Math.random()) * u, over.z + Math.sin(a) * r);
      this.specks.send((k, out) => { const o = k * k * (3 - 2 * k); const s = Math.sin(k * Math.PI) * side; out.set(lerp(x, to.x, o) + Math.cos(a + 5 * k) * s, lerp(y, to.y, o), lerp(z, to.z, o) + Math.sin(a + 5 * k) * s); }, 0.45 + 0.35 * Math.random(), (0.014 + 0.02 * Math.random()) * u, pick(SOUL));
    });
    if (was < DROPS && t >= DROPS) {
      const floor = this.floor;
      const STAFF = ['staff', 'skull', 'jaw'];
      this.break(({ color, bone }) => {
        if (STAFF.includes(bone)) return 'staff';
        if (FLESH.includes(color)) return null;
        // Claws and such go with the flesh.
        if (/^(hand|foot|toes)/.test(bone)) return '';
        return bone.startsWith('loin') || bone.startsWith('tails') ? 'hips' : bone === 'spine' ? 'chest' : bone;
      }, (p) => {
        p.bed = floor;
        if (p.key === 'staff' || p.key === 'flame') { p.waits = Infinity; return; }
        const light = p.key === 'head' ? 1 : 0.6;
        // They make room for the staff.
        p.go.copy(p.start).setY(0).add(spot.set(near(0.25), 0, p.key === 'head' ? 0.5 : near(0.25))).normalize().multiplyScalar((p.key === 'hips' ? 0.5 : 1.1) * light);
        p.go.y = 0.2;
        p.spin = p.key === 'hips' || p.key === 'chest' ? 0.7 : 2.5;
        // The mask lies on its back and looks at the sky.
        if (p.key === 'head') p.rest.setFromEuler(new THREE.Euler(-0.95, 0.4, 0.15));
      });
      const chest = this.bone('chest', new THREE.Vector3());
      for (let i = 0; i < 22; i++) this.plumes.toss(chest.clone().add(spot.set(near(0.25), near(0.2), near(0.25)).multiplyScalar(u)), way.set(near(0.4), 0.1 + 0.5 * Math.random(), near(0.4)).multiplyScalar(u), 0.9 + 0.8 * Math.random(), (0.09 + 0.07 * Math.random()) * u, RAGS, 0.08 * u);
    }
    if (t > GONE) this.skin.visible = false;
    if (!this.rubble) return;
    // The staff slides to the middle, stands up straight and sinks its end into the ground.
    const staff = this.rubble.pieces.find((p) => p.key === 'staff')!;
    const flame = this.rubble.pieces.find((p) => p.key === 'flame');
    if (was < DROPS) {
      const foot = staff.shape.reduce((a, b) => (b.y < a.y ? b : a));
      const grip = staff.shape.filter((c) => c.y > foot.y + 0.7 && c.y < foot.y + 1.3);
      const up = grip.reduce((sum, c) => sum.add(c), new THREE.Vector3()).divideScalar(grip.length || 1).sub(foot).normalize();
      staff.rest.setFromUnitVectors(up, THREE.Object3D.DEFAULT_UP);
      staff.go.set(0, staff.bed - 0.05, -0.08).sub(spot.copy(foot).applyQuaternion(staff.rest));
      if (flame) flame.go.copy(flame.start).sub(staff.start);
    }
    const k = smoothstep(t, DROPS, DROPS + 0.3);
    staff.turn.identity().slerp(staff.rest, k);
    const since = t - DROPS - 0.3;
    if (since > 0) staff.turn.premultiply(turn.setFromAxisAngle(AHEAD, 0.05 * Math.sin(since * 34) * Math.exp(-since * 6)));
    staff.mid.lerpVectors(staff.start, staff.go, k);
    if (flame) {
      flame.mid.copy(flame.go).applyQuaternion(staff.turn).add(staff.mid);
      flame.turn.copy(staff.turn);
      flame.wide = 1 - smoothstep(t, 1.7, 2.2);
    }
  }

  // ---- Vorgath: his cane drinks him to the last drop, bursts, and a bat flies out of it

  drunk(t: number, was: number) {
    const [DRAWS, DRAWN, BURSTS, GONE] = [0.32, 0.86, 1.06, 2.65];
    const u = this.unit;
    const stone = this.body.localToWorld(this.jewel.clone());
    if (was === 0) { this.live.glow.setRGB(1, 0.08, 0.1); this.tints(0xff2030); }
    if (was < DRAWS && t >= DRAWS) {
      this.break(({ bone }) => (bone === 'staff' ? 'staff' : null), (p) => { p.waits = Infinity; });
      const sides = this.sides.filter((s) => s.bone === 'staff' && s.color === RUBY);
      const mats = this.pose();
      this.jewel.set(0, 0, 0);
      for (const s of sides) this.jewel.addScaledVector(this.corner(s.corners[0], mats, new THREE.Vector3()), 1 / sides.length);
      this.body.worldToLocal(this.jewel);
      this.drinks = Array.from({ length: 700 }, () => pick(this.sides).corners[0]);
      return;
    }
    if (t < DRAWS || !this.rubble) return;
    this.skin.updateWorldMatrix(true, false);
    const scale = this.skin.getWorldScale(size).x;
    this.live.maw.copy(this.skin.worldToLocal(stone.clone()));
    this.live.grain.value = u / scale;
    const held = (at: number) => lerp(1.95, 0, clamp((at - DRAWS) / (DRAWN - DRAWS), 0, 1) ** 0.8);
    this.live.now.draws.value = held(t);
    this.skin.visible = t < DRAWN;
    this.skin.castShadow = t < DRAWS + 0.3;
    // Whatever the edge has just reached runs into the stone as blood.
    if (t < DRAWN) {
      const mats = this.pose();
      for (let n = this.specks.take('drinks', 620, t - was); n > 0; n--) {
        for (let tries = 0; tries < 12; tries++) {
          const at = this.corner(pick(this.drinks), mats, new THREE.Vector3());
          const far = at.distanceTo(stone) / u;
          if (Math.abs(far - held(t)) > 0.16) continue;
          const [a, side] = [round(), 0.14 * u];
          this.specks.send((k, out) => { const s = Math.sin(k * Math.PI) * side; out.lerpVectors(at, stone, k * k).add(spot.set(Math.cos(a + 4 * k) * s, Math.sin(a + 4 * k) * s, Math.sin(a) * s)); }, 0.16 + 0.2 * Math.random(), (0.012 + 0.018 * Math.random()) * u, pick(BLOOD));
          break;
        }
      }
    }
    // The cane hangs in the air, shakes harder and harder and glows.
    const [cane] = this.rubble.pieces;
    const strain = smoothstep(t, DRAWS, BURSTS);
    cane.turn.setFromAxisAngle(AHEAD, 0.13 * strain ** 2 * Math.sin(t * 75));
    cane.mid.copy(cane.start).add(spot.set(0.015 * Math.sin(t * 131), 0.12 * strain, 0));
    this.rubble.mesh.visible = t < BURSTS;
    this.flash.mesh.position.copy(this.jewel).add(spot.set(0, 0.12 * strain, 0));
    this.flash.show(t < BURSTS ? 0.7 * strain ** 1.5 : 1.3 * (1 - smoothstep(t, BURSTS, BURSTS + 0.2)));
    if (was < BURSTS && t >= BURSTS) {
      this.rubble.mesh.updateWorldMatrix(true, false);
      const along = cane.shape.map((c) => c.clone().applyQuaternion(cane.turn).add(cane.mid).applyMatrix4(this.rubble!.mesh.matrixWorld));
      for (let i = 0; i < 170; i++) this.burst(pick(along), 1, 0.55, BLOOD, 0.024, 0.02, 0.45);
      for (let i = 0; i < 50; i++) { const at = pick(along); const v = new THREE.Vector3().randomDirection().multiplyScalar((0.3 + 0.6 * Math.random()) * u); this.streaks.send((k, out) => out.copy(at).addScaledVector(v, 1 - (1 - k) ** 2).setY(Math.max(this.ground, out.y - 0.6 * u * k * k)), 0.3 + 0.25 * Math.random(), 0.014 * u, pick(DARKWOOD)); }
      this.bat = batModel();
      this.bat.bat.traverse((o) => { o.userData.own = true; });
      this.body.add(this.bat.bat);
    }
    if (!this.bat) return;
    // It shakes off the last drops, then beats its way up and off over his shoulder.
    const since = t - BURSTS;
    const { bat, wings } = this.bat;
    const path = (s: number, out: THREE.Vector3) => { const go = smoothstep(s, 0.25, 0.9) * Math.max(0, s - 0.25); const a = -2.2 * smoothstep(s, 0.2, 1.1); return out.copy(this.jewel).add(from.set(-Math.sin(a) * 1.5 * go, 0.1 + 0.25 * Math.sin(Math.min(1, s * 3) * Math.PI) + 1.25 * go * go, Math.cos(a) * 1.7 * go)); };
    path(since + 0.03, way).sub(path(since, spot));
    bat.position.copy(spot);
    if (way.x * way.x + way.z * way.z > 1e-7) bat.rotation.set(-Math.atan2(way.y, Math.hypot(way.x, way.z)) * 0.6, Math.atan2(way.x, way.z), -0.35 * smoothstep(since, 0.2, 0.5) * (1 - smoothstep(since, 0.9, 1.2)), 'YXZ');
    bat.scale.setScalar(0.34 * smoothstep(since, 0, 0.14) * (1 + 0.25 * Math.exp(-since * 6)) * (1 - smoothstep(t, GONE - 0.35, GONE)));
    bat.visible = t < GONE;
    const beat = t * 23;
    wings.forEach(({ inner, outer }, i) => { const side = i ? -1 : 1; inner.rotation.z = side * (0.15 + 0.75 * Math.sin(beat)); outer.rotation.z = side * (-0.15 + 0.75 * Math.sin(beat - 0.9)); });
    if (t < GONE - 0.3) { const at = this.body.localToWorld(bat.position.clone()); for (let n = this.specks.take('drips', 70, t - was); n > 0; n--) { const [a, r] = [round(), 0.1 * u]; const { x, y, z } = at; this.specks.send((k, out) => out.set(x + Math.cos(a) * r, y - 0.45 * u * k * k, z + Math.sin(a) * r), 0.35 + 0.2 * Math.random(), 0.012 * u, pick(BLOOD)); } }
  }
  /** Where the stone of his cane was when he began to go, as the body sees it. */
  private jewel = new THREE.Vector3();
  private drinks: number[] = [];

  dispose() {
    this.calm();
    this.streaks.dispose();
    this.smoke.dispose();
    this.flash.dispose();
    for (const w of [this.live, this.dead]) w.paint.dispose();
    this.specks.dispose();
    this.leaves.dispose();
    this.plumes.dispose();
    this.burn.geometry.dispose();
    this.scorch.dispose();
  }
}

// Ellewyn herself: a dandelion that loses its seeds and grows new ones, flowers that open in her hair, and the ground that takes her back.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BLOOMS, FLOATER, GREENS, PETALS, SPROUTED, bloom } from './grove';
import { Motes } from './seraph';
import { hues, pick, Swarm } from './swarm';

const { clamp, smoothstep } = THREE.MathUtils;
/** Each of these can go on its own. */
export const BUDS = {
  /** The dandelion always loses a few seeds, and many during R. */ seeds: true,
  /** Flowers open in her hair while E heals. */ hair: true,
  /** She sinks into the ground, which closes over her, and flowers come up there. The move for it is `falls` in LOOKS, and how long they stay `lies`. */ returns: true,
};
/** How much of the dandelion is left after R, and how much of it grows back in a second. */
const [SPARSE, REGROWS] = [0.22, 0.13];
/** When R's sweep starts to shake the seeds off, and when it is done. */
const [SHAKES, SHAKEN] = [0.25, 0.95];
/** Seconds that E heals. */
const HEALS = 4;
/** Seconds into her fall: when she starts to sink and when she is gone, and when the flowers close again. */
const [SINKS, GONE, CLOSES] = [0.12, 0.8, 2.1];
/** When the loose earth lies flat again. */
const SETTLES = [2.55, 3];
/** How far down she goes, in the model's own size. */
const DEEP = 2.75;

const WHITE = [new THREE.Color(0xffffff)];
const spot = new THREE.Vector3();
const at = new THREE.Vector3();
const size = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Where the balls of the dandelion are, as the bone at its middle sees them, and where flowers can sit in her hair, as the head sees it. */
interface Places { puffs: Array<{ at: THREE.Vector3; turn: number }>; hair: THREE.Vector3[] }
const known = new WeakMap<THREE.BufferGeometry, Places>();
function study(skin: THREE.SkinnedMesh): Places {
  const geo = skin.geometry;
  const old = known.get(geo);
  if (old) return old;
  const { position, uv, skinIndex } = geo.attributes;
  const bones = skin.skeleton.bones;
  const [flower, head] = ['bloom', 'head'].map((n) => bones.findIndex((b) => b.name === n));
  const seenBy = (bone: number) => skin.skeleton.boneInverses[bone].clone().multiply(skin.bindMatrix);
  const [toFlower, toHead] = [seenBy(flower), seenBy(head)];
  const column = (i: number) => Math.floor(uv.getX(i) * 32) + 32 * Math.floor(uv.getY(i) * 4);
  const PUFFS = [120, 121, 89]; // puff, puffL and petal in the color chart
  const THISTLE = [123, 124];

  // Corners in the same place belong to the same ball, and so do the corners of a side.
  const spots = new Map<string, number>();
  const root: number[] = [];
  const find = (i: number): number => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  const spotOf = new Map<number, number>();
  for (let i = 0; i < position.count; i++) {
    if (skinIndex.getX(i) !== flower || !PUFFS.includes(column(i))) continue;
    const key = [position.getX(i), position.getY(i), position.getZ(i)].map((v) => v.toFixed(5)).join();
    if (!spots.has(key)) { spots.set(key, root.length); root.push(root.length); }
    spotOf.set(i, spots.get(key)!);
  }
  const corners = geo.index ? geo.index.count : position.count;
  const corner = (t: number) => (geo.index ? geo.index.getX(t) : t);
  for (let t = 0; t < corners; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => spotOf.get(corner(t + k)));
    if (a === undefined || b === undefined || c === undefined) continue;
    root[find(b)] = find(a);
    root[find(c)] = find(a);
  }
  const balls = new Map<number, number[]>();
  for (const [i, s] of spotOf) balls.set(find(s), [...(balls.get(find(s)) ?? []), i]);
  // Each ball has its turn to come off: the last to go are spread evenly over the head.
  const puff = new Float32Array(position.count * 4).fill(0);
  const puffs = [...balls.values()].map((ball, n) => {
    const middle = ball.reduce((sum, i) => sum.add(spot.fromBufferAttribute(position, i)), new THREE.Vector3()).divideScalar(ball.length);
    const turn = 0.06 + 0.94 * ((Math.sin(n * 127.1 + 3) * 43758.5) - Math.floor(Math.sin(n * 127.1 + 3) * 43758.5));
    for (const i of ball) puff.set([middle.x, middle.y, middle.z, turn], i * 4);
    return { at: middle.clone().applyMatrix4(toFlower), turn };
  });
  // The thin stalk of each ball goes with it, back into the middle.
  const core = new THREE.Vector3().applyMatrix4(toFlower.clone().invert());
  for (let i = 0; i < position.count; i++) {
    if (skinIndex.getX(i) !== flower || column(i) !== 122) continue;
    const arm = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(toFlower);
    puff.set([core.x, core.y, core.z, puffs.reduce((best, p) => (p.at.angleTo(arm) < best.at.angleTo(arm) ? p : best)).turn], i * 4);
  }
  geo.setAttribute('puff', new THREE.BufferAttribute(puff, 4));

  // Flowers sit between the spikes, well apart, on the front, the sides and the top.
  const hair: THREE.Vector3[] = [];
  const tips: THREE.Vector3[] = [];
  for (let i = 0; i < position.count; i++) if (skinIndex.getX(i) === head && THISTLE.includes(column(i))) tips.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(toHead));
  const middle = new THREE.Vector3(0, 0.17, -0.02);
  for (const [turn, high] of [[-0.75, 0.42], [0.3, 0.62], [0.95, 0.3], [-0.2, 1.05], [-1.7, 0.45], [1.75, 0.55], [2.7, 0.7], [-2.6, 0.5], [0.8, 1.1]]) {
    const way = new THREE.Vector3(Math.sin(turn) * Math.cos(high), Math.sin(high), Math.cos(turn) * Math.cos(high));
    // As far out as the hair reaches that way, less the loose ends.
    const far = Math.max(...tips.map((p) => { const arm = spot.copy(p).sub(middle); return arm.angleTo(way) < 0.3 ? arm.dot(way) : 0; }), 0.1);
    hair.push(middle.clone().addScaledVector(way, Math.max(0.12, far * 0.86)));
  }
  const places = { puffs, hair };
  known.set(geo, places);
  return places;
}

/** Shrinks away each ball whose turn is past `full`. */
const thinned = (shader: { vertexShader: string; uniforms: Record<string, unknown> }, full: { value: number }) => {
  shader.uniforms.full = full;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 puff;\nuniform float full;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nif (puff.w > 0.0) transformed = mix(puff.xyz, transformed, smoothstep(puff.w - 0.06, puff.w, full));');
};

const FLOWERS = BLOOMS.map((c) => mergeGeometries(bloom(c).map((p) => { p.deleteAttribute('normal'); p.computeVertexNormals(); return p; })));

const SOIL = [0x4a2f1c, 0x5a3a22, 0x3c2515, 0x684429].map((c) => new THREE.Color(c));
const chance = (n: number) => { const v = Math.sin(n * 91.7 + 4.1) * 43758.5; return v - Math.floor(v); };

/** Freshly turned earth: it breaks open around her, a rim is pushed up as she goes down, and then it closes over her. */
class Earth {
  readonly group = new THREE.Group();
  private ground: THREE.Mesh;
  /** For each corner: how high it is while the hole is open, and once it has closed. */
  private heights: Array<[number, number]> = [];
  private clods: Array<{ m: THREE.Mesh; from: number; way: number; near: number; far: number; size: number; hop: number }> = [];

  constructor() {
    const AROUND = 15;
    const RINGS = [0, 0.26, 0.5, 0.72, 0.93];
    // Open, the middle is low and the rim high. Closed, it is one low heap.
    const OPEN = [0.012, 0.02, 0.1, 0.085, -0.03];
    const CLOSED = [0.12, 0.11, 0.085, 0.05, -0.03];
    const corner = (ring: number, k: number) => {
      const n = ring === 0 ? 0 : ring * 40 + (k % AROUND);
      const a = ((k % AROUND) + (ring % 2) * 0.5) / AROUND * Math.PI * 2;
      const r = RINGS[ring] * (1 + (ring === 4 ? 0.34 : 0.14) * (chance(n) - 0.5));
      const rough = ring === 4 ? 0 : (chance(n + 7) - 0.5) * 0.05;
      return { x: Math.cos(a) * r, z: Math.sin(a) * r, open: OPEN[ring] + (ring < 2 ? 0 : rough), closed: CLOSED[ring] + rough };
    };
    const spots: number[] = [];
    const tints: number[] = [];
    const face = (...three: Array<ReturnType<typeof corner>>) => {
      const out = Math.hypot(three[0].x + three[1].x + three[2].x, three[0].z + three[1].z + three[2].z) / 3;
      const tint = SOIL[Math.floor(chance(spots.length) * SOIL.length)].clone().multiplyScalar(0.72 + 0.4 * Math.min(1, out / 0.6));
      for (const c of three) { spots.push(c.x, c.open, c.z); tints.push(tint.r, tint.g, tint.b); this.heights.push([c.open, c.closed]); }
    };
    for (let ring = 1; ring < RINGS.length; ring++) for (let k = 0; k < AROUND; k++) {
      const [a, b] = [corner(ring, k), corner(ring, k + 1)];
      if (ring === 1) { face(corner(0, 0), b, a); continue; }
      const [c, d] = [corner(ring - 1, k), corner(ring - 1, k + 1)];
      // Every other ring is turned by half a step, so the sides lean the other way.
      if (ring % 2) { face(c, d, a); face(d, b, a); } else { face(c, d, b); face(c, b, a); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(tints, 3));
    geo.computeVertexNormals();
    this.ground = new THREE.Mesh(geo, GREENS);
    this.ground.receiveShadow = true;
    this.group.add(this.ground);
    for (let i = 0; i < 22; i++) {
      const m = new THREE.Mesh(CLODS[i % CLODS.length], GREENS);
      m.castShadow = true;
      this.clods.push({ m, from: 0.08 + 0.5 * chance(i), way: i * 2.39996 + chance(i + 30), near: 0.3, far: 0.5 + 0.55 * chance(i + 60), size: 0.035 + 0.04 * chance(i + 90), hop: 0.18 + 0.25 * chance(i + 120) });
      this.group.add(m);
    }
    this.group.traverse((o) => { o.userData.own = true; o.raycast = () => {}; });
  }

  /** How high the closed heap is, so that flowers stand on it and not in it. */
  static top(r: number) { return 0.1 * (1 - smoothstep(r, 0.25, 0.95)); }

  move(t: number) {
    const breaks = smoothstep(t, 0.02, 0.28);
    const closes = smoothstep(t, GONE - 0.3, GONE + 0.12);
    const flat = smoothstep(t, SETTLES[0], SETTLES[1]);
    const { position } = this.ground.geometry.attributes;
    this.heights.forEach(([open, closed], i) => position.setY(i, open + (closed - open) * closes));
    position.needsUpdate = true;
    this.ground.scale.set(Math.max(0.01, 0.35 + 0.65 * breaks), Math.max(0.01, breaks * (1 - flat)), Math.max(0.01, 0.35 + 0.65 * breaks));
    this.ground.position.y = -0.035 * flat;
    for (const c of this.clods) {
      const go = clamp((t - c.from) / 0.34, 0, 1);
      const r = c.near + (c.far - c.near) * go;
      c.m.visible = go > 0 && flat < 1;
      c.m.position.set(Math.cos(c.way) * r, Earth.top(r) * closes + c.hop * 4 * go * (1 - go) + c.size * 0.3 - 0.1 * flat, Math.sin(c.way) * r);
      c.m.rotation.set(go * 5 + c.way, c.way * 2, go * 3);
      c.m.scale.setScalar(c.size);
    }
  }

  dispose() { this.ground.geometry.dispose(); }
}
const CLODS = SOIL.map((c, i) => {
  const geo = new THREE.DodecahedronGeometry(1, 0).scale(1, 0.75, 0.85 + 0.1 * i);
  const n = geo.attributes.position.count;
  geo.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
  return geo;
});

const FLUFF = hues(0xffffff, 0xffe2f2, 0xffb0da, 0xff8cc8);
export class Dryad {
  private places: Places;
  private full = { value: 1 };
  private paint: THREE.Material;
  private seeds: Motes;
  private fluff = new Swarm(260);
  private hair: THREE.Mesh[];
  private patch = new THREE.Group();
  private earth = new Earth();
  private beds: Array<{ m: THREE.Mesh; from: number; size: number; beat: number }> = [];
  private flower: THREE.Object3D;
  private spell: string | null = null;
  private since = 0;
  private open = 0;
  private fallen = 0;
  private high: number;

  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh, private base: THREE.Material) {
    this.places = study(skin);
    this.high = body.position.y;
    this.paint = base.clone();
    this.paint.onBeforeCompile = (shader, renderer) => { base.onBeforeCompile(shader, renderer); thinned(shader, this.full); };
    this.paint.customProgramCacheKey = () => `${base.customProgramCacheKey()} thinned`;
    const shadow = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    shadow.onBeforeCompile = (shader) => thinned(shader, this.full);
    skin.customDepthMaterial = shadow;
    this.flower = body.getObjectByName('bloom')!;
    // They hang under their little umbrella and sway.
    this.seeds = new Motes(FLOATER.clone(), PETALS.clone(), 130, true, [0.1, 0.35]);
    this.seeds.lands = (p) => this.puff(p);
    const head = body.getObjectByName('head')!;
    this.hair = this.places.hair.map((p, i) => {
      const m = new THREE.Mesh(FLOWERS[i % FLOWERS.length], GREENS);
      m.position.copy(p);
      m.quaternion.setFromUnitVectors(UP, spot.copy(p).sub(at.set(0, 0.17, -0.02)).normalize());
      m.visible = false;
      head.add(m);
      return m;
    });
    for (let i = 0; i < 19; i++) {
      const [a, r] = [i * 2.39996, 0.72 * Math.sqrt((i + 0.3) / 19)];
      const m = new THREE.Mesh(SPROUTED[i % SPROUTED.length], GREENS);
      m.position.set(Math.cos(a) * r, Earth.top(r) - 0.01, Math.sin(a) * r);
      m.rotation.y = i * 1.7;
      this.patch.add(m);
      this.beds.push({ m, from: 0.3 + 0.45 * (r / 0.72) + 0.12 * Math.random(), size: 0.16 + 0.08 * Math.random(), beat: Math.random() * 6 });
    }
    this.patch.visible = false;
    this.patch.add(this.earth.group);
    body.add(this.seeds.mesh, this.fluff.mesh, this.patch);
    for (const m of [...this.hair, ...this.beds.map((b) => b.m)]) { m.userData.own = true; m.castShadow = true; m.raycast = () => {}; }
    this.move(0, false);
  }

  /** `anew` fills the dandelion up first, for a view that repeats the spell at once. */
  cast(slot: string, anew = false) { this.spell = slot; this.since = 0; if (anew) this.full.value = 1; }

  /** Whole again, and no spell under way. */
  calm() {
    this.spell = null;
    this.open = 0;
    this.full.value = 1;
    this.fallen = 0;
    this.body.position.y = this.high;
    this.patch.visible = false;
  }

  /** Call each frame after the moves. */
  move(dt: number, down: boolean) {
    // The studio gives everyone plain paint now and then.
    if (this.skin.material === this.base) this.skin.material = this.paint;
    this.since += dt;
    this.fallen = down ? this.fallen + dt : 0;
    const unit = this.body.getWorldScale(size).x;
    const returns = down && BUDS.returns;
    const before = this.full.value;
    if (BUDS.seeds && !down) {
      const t = this.since;
      if (this.spell === 'r' && t < SHAKEN) this.full.value = Math.min(before, 1 - (1 - SPARSE) * clamp((t - SHAKES) / (SHAKEN - SHAKES), 0, 1));
      else this.full.value = Math.min(1, before + REGROWS * dt);
      for (let n = this.seeds.take('loose', 1.1, dt); n > 0; n--) this.loosen(this.places.puffs[Math.floor(Math.random() * this.places.puffs.length)].at, unit, 0.12);
    }
    // The last of them fly up as she goes.
    if (returns) this.full.value = Math.min(before, 1 - smoothstep(this.fallen, 0.05, 0.5));
    if (BUDS.seeds || returns) for (const p of this.places.puffs) if (p.turn <= before && p.turn > this.full.value) this.loosen(p.at, unit, returns ? 0.5 : 0.75, returns ? 0.55 : 0.2);

    const heals = BUDS.hair && this.spell === 'e' && this.since < HEALS && !down;
    this.open = clamp(this.open + (heals ? dt / 0.7 : -dt / 0.8), 0, 1);
    this.hair.forEach((m, i) => {
      // One after the other, each a little too far at first.
      const k = clamp(this.open * 1.9 - (i / this.hair.length) * 0.9, 0, 1);
      m.visible = k > 0;
      m.scale.setScalar(Math.max(0.001, 0.105 * k * (1 + 0.35 * Math.sin(k * Math.PI))));
    });

    if (returns) this.sink();
    this.seeds.move(dt);
    this.fluff.move(dt);
  }

  /** A seed that reaches the ground bursts into fluff. */
  private puff(from: THREE.Vector3) {
    const unit = this.body.getWorldScale(size).x;
    const { x, y, z } = from;
    for (let i = 0; i < 13; i++) {
      const [a, out, up] = [i * 2.39996, (0.08 + 0.13 * Math.random()) * unit, (0.07 + 0.13 * Math.random()) * unit];
      this.fluff.send((k, at) => { const o = 1 - (1 - k) ** 2.2; at.set(x + Math.cos(a) * out * o, y + 0.02 * unit + up * o - 0.05 * unit * k * k, z + Math.sin(a) * out * o); }, 0.45 + 0.35 * Math.random(), (0.011 + 0.009 * Math.random()) * unit, pick(FLUFF));
    }
  }

  private loosen(from: THREE.Vector3, unit: number, speed: number, lift = 0) {
    this.flower.updateWorldMatrix(true, false);
    this.flower.localToWorld(at.copy(from));
    this.flower.getWorldPosition(spot);
    spot.sub(at).negate().normalize().multiplyScalar(speed * unit * (0.6 + 0.6 * Math.random()));
    // Down to the ground, wherever that takes it, unless it flies up as she goes.
    spot.y = lift ? spot.y * 0.4 + (lift - 0.07) * unit : -(0.3 + 0.2 * Math.random()) * unit;
    this.seeds.toss(at, spot, lift ? 1.3 + 0.9 * Math.random() : 12, (0.036 + 0.014 * Math.random()) * unit, WHITE, 0.09 * unit);
  }

  private sink() {
    const t = this.fallen;
    const share = clamp((t - SINKS) / (GONE - SINKS), 0, 1);
    const deep = DEEP * share * share * (3 - 2 * share);
    this.body.position.y = this.high - deep * this.body.scale.y;
    this.patch.visible = true;
    this.patch.position.y = deep; // the ground stays where it is
    this.earth.move(t);
    for (const b of this.beds) {
      const up = clamp((t - b.from) / 0.3, 0, 1) * (1 - smoothstep(t, CLOSES + b.from * 0.5, CLOSES + b.from * 0.5 + 0.35));
      b.m.scale.setScalar(Math.max(0.001, b.size * up * (1 + 0.3 * Math.sin(up * Math.PI))));
      b.m.rotation.x = Math.sin(t * 2.4 + b.beat) * 0.1;
    }
  }

  dispose() {
    this.paint.dispose();
    this.skin.customDepthMaterial?.dispose();
    this.seeds.dispose();
    this.earth.dispose();
  }
}

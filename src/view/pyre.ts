// Ignara: hair that sheds flames when she casts, seams that glow slowly like breathing coals, and a fire that goes out and leaves her armor in a heap of embers.
import * as THREE from 'three';
import { alsoPainted } from './handpaint';
import { Motes } from './seraph';
import { corners, pose as bonesOf } from './skin';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
/** Each of these can go on its own. */
export const SPARKS = {
  /** Her hair sheds little flames during a spell. */ hair: true,
  /** The cracks in her armor slowly brighten and dim. */ seams: true,
  /** Her fire goes out and the armor drops. The move for it is `falls` in LOOKS, and how long she lies there `lies`. */ gutters: true,
};
/** Seconds that one breath of the seams takes. */
const BREATH = 3;
/** Seconds into the fall: when the fire starts to go out at the feet, when the last of the hair is gone, and when the coals go dark. */
const [STARTS, ENDS, COLD] = [0.06, 0.42, 2.5];
/** How far up her fire reaches, in the model's own size. */
const TOP = 2.75;
/** How fast loose armor falls, in the model's own size. */
const PULL = 24;

const HOT = [0xfff0b0, 0xffc23a, 0xff7a1a, 0xe0320c].map((c) => new THREE.Color(c));
const ASHES = [0xff7a1a, 0xe0320c, 0x8a1c08].map((c) => new THREE.Color(c));

const spot = new THREE.Vector3();
const at = new THREE.Vector3();
const way = new THREE.Vector3();
const turn = new THREE.Quaternion();
const pose = new THREE.Matrix4();
const turned = new THREE.Matrix4();
const size = new THREE.Vector3();
const hue = new THREE.Color();

// ---------------------------------------------------------------- the shape

/** Columns of the color chart, all in its last row: her fire, and the glowing cracks. */
const FIRE = [6, 7, 8, 9];
const LAVA = 12;
/** A part of the armor that falls as one: its corners, as numbers in the armor's own shape. */
interface Part { corners: number[]; head: boolean }
interface Armor { shape: THREE.BufferGeometry; /** For each corner, the same corner of the whole body. */ from: number[]; parts: Part[]; /** Where her hair ends in points, as the head bone sees it. */ tips: THREE.Vector3[] }
const armors = new WeakMap<THREE.BufferGeometry, Armor>();

/** Finds the armor on her, where her hair ends, and marks the body's shape with how near to a glowing crack each spot is. */
function study(skin: THREE.SkinnedMesh): Armor {
  const geo = skin.geometry;
  const old = armors.get(geo);
  if (old) return old;
  const { position, uv, skinIndex, skinWeight } = geo.attributes;
  const count = position.count;
  const corner = (i: number) => (geo.index ? geo.index.getX(i) : i);
  const corners = geo.index ? geo.index.count : count;
  const color = (i: number) => (Math.floor(uv.getY(i) * 4) === 3 ? Math.floor(uv.getX(i) * 32) : -1);
  const boneOf = (i: number) => {
    let best = 0;
    for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
    return skinIndex.getComponent(i, best);
  };
  // The model may be stored at another size, so everything is measured from the head bone.
  const head = skin.skeleton.bones.findIndex((b) => b.name === 'head');
  const toHead = skin.skeleton.boneInverses[head].clone().multiply(skin.bindMatrix);
  const places = Array.from({ length: count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(toHead));

  // Hair: whatever burns on the head. Its points are what is far from the scalp.
  const scalp = new THREE.Vector3(0, 0.12, -0.02);
  const tips = places.filter((p, i) => boneOf(i) === head && FIRE.includes(color(i)) && p.distanceTo(scalp) > 0.3);

  // Heat: armor close to a crack takes on some of its glow.
  const cracks = places.filter((_, i) => color(i) === LAVA);
  const heat = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    if (FIRE.includes(color(i)) || color(i) === LAVA) continue;
    let near = 1;
    for (const c of cracks) near = Math.min(near, c.distanceToSquared(places[i]));
    heat[i] = 1 - smoothstep(Math.sqrt(near), 0.004, 0.04);
  }
  geo.setAttribute('heat', new THREE.BufferAttribute(heat, 1));

  // Pieces that touch are one. Corners in the same place are the same spot.
  const spots = new Map<string, number>();
  const spotOf = places.map((p) => {
    const key = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;
    if (!spots.has(key)) spots.set(key, spots.size);
    return spots.get(key)!;
  });
  const root = Array.from({ length: spots.size }, (_, i) => i);
  const find = (i: number): number => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  const sides: number[][] = [];
  for (let t = 0; t < corners; t += 3) {
    const side = [corner(t), corner(t + 1), corner(t + 2)];
    if (FIRE.includes(color(side[0]))) continue;
    sides.push(side);
    root[find(spotOf[side[1]])] = find(spotOf[side[0]]);
    root[find(spotOf[side[2]])] = find(spotOf[side[0]]);
  }
  const groups = new Map<number, number[][]>();
  for (const side of sides) {
    // The mask, the horns and the brows stay together.
    const key = boneOf(side[0]) === head ? -1 : find(spotOf[side[0]]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(side);
  }
  // A crack goes with the plate it is in.
  const isCrack = (g: number[][]) => color(g[0][0]) === LAVA;
  const plates = [...groups.values()].filter((g) => !isCrack(g));
  for (const g of groups.values()) {
    if (!isCrack(g)) continue;
    const mid = places[g[Math.floor(g.length / 2)][0]];
    const gap = (p: number[][]) => Math.min(...p.map(([a]) => places[a].distanceToSquared(mid)));
    plates.reduce((best, p) => (gap(p) < gap(best) ? p : best)).push(...g);
  }

  const from: number[] = [];
  const own = new Map<number, number>();
  const index: number[] = [];
  const parts = plates.map((g): Part => {
    const mine = new Set<number>();
    for (const side of g) for (const i of side) {
      if (!own.has(i)) { own.set(i, from.length); from.push(i); }
      index.push(own.get(i)!);
      mine.add(own.get(i)!);
    }
    return { corners: [...mine], head: boneOf(g[0][0]) === head };
  });
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(from.flatMap((i) => [uv.getX(i), uv.getY(i)]), 2));
  alsoPainted(geo, shape, from);
  shape.setIndex(index);
  const armor = { shape, from, parts, tips };
  armors.set(geo, armor);
  return armor;
}

// ---------------------------------------------------------------- paint

const NOISE = /* glsl */ `
  float hashP(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noiseP(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hashP(i), hashP(i + vec3(1, 0, 0)), f.x), mix(hashP(i + vec3(0, 1, 0)), hashP(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hashP(i + vec3(0, 0, 1)), hashP(i + vec3(1, 0, 1)), f.x), mix(hashP(i + vec3(0, 1, 1)), hashP(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }`;
const COLUMN = 'float column = vMapUv.y >= 0.75 ? floor(vMapUv.x * 32.0) : -1.0;\nfloat burning = step(6.0, column) * step(column, 9.0);';

/** Her own paint. Of her fire, what is below `gone` is out. When `bare`, only the fire is drawn, because the armor is a shape of its own by then. */
function burning(base: THREE.Material) {
  const paint = base.clone();
  const glow = { beat: { value: 0 }, flare: { value: 0 }, breath: { value: 1 }, seams: { value: 0 }, gone: { value: -1e6 }, unit: { value: 1 }, bare: { value: 0 } };
  paint.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    Object.assign(shader.uniforms, glow);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float heat;\nvarying float vHeat;\nvarying vec3 vPlace;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeat = heat;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvPlace = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float flare;\nuniform float beat;\nuniform float breath;\nuniform float seams;\nuniform float gone;\nuniform float unit;\nuniform float bare;\nvarying float vHeat;\nvarying vec3 vPlace;\n${NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        ${COLUMN}
        if (bare > 0.5 && burning < 0.5) discard;
        // The edge of what is left is ragged, and licks upward.
        float left = (vPlace.y - gone) / unit - 0.34 * noiseP(vPlace / unit * vec3(11.0, 6.0, 11.0) - vec3(0.0, beat * 5.0, 0.0));
        if (left < 0.0) discard;
        float dying = burning * (1.0 - smoothstep(0.0, 0.5, left));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.02, 0.0), dying * 0.85);
        if (column == ${LAVA}.0) diffuseColor.rgb *= mix(1.0, 0.06 + 0.94 * breath, seams);`)
      .replace('#include <lights_physical_fragment>', `
        if (column == ${LAVA}.0) totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(1.0, 0.36, 0.05) * (0.03 + 1.7 * breath + 0.5 * flare), seams);
        totalEmissiveRadiance += vec3(1.0, 0.2, 0.015) * vHeat * seams * (0.4 * breath * breath) * (1.0 - burning);
        totalEmissiveRadiance *= 1.0 - 0.8 * dying;
        totalEmissiveRadiance += vec3(1.0, 0.3, 0.03) * burning * (1.0 - smoothstep(0.0, 0.07, left));
        #include <lights_physical_fragment>`)
      // With nobody of her side left to see it, the place goes gray. A fire still shows.
      .replace('texture2D(seenMap, vBoard).r', 'max(texture2D(seenMap, vBoard).r, bare * burning)');
  };
  paint.customProgramCacheKey = () => `${base.customProgramCacheKey()} pyre`;
  return { paint, glow };
}

/** The empty armor: its cracks cool down, and the coals below shine on it. */
function charred(base: THREE.Material) {
  const paint = base.clone() as THREE.MeshStandardMaterial;
  paint.flatShading = true;
  const glow = { beat: { value: 0 }, warm: { value: 1 }, coals: { value: 0 }, floor: { value: 0 }, unit: { value: 1 } };
  paint.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    Object.assign(shader.uniforms, glow);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlace;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvPlace = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float beat;\nuniform float warm;\nuniform float coals;\nuniform float floor_;\nuniform float unit;\nvarying vec3 vPlace;\n${NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        ${COLUMN}
        if (column == ${LAVA}.0) diffuseColor.rgb *= 0.12 + 0.88 * warm;`)
      .replace('#include <lights_physical_fragment>', `
        totalEmissiveRadiance *= warm;
        float low = 1.0 - smoothstep(0.0, 0.3, (vPlace.y - floor_) / unit);
        float ember = low * coals * smoothstep(0.25, 0.85, noiseP(vPlace / unit * 13.0 + vec3(0.0, beat * 1.2, 0.0)));
        totalEmissiveRadiance += vec3(1.0, 0.24, 0.02) * ember * 0.6;
        #include <lights_physical_fragment>`)
      .replace('texture2D(seenMap, vBoard).r', 'max(texture2D(seenMap, vBoard).r, 0.75)');
  };
  // `floor` is a word of the shader language.
  const compile = paint.onBeforeCompile;
  paint.onBeforeCompile = (shader, renderer) => { compile(shader, renderer); shader.uniforms.floor_ = glow.floor; delete shader.uniforms.floor; };
  paint.customProgramCacheKey = () => `${base.customProgramCacheKey()} charred`;
  return { paint, glow };
}

// ---------------------------------------------------------------- the heap

/** One loose piece on its way down, in the body's own space. */
interface Loose {
  part: Part; high: number; free: boolean; down: boolean;
  mid: THREE.Vector3; go: THREE.Vector3; turn: THREE.Quaternion; axis: THREE.Vector3; spin: number;
  /** How it comes to lie, and how high up on the heap. */
  rest: THREE.Quaternion; bed: number;
}
const COALS = 90;

/** Her armor once the fire has left it. Everything is measured in the body's own space, where the ground is at 0. */
class Heap {
  readonly root = new THREE.Group();
  private shape: THREE.BufferGeometry;
  private spots: THREE.BufferAttribute;
  private offsets: Float32Array;
  /** Where all of it would be on the body. */
  private stand: Float32Array | null = null;
  private loose: Loose[];
  private coals: THREE.InstancedMesh;
  private beds: Array<{ at: THREE.Vector3; size: number; wide: number; phase: number; turn: THREE.Quaternion }>;

  constructor(private armor: Armor, paint: THREE.Material) {
    this.shape = armor.shape.clone();
    this.spots = new THREE.BufferAttribute(new Float32Array(armor.from.length * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.shape.setAttribute('position', this.spots);
    // Facets are shaded from the shape itself, but the paint still asks for these.
    this.shape.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(armor.from.length * 3).fill(0.577), 3));
    this.offsets = new Float32Array(armor.from.length * 3);
    this.loose = armor.parts.map((part) => ({
      part, high: 0, free: false, down: false, mid: new THREE.Vector3(), go: new THREE.Vector3(), turn: new THREE.Quaternion(), axis: new THREE.Vector3().randomDirection(), spin: 0, rest: new THREE.Quaternion(), bed: 0,
    }));
    const mesh = new THREE.Mesh(this.shape, paint);
    mesh.castShadow = mesh.receiveShadow = true;
    this.coals = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ toneMapped: false }), COALS);
    this.beds = Array.from({ length: COALS }, () => {
      const [a, r] = [Math.random() * Math.PI * 2, 0.62 * Math.random() ** 0.7];
      return { at: new THREE.Vector3(Math.cos(a) * r, 0.02 + 0.07 * (1 - r / 0.62), Math.sin(a) * r), size: (0.012 + 0.026 * Math.random() ** 2) * (1.3 - r), wide: 0.8 + 1.1 * Math.random(), phase: Math.random() * 6.3, turn: new THREE.Quaternion().random() };
    });
    for (let i = 0; i < COALS; i++) this.coals.setColorAt(i, HOT[0]);
    for (const m of [mesh, this.coals]) { m.frustumCulled = false; m.raycast = () => {}; m.userData.own = true; this.root.add(m); }
  }

  /** `front` is how high the fire has gone out by now, `share` how much of the coals can be seen, `light` how bright they are. */
  move(dt: number, body: THREE.Object3D, skin: THREE.SkinnedMesh, front: number, share: number, light: number, beat: number) {
    const spots = this.spots.array as Float32Array;
    let now: Float64Array | null = null;
    for (const l of this.loose) {
      const { part } = l;
      if (!l.free) {
        l.mid.set(0, 0, 0);
        if (!now) corners(skin.geometry, (now = bonesOf(body, skin)), this.armor.from, this.armor.from.length, (this.stand ??= new Float32Array(spots.length)));
        for (const i of part.corners) {
          const [o, from] = [i * 3, this.stand!];
          l.mid.x += spots[o] = from[o]; l.mid.y += spots[o + 1] = from[o + 1]; l.mid.z += spots[o + 2] = from[o + 2];
        }
        l.mid.divideScalar(part.corners.length);
        l.high = l.mid.y;
        // The mask hangs there a moment longer, until the hair is out too.
        if (front > (part.head ? TOP - 0.5 : l.high + 0.12)) this.release(l);
        continue;
      }
      l.go.y -= PULL * dt;
      l.mid.addScaledVector(l.go, dt);
      if (l.down) l.turn.slerp(l.rest, 1 - Math.exp(-dt * 11));
      else l.turn.premultiply(turn.setFromAxisAngle(l.axis, l.spin * dt));
      const [t0, t1, t2, , t4, t5, t6, , t8, t9, t10] = turned.makeRotationFromQuaternion(l.turn).elements;
      const { offsets } = this;
      let low = Infinity;
      for (const i of part.corners) {
        const o = i * 3;
        const [x, y, z] = [offsets[o], offsets[o + 1], offsets[o + 2]];
        const high = t1 * x + t5 * y + t9 * z;
        if (high < low) low = high;
        spots[o] = t0 * x + t4 * y + t8 * z + l.mid.x; spots[o + 1] = high + l.mid.y; spots[o + 2] = t2 * x + t6 * y + t10 * z + l.mid.z;
      }
      const under = l.bed - (l.mid.y + low);
      if (under <= 0) continue;
      // It bounces once, and slides to a stop.
      l.mid.y += under;
      for (const i of part.corners) spots[i * 3 + 1] += under;
      l.go.set(l.go.x * 0.45, l.down || l.go.y > -1 ? 0 : -l.go.y * 0.22, l.go.z * 0.45);
      l.down = true;
    }
    this.spots.needsUpdate = true;

    this.beds.forEach((b, i) => {
      const s = b.size * smoothstep(share, b.at.length() * 0.9, b.at.length() * 0.9 + 0.4);
      this.coals.setMatrixAt(i, pose.compose(b.at, b.turn, size.set(Math.max(s, 1e-4) * b.wide, Math.max(s, 1e-4) * 0.75, Math.max(s, 1e-4))));
      // Each coal glows and dims in its own time.
      const k = clamp(light * (0.62 + 0.38 * Math.sin(b.phase + beat * 2.6)), 0, 1);
      hue.setRGB(0.045, 0.02, 0.018).lerp(k > 0.6 ? HOT[2] : HOT[3], k).lerp(HOT[1], Math.max(0, k - 0.75) * 2);
      this.coals.setColorAt(i, hue);
    });
    this.coals.instanceMatrix.needsUpdate = true;
    this.coals.instanceColor!.needsUpdate = true;
  }

  private release(l: Loose) {
    const spots = this.spots.array as Float32Array;
    l.free = true;
    const [min, max] = [new THREE.Vector3(9, 9, 9), new THREE.Vector3(-9, -9, -9)];
    for (const i of l.part.corners) {
      spot.fromArray(spots, i * 3).sub(l.mid).toArray(this.offsets, i * 3);
      min.min(spot);
      max.max(spot);
    }
    // They land close together, with the later ones on top.
    const [a, r] = [Math.random() * Math.PI * 2, 0.1 + 0.34 * Math.random()];
    const lasts = Math.sqrt((2 * Math.max(0.1, l.high)) / PULL);
    if (l.part.head) {
      // The mask comes to lie on the heap, looking up out of it.
      l.go.set(-l.mid.x / lasts, 0, (0.2 - l.mid.z) / lasts);
      l.axis.set(1, 0, 0);
      l.spin = -0.6;
      l.rest.setFromEuler(new THREE.Euler(-0.42, 0.18, 0.2));
      l.bed = 0.13;
      return;
    }
    l.go.set((Math.cos(a) * r - l.mid.x) / lasts, 0.25 * Math.random(), (Math.sin(a) * r - l.mid.z) / lasts);
    l.spin = 2 + 4 * Math.random();
    l.bed = 0.2 * (1 - r / 0.44) * clamp(l.high / 1.4, 0, 1);
    // A plate comes to lie on its broad side: the way it is thinnest points up, more or less.
    const wide = max.sub(min);
    way.set(0, 0, 0).setComponent(wide.x < wide.y && wide.x < wide.z ? 0 : wide.y < wide.z ? 1 : 2, 1);
    l.rest.setFromUnitVectors(way, at.set((Math.random() - 0.5) * 0.7, 1, (Math.random() - 0.5) * 0.7).normalize()).premultiply(turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, a));
  }

  dispose() {
    this.root.removeFromParent();
    this.shape.dispose();
    this.coals.geometry.dispose();
    (this.coals.material as THREE.Material).dispose();
    this.coals.dispose();
  }
}

// ---------------------------------------------------------------- her

export class Pyre {
  private armor: Armor;
  private flesh: ReturnType<typeof burning>;
  private husk: ReturnType<typeof charred>;
  private sparks = new Motes();
  private heap: Heap | null = null;
  private spell = false;
  private since = 0;
  private beat = Math.random() * 10;
  private flare = 0;
  private fallen = 0;

  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh, private base: THREE.Material) {
    this.armor = study(skin);
    this.flesh = burning(base);
    this.husk = charred(base);
    body.add(this.sparks.mesh);
    this.move(0, false);
  }

  cast() { this.spell = true; this.since = 0; }

  /** Whole again, and no spell under way. */
  calm() {
    this.spell = false;
    this.heap?.dispose();
    this.heap = null;
    this.skin.castShadow = this.skin.visible = true;
  }

  /** Call each frame after the moves. */
  move(dt: number, down: boolean) {
    // The studio gives everyone plain paint now and then.
    if (this.skin.material === this.base) this.skin.material = this.flesh.paint;
    this.since += dt;
    this.beat += dt;
    this.fallen = down ? this.fallen + dt : 0;
    const gutters = down && SPARKS.gutters;
    const casts = this.spell && !down && this.since < 0.8;
    this.flare = dt ? lerp(this.flare, casts ? 1 : 0, 1 - Math.exp(-dt * (casts ? 13 : 4))) : 0;
    const g = this.flesh.glow;
    g.beat.value = this.husk.glow.beat.value = this.beat;
    g.flare.value = this.flare;
    g.seams.value = SPARKS.seams ? 1 : 0;
    // In quickly, out slowly, and a pause while it is dark.
    const k = (this.beat % BREATH) / BREATH;
    g.breath.value = Math.max(smoothstep(k, 0, 0.38) * (1 - smoothstep(k, 0.42, 0.92)), this.flare);
    const unit = this.body.getWorldScale(size).x;
    g.unit.value = this.husk.glow.unit.value = unit;
    if (gutters) this.gutter(dt, unit);
    else { g.gone.value = -1e6; g.bare.value = 0; }
    if (casts && SPARKS.hair) this.shed(dt, unit);
    this.sparks.move(dt);
  }

  /** Little flames come loose from the points of her hair, and stay behind when she moves. */
  private shed(dt: number, unit: number) {
    const head = this.skin.skeleton.bones.find((b) => b.name === 'head')!;
    head.updateWorldMatrix(true, false);
    for (let n = this.sparks.take('hair', 150, dt); n > 0; n--) {
      head.localToWorld(at.copy(this.armor.tips[Math.floor(Math.random() * this.armor.tips.length)]));
      head.getWorldPosition(spot);
      way.copy(at).sub(spot).setY(0).multiplyScalar(0.9).addScaledVector(spot.randomDirection(), 0.16 * unit);
      way.y = (0.45 + 0.6 * Math.random()) * unit;
      this.sparks.toss(at, way, 0.4 + 0.5 * Math.random(), (0.017 + 0.027 * Math.random()) * unit, HOT, 0.04 * unit);
    }
  }

  private gutter(dt: number, unit: number) {
    const t = this.fallen;
    const share = clamp((t - STARTS) / (ENDS - STARTS), 0, 1);
    const front = lerp(-0.1, TOP, share);
    this.body.updateMatrixWorld(true);
    this.body.getWorldPosition(at);
    const floor = at.y;
    const g = this.flesh.glow;
    g.gone.value = share > 0 ? floor + front * unit : -1e6;
    g.bare.value = 1;
    this.skin.visible = share < 1;
    this.skin.castShadow = false;
    if (!this.heap) this.body.add((this.heap = new Heap(this.armor, this.husk.paint)).root);
    const cooling = 1 - smoothstep(t, 1.4, COLD);
    this.husk.glow.warm.value = 1 - smoothstep(t, 0.2, 0.9);
    this.husk.glow.floor.value = floor;
    this.husk.glow.coals.value = smoothstep(t, 0.3, 0.7) * cooling;
    this.heap.move(dt, this.body, this.skin, front, clamp((t - 0.12) / 0.45, 0, 1), cooling, this.beat);

    // Embers fly up from where the fire dies, and later off the heap.
    if (share > 0 && share < 1) for (let n = this.sparks.take('dying', 520, dt); n > 0; n--) {
      const wide = front > 1.1 && front < 1.7 ? 0.34 : 0.15;
      spot.set(at.x + (Math.random() - 0.5) * 2 * wide * unit, floor + (front + 0.12 * Math.random()) * unit, at.z + (Math.random() - 0.5) * 0.3 * unit);
      this.sparks.toss(spot, way.randomDirection().multiplyScalar(0.25 * unit).setY((0.5 + 0.8 * Math.random()) * unit), 0.3 + 0.4 * Math.random(), (0.012 + 0.022 * Math.random()) * unit, HOT, 0.05 * unit);
    }
    for (let n = t > 0.4 ? this.sparks.take('heap', 46 * cooling, dt) : 0; n > 0; n--) {
      const [a, r] = [Math.random() * Math.PI * 2, 0.45 * Math.random() * unit];
      spot.set(at.x + Math.cos(a) * r, floor + 0.08 * unit, at.z + Math.sin(a) * r);
      this.sparks.toss(spot, way.set(0, (0.3 + 0.45 * Math.random()) * unit, 0), 0.7 + 0.7 * Math.random(), (0.008 + 0.013 * Math.random()) * unit, ASHES, 0.06 * unit);
    }
  }

  dispose() {
    this.heap?.dispose();
    this.flesh.paint.dispose();
    this.husk.paint.dispose();
    this.sparks.dispose();
  }
}

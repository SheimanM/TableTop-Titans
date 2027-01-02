// Ellewyn's garden: pink dandelions and their seeds, roots that break out of the ground, and the glowing footprints she hops between.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const some = (from: number, to: number) => from + Math.random() * (to - from);
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** One flat color for a whole shape. */
function dyed(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const out = geo.index ? geo.toNonIndexed() : geo;
  const n = out.getAttribute('position').count;
  out.deleteAttribute('uv');
  out.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [color.r, color.g, color.b]).flat(), 3));
  return out;
}

/** A tapering tube along a path, dark at its foot and lighter towards the tip. */
function taper(path: THREE.Vector3[], wide: number, foot: THREE.Color, tip: THREE.Color): THREE.BufferGeometry {
  const sides = 5;
  const rings = path.map((p, i) => {
    const way = path[Math.min(path.length - 1, i + 1)].clone().sub(path[Math.max(0, i - 1)]).normalize();
    const x = new THREE.Vector3(1, 0.01, 0.3).cross(way).normalize();
    const y = way.clone().cross(x);
    const r = wide * (1 - i / (path.length - 1)) ** 0.75 + 0.015;
    return Array.from({ length: sides }, (_, k) => p.clone().addScaledVector(x, Math.cos((k / sides) * Math.PI * 2) * r).addScaledVector(y, Math.sin((k / sides) * Math.PI * 2) * r));
  });
  const [spots, colors]: [number[], number[]] = [[], []];
  const shade = new THREE.Color();
  for (let i = 1; i < rings.length; i++) {
    for (let k = 0; k < sides; k++) {
      const [a, b, c, d] = [rings[i - 1][k], rings[i - 1][(k + 1) % sides], rings[i][(k + 1) % sides], rings[i][k]];
      shade.copy(foot).lerp(tip, i / rings.length).multiplyScalar(0.85 + ((i * 3 + k * 5) % 4) * 0.1);
      for (const p of [a, b, c, a, c, d]) { spots.push(p.x, p.y, p.z); colors.push(shade.r, shade.g, shade.b); }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------- dandelions

const PINKS = [0xff9ed0, 0xffc8e4, 0xff86c4, 0xffd8ec].map((c) => new THREE.Color(c));
const [STEM, DARK] = [new THREE.Color(0x8cba50), new THREE.Color(0x4a3026)];

/** The round head of a dandelion, 1 from its middle to its edge, on a stem that hangs `stem` below it. */
function dandelion(stem: number, puffs: number, wide: number): THREE.BufferGeometry {
  const parts = [dyed(new THREE.IcosahedronGeometry(0.42, 0), DARK), dyed(new THREE.CylinderGeometry(wide * 0.8, wide, stem, 5).translate(0, -stem / 2, 0), STEM)];
  for (let i = 0; i < puffs; i++) {
    const y = 1 - (2 * (i + 0.5)) / puffs;
    const [q, a] = [Math.sqrt(1 - y * y) * 0.78, i * 2.39996];
    parts.push(dyed(new THREE.IcosahedronGeometry(i % 3 ? 0.25 : 0.21, 0).translate(Math.cos(a) * q, y * 0.78, Math.sin(a) * q), PINKS[i % PINKS.length]));
  }
  return mergeGeometries(parts);
}
const [HAIR, TUFT, KERNEL] = [new THREE.Color(0xffb4dc), new THREE.Color(0xff62b4), new THREE.Color(0x7a4a30)];
/** A single seed of it: a kernel that hangs from a thin stalk, under a little umbrella of hairs. The hairs spread from 0, the kernel is 1.5 below. */
function seedling(): THREE.BufferGeometry {
  const parts = [
    dyed(new THREE.CylinderGeometry(0.035, 0.05, 1.3, 4).translate(0, -0.65, 0), HAIR),
    dyed(new THREE.OctahedronGeometry(0.17, 0).scale(0.8, 2, 0.8).translate(0, -1.5, 0), KERNEL),
    dyed(new THREE.IcosahedronGeometry(0.1, 0), TUFT),
  ];
  // Two rows of hairs, the outer one nearly flat and the inner one upright, each with a tuft at its tip.
  for (const [n, lean, long, off] of [[11, 1.2, 1, 0], [7, 0.62, 0.95, 0.3]]) {
    for (let i = 0; i < n; i++) {
      const hair = (geo: THREE.BufferGeometry) => geo.rotateZ(-lean).rotateY((i / n) * Math.PI * 2 + off);
      parts.push(dyed(hair(new THREE.CylinderGeometry(0.03, 0.045, long, 3).translate(0, long / 2, 0)), HAIR));
      parts.push(dyed(hair(new THREE.OctahedronGeometry(0.16, 0).scale(0.8, 1.4, 0.8).translate(0, long, 0)), i % 2 ? TUFT : HAIR));
    }
  }
  return mergeGeometries(parts);
}
/** One that floats around someone. */
export const FLOATER = seedling();
/** One that has just left the big dandelion: it flies kernel first. */
export const SEED = seedling().translate(0, 0.7, 0).rotateX(-Math.PI / 2);
/** One in the ground. Its foot is at 0 and its head is as high as it is wide twice over. */
const FLOWER = dandelion(3.6, 18, 0.12).translate(0, 3.6, 0);
export const PETALS = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.7, emissive: 0xff70b8, emissiveIntensity: 0.16 });

// ---- vines for the edge of the circle

const [VINE, SPROUT, LEAF] = [new THREE.Color(0x2c6a2a), new THREE.Color(0x6fb83e), new THREE.Color(0x3f9a3c)];
export const BLOOMS = [0xfff4fa, 0xffa6d6, 0xb9a4ff].map((c) => new THREE.Color(c));
const YOLK = new THREE.Color(0xffd45e);
/** An open flower that faces up, its middle at 0. `place` puts each of its parts where it belongs. */
export function bloom(color: THREE.Color, place = (geo: THREE.BufferGeometry) => geo): THREE.BufferGeometry[] {
  return [
    ...Array.from({ length: 5 }, (_, p) => dyed(place(new THREE.OctahedronGeometry(0.3, 0).scale(0.7, 0.3, 1).translate(0, 0, 0.33).rotateX(-0.3).rotateY((p / 5) * Math.PI * 2)), color)),
    dyed(place(new THREE.IcosahedronGeometry(0.15, 0).translate(0, 0.07, 0)), YOLK),
  ];
}
/** A piece of vine that lies along x, with curls, leaves and open flowers. */
function vine(kind: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const wave = (x: number, k: number) => new THREE.Vector3(x, 0.16 + 0.24 * Math.abs(Math.sin(x * 1.5 + k * 2 + kind)), Math.sin(x * 1.9 + k * 2.6 + kind * 1.3) * 0.42);
  for (let k = 0; k < 2; k++) {
    const path = Array.from({ length: 11 }, (_, i) => wave((i / 10) * 4.4 - 2.2, k));
    if (k) path.reverse();
    parts.push(taper(path, 0.24, VINE, SPROUT));
  }
  // Curls that stand up from it.
  for (let i = 0; i < 2; i++) {
    const [x, side] = [-1 + i * 1.9 + kind * 0.15, i ? 1 : -1];
    parts.push(taper(Array.from({ length: 9 }, (_, j) => {
      const [a, r] = [j * 0.72, 0.42 - j * 0.035];
      return new THREE.Vector3(x + Math.sin(a) * r, 0.2 + j * 0.05 + (1 - Math.cos(a)) * r * 1.3, side * (0.25 + j * 0.05));
    }), 0.13, VINE, SPROUT));
  }
  for (let i = 0; i < 9; i++) {
    const at = wave(-2 + i * 0.5, i % 2);
    const leaf = new THREE.OctahedronGeometry(0.42, 0).scale(0.6, 0.16, 1).translate(0, 0, 0.4).rotateX(-0.45).rotateY(i * 2.1 + kind);
    parts.push(dyed(leaf.translate(at.x, at.y + 0.06, at.z), i % 3 ? LEAF : SPROUT));
  }
  for (let i = 0; i < 3; i++) {
    const at = wave(-1.5 + i * 1.45, (i + kind) % 2);
    const place = (geo: THREE.BufferGeometry) => geo.rotateX(0.45).rotateY(kind + i).translate(at.x, at.y + 0.3, at.z + (i % 2 ? 0.25 : -0.2));
    parts.push(...bloom(BLOOMS[(i + kind) % 3], place));
  }
  return mergeGeometries(parts.map((p) => { p.deleteAttribute('normal'); p.computeVertexNormals(); return p; }));
}
const VINES = [0, 1, 2].map(vine);
export const GREENS = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8 });

/** The outline of a circle in small dandelions among flowering vines, which come up one after the other and sink again at the end. */
export function flowerRing(radius: number) {
  const n = Math.round(radius * 4);
  const root = new THREE.Group();
  const many = (geo: THREE.BufferGeometry, count: number, paint = PETALS) => {
    const m = new THREE.InstancedMesh(geo, paint, count);
    m.userData.kept = true; // its shape and paint are shared
    m.frustumCulled = false;
    m.castShadow = true;
    root.add(m);
    return m;
  };
  const mesh = many(FLOWER, n);
  // Laid end to end around the circle, a little over each other.
  const pieces = Math.round((radius * Math.PI * 2) / 3.1 / 3) * 3;
  const vines = VINES.map((geo) => many(geo, pieces / 3, GREENS));
  const laid = Array.from({ length: pieces }, () => ({ out: radius - 0.1 + some(-0.2, 0.2), size: some(0.85, 1.1), turn: some(-0.12, 0.12) }));
  const spots = Array.from({ length: n }, (_, i) => ({ a: (i / n) * Math.PI * 2, out: radius - 0.15 + some(-0.28, 0.12), size: some(0.36, 0.52), beat: some(0, 6) }));
  /** How far something at `share` of the way round has come up. */
  const risen = (share: number, age: number, left: number) => {
    // Both ways round from the nearest point, like the sweep that sows them.
    const far = 1 - Math.abs(2 * share - 1);
    const t = clamp((age - 0.3 - far * 0.55) / 0.35);
    return (t < 1 ? t * (1.9 - 0.9 * t) : 1 + 0.12 * Math.max(0, 1 - (age - 0.65 - far * 0.55) * 4)) * clamp(left / 0.45);
  };
  const [pose, at, turn, size, lean] = [new THREE.Matrix4(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Euler()];
  return {
    root,
    show(age: number, left: number) {
      spots.forEach((s, i) => {
        at.set(Math.cos(s.a) * s.out, 0.08, Math.sin(s.a) * s.out);
        turn.setFromEuler(lean.set(Math.sin(age * 2.6 + s.beat) * 0.13, s.beat, Math.cos(age * 2.1 + s.beat) * 0.13));
        mesh.setMatrixAt(i, pose.compose(at, turn, size.setScalar(s.size * risen(i / n, age, left))));
      });
      mesh.instanceMatrix.needsUpdate = true;
      laid.forEach((v, i) => {
        const [a, up] = [(i / pieces) * Math.PI * 2, risen(i / pieces, age, left)];
        at.set(Math.cos(a) * v.out, 0.05, Math.sin(a) * v.out);
        turn.setFromEuler(lean.set(0, Math.PI / 2 - a + v.turn, 0));
        // They creep along the edge first and thicken after that.
        vines[i % 3].setMatrixAt((i - (i % 3)) / 3, pose.compose(at, turn, size.set(up, up * up, up * up).multiplyScalar(v.size)));
      });
      for (const m of vines) m.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Dandelion seeds that circle someone while they heal, sinking slowly, and go into the ground as the heal ends. `t` runs from 0 to 1. */
export function garland(count = 5, wide = 1) {
  const root = new THREE.Group();
  root.scale.setScalar(wide);
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(FLOATER, PETALS);
    m.userData.kept = true;
    m.castShadow = true;
    root.add(m);
  }
  return {
    root,
    /** `share` shrinks the seeds when someone leaves the healing early, `out` is how far away they circle. */
    show(t: number, age: number, share = 1, out = 2.7) {
      root.children.forEach((m, i) => {
        const a = (i / count) * Math.PI * 2 + age * 1.5;
        const size = 1.05 * clamp(age * 4) * share;
        // The kernel goes in first and the hairs last.
        m.position.set(Math.cos(a) * out, 6.4 - 6.9 * t ** 1.15 + 0.25 * Math.sin(age * 3 + i * 2) * (1 - t), Math.sin(a) * out);
        m.rotation.set(Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25);
        m.scale.setScalar(size);
      });
    },
  };
}

// ---------------------------------------------------------------- roots

const BARK = new THREE.Color(0x5e412c);

/** Roots that burst out of the ground, in its own color, and curl over whoever stands there. `grips` are the places of those they caught. */
export function rootsBurst(radius: number, earth: THREE.Color, grips: Array<{ x: number; z: number; wide: number }>) {
  const root = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 });
  const [foot, tip] = [earth.clone().multiplyScalar(0.34), earth.clone().multiplyScalar(0.8).lerp(BARK, 0.68)];
  const each: Array<{ m: THREE.Object3D; from: number; beat: number }> = [];
  const heaps: Array<[number, number, number]> = [];
  const add = (x: number, z: number, high: number, wide: number, reach: number, to: number, from: number) => {
    // Up out of the ground, over in an arch, and down again or into a curl.
    const [sin, cos] = [Math.sin(to), Math.cos(to)];
    const bend = some(-0.5, 0.5);
    const path = [[-0.12, -0.8], [0, 0.1], [0.06, 0.45], [0.24, 0.82], [0.52, 1], [0.8, 0.82], [0.98, 0.45], [0.94, 0.22], [0.8, 0.3]].map(([f, y], i) => {
      const side = Math.sin(i * 0.9) * bend * reach * 0.4 + some(-0.09, 0.09);
      return new THREE.Vector3(sin * f * reach + cos * side, y * high, cos * f * reach - sin * side);
    });
    const m = new THREE.Mesh(taper(path, wide, foot, tip), paint);
    m.position.set(x, 0, z);
    m.castShadow = m.receiveShadow = true;
    root.add(m);
    each.push({ m, from, beat: some(0, 6) });
    heaps.push([x, z, wide * 2.2]);
  };
  const n = Math.round(radius * 4);
  for (let i = 0; i < n; i++) {
    const [a, out] = [i * 2.39996, radius * 0.92 * Math.sqrt((i + 0.6) / n)];
    // Mostly along the ground around the middle, so the tangle stays inside the circle.
    const to = Math.atan2(-Math.cos(a), -Math.sin(a)) + some(-1.1, 1.1);
    add(Math.cos(a) * out, Math.sin(a) * out, some(0.8, 2.3), some(0.2, 0.38), some(1.7, 2.9), to, 0.02 + (out / radius) * 0.12);
  }
  for (const g of grips) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.4;
      const out = g.wide + 0.7;
      add(g.x + Math.cos(a) * out, g.z + Math.sin(a) * out, 1.6 + g.wide * 0.9, 0.3, out * 1.5, Math.atan2(-Math.cos(a), -Math.sin(a)) + 0.55, 0.05);
    }
  }
  // The soil they push up.
  const soil = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: earth.clone().multiplyScalar(0.62), flatShading: true, roughness: 1 }), heaps.length * 3);
  soil.frustumCulled = false;
  soil.castShadow = soil.receiveShadow = true;
  const clods = heaps.flatMap(([x, z, w]) => [0, 1, 2].map((k) => ({ x: x + Math.cos(k * 2.1 + x) * w * 0.8, z: z + Math.sin(k * 2.1 + x) * w * 0.8, size: w * some(0.35, 0.65), turn: new THREE.Quaternion().setFromEuler(new THREE.Euler(some(0, 3), some(0, 3), 0)) })));
  root.add(soil);
  const [pose, at, size] = [new THREE.Matrix4(), new THREE.Vector3(), new THREE.Vector3()];
  return {
    root,
    /** `left` is how many seconds they still have. */
    show(age: number, left: number) {
      const back = clamp(left / 0.4);
      for (const { m, from, beat } of each) {
        const t = clamp((age - from) / 0.16);
        const over = t < 1 ? t * 1.15 : 1 + 0.15 * Math.max(0, 1 - (age - from - 0.16) / 0.12);
        m.scale.set(0.5 + 0.5 * t, Math.max(0.001, over * back), 0.5 + 0.5 * t);
        m.position.y = -0.5 * (1 - back);
        // They keep tightening a little.
        m.rotation.y = Math.sin(age * 5 + beat) * 0.07;
      }
      const up = clamp(age / 0.12) * back;
      clods.forEach((c, i) => soil.setMatrixAt(i, pose.compose(at.set(c.x, c.size * (0.45 * up - 0.4), c.z), c.turn, size.setScalar(c.size * Math.max(0.001, up)))));
      soil.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------- footprints

/** Seconds a footprint stays: about three more steps. */
const STAYS = 2.3;
type Flat = Array<[number, number]>;
/** Thin roots that run out from under a foot, as flat strips. `share` is how much of their width to draw. */
function sole(kind: number, share: number): THREE.BufferGeometry {
  let seed = kind * 17 + 5;
  const rnd = (from: number, to: number) => { seed = (seed * 16807) % 2147483647; return from + (seed / 2147483647) * (to - from); };
  for (let i = 0; i < 5; i++) rnd(0, 1);
  const spots: number[] = [];
  const strip = (path: Flat, wide: number) => {
    const edge = path.map(([x, z], i) => {
      const [a, b] = [path[Math.max(0, i - 1)], path[Math.min(path.length - 1, i + 1)]];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const half = (wide * share * (1 - i / (path.length - 1)) ** 0.8 + 0.02) / 2;
      const [sx, sz] = [((b[1] - a[1]) / long) * half, (-(b[0] - a[0]) / long) * half];
      return [[x + sx, 0, z + sz], [x - sx, 0, z - sz]];
    });
    for (let i = 1; i < edge.length; i++) spots.push(...[edge[i - 1][0], edge[i - 1][1], edge[i][0], edge[i][0], edge[i - 1][1], edge[i][1]].flat());
  };
  const grow = (x: number, z: number, turn: number, long: number, wide: number, twigs: boolean) => {
    const path: Flat = [[x, z]];
    for (let i = 0, a = turn; i < 5; i++) {
      a += rnd(-0.55, 0.55);
      const [px, pz] = path[path.length - 1];
      path.push([px + Math.sin(a) * long * 0.2, pz + Math.cos(a) * long * 0.2]);
      if (twigs && (i === 1 || i === 3)) grow(...path[path.length - 1], a + (i === 1 ? 0.8 : -0.8), long * 0.42, wide * 0.55, false);
    }
    strip(path, wide);
  };
  for (let i = 0; i < 7; i++) { const a = ((i + rnd(-0.2, 0.2)) / 7) * Math.PI * 2; grow(Math.sin(a) * 0.12, Math.cos(a) * 0.2, a, rnd(1, 1.6), 0.3, true); }
  // The ball of the foot itself.
  const round = Array.from({ length: 9 }, (_, i): [number, number] => [Math.sin((i / 8) * Math.PI * 2) * 0.3 * share ** 0.4, Math.cos((i / 8) * Math.PI * 2) * 0.42 * share ** 0.4]);
  for (let i = 1; i < round.length; i++) spots.push(0, 0, 0, round[i - 1][0], 0, round[i - 1][1], round[i][0], 0, round[i][1]);
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
}
const SOLES = [0, 1, 2, 3].map((k) => [sole(k, 1), sole(k, 0.45)]);
const shine = (color: number) => new THREE.MeshBasicMaterial({ color, transparent: true, forceSinglePass: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });

/** The flowers of her ring, each on a short stem of its own with two leaves. */
export const SPROUTED = BLOOMS.map((color) => mergeGeometries([
  dyed(new THREE.CylinderGeometry(0.06, 0.09, 0.8, 5).translate(0, 0.4, 0), SPROUT),
  ...[0, 2.6].map((turn) => dyed(new THREE.OctahedronGeometry(0.34, 0).scale(0.55, 0.16, 1).translate(0, 0, 0.34).rotateX(-0.55).rotateY(turn).translate(0, 0.16, 0), LEAF)),
  ...bloom(color, (geo) => geo.scale(1.25, 1.25, 1.25).rotateX(0.35).translate(0, 0.84, 0)),
].map((p) => { p.deleteAttribute('normal'); p.computeVertexNormals(); return p; })));
/** When a flower comes up in a footprint, just as her foot leaves it, and how long it takes to open. */
const [SPROUTS, OPENS] = [0.3, 0.4];

/** Where her toes go into the ground, measured from the ankle in the bone of her foot. The prints lie a little above the ground, so that is just before their tips. */
export const TOES = new THREE.Vector3(0, 0.185, -0.117);

/** Every glowing footprint on the board. */
export class Footprints {
  private prints: Array<{ root: THREE.Group; flower: THREE.Mesh; age: number; wide: THREE.MeshBasicMaterial; thin: THREE.MeshBasicMaterial }> = [];
  private count = 0;

  constructor(private scene: THREE.Object3D, private ground = 0.2, private unit = 1) {}

  step(x: number, z: number, turn: number) {
    const [wide, thin] = [shine(0x58b83a), shine(0xe8ff9a)];
    const root = new THREE.Group();
    SOLES[this.count++ % SOLES.length].forEach((geo, i) => {
      const m = new THREE.Mesh(geo, i ? thin : wide);
      m.position.y = i * 0.02 * this.unit;
      m.renderOrder = 1 + i;
      root.add(m);
    });
    const flower = new THREE.Mesh(SPROUTED[this.count % SPROUTED.length], GREENS);
    flower.castShadow = true;
    flower.rotation.y = this.count * 2.4;
    flower.scale.setScalar(0);
    root.add(flower);
    root.position.set(x, this.ground, z);
    root.rotation.y = turn;
    this.prints.push({ root, flower, age: 0, wide, thin });
    this.scene.add(root);
  }

  /** Keeps the newest print under the toes that make it, for as long as they stand and it still grows. */
  follow(x: number, z: number) {
    const p = this.prints[this.prints.length - 1];
    if (p && p.age < 0.2) { p.root.position.x = x; p.root.position.z = z; }
  }

  /** `slide` moves them all along, for a view where the walker stays in place. */
  move(dt: number, slide = 0) {
    this.prints = this.prints.filter((p) => {
      p.age += dt;
      const t = p.age / STAYS;
      if (t >= 1) { this.drop(p); return false; }
      p.root.position.z += slide * dt;
      p.root.scale.setScalar(this.unit * (0.25 + 0.75 * (1 - (1 - clamp(p.age / 0.28)) ** 3)));
      p.wide.opacity = 0.6 * (1 - t) ** 1.2;
      p.thin.opacity = 1 - t ** 1.6;
      // It springs up a little too far, settles, and sinks away with the last of the light.
      const up = clamp((p.age - SPROUTS) / OPENS);
      p.flower.scale.setScalar(Math.max(0.001, up * (1.9 - 0.9 * up) * (1 + 0.15 * Math.sin(up * Math.PI)) * clamp((1 - t) * 5)));
      p.flower.rotation.x = Math.sin(p.age * 3) * 0.08;
      return true;
    });
  }

  clear() { for (const p of this.prints) this.drop(p); this.prints = []; }

  private drop(p: { root: THREE.Group; wide: THREE.Material; thin: THREE.Material }) {
    this.scene.remove(p.root);
    p.wide.dispose();
    p.thin.dispose();
  }
}

// ---------------------------------------------------------------- hopping

/** The part of each step that the foot stands, and how far her toes go back under her meanwhile, in the model's own size. Both as in Drift (ellewyn.py). */
const [STANDS, CARRIES] = [0.3, 0.214];
/** A move only starts after its first picture, which it holds until then. */
const LATE = 1 / 24;
/** How far her walk has come, 0 to 1, from the time in its move and how long that lasts. */
export const paceOf = (time: number, lasts: number) => clamp((time - LATE) / (lasts - LATE));

/** She moves at an even pace in the rules. This draws her standing on each footprint instead, and then flying to the next one, never far from where she really is. */
export class Hop {
  /** How far to draw her from where she is. */
  readonly off = { x: 0, z: 0 };
  private at = { x: 0, z: 0 };
  private step = -1;
  private flies = false;

  /** `stands` and `carries` are those of the walk, if it isn't hers. */
  constructor(private scale: number, private stands = STANDS, private carries = CARRIES) {}

  /** `x` and `z` are where she is, `vx` and `vz` how fast she goes there, `pace` how far the walk has come (0 to 1, two steps) and `lasts` its seconds. No pace: she isn't walking. */
  move(dt: number, x: number, z: number, vx: number, vz: number, pace: number | null, lasts: number) {
    const fast = Math.hypot(vx, vz);
    if (pace === null || fast < 0.01) {
      const k = Math.exp(-dt * 16);
      this.off.x *= k;
      this.off.z *= k;
      this.step = -1;
      return;
    }
    const [step, part] = [Math.floor(pace * 2), (pace * 2) % 1];
    const carry = this.carries * this.scale;
    const [dx, dz] = [vx / fast, vz / fast];
    if (step !== this.step || (this.flies && part < this.stands)) {
      // The first step sets out from where she stood, not from where she would have slid to by now.
      const slid = this.step < 0 ? dt : 0;
      this.at = { x: x - vx * slid + this.off.x, z: z - vz * slid + this.off.z };
      this.step = step;
      this.flies = part >= this.stands;
    }
    if (part < this.stands) {
      const gone = (part / this.stands) * carry;
      this.off.x = this.at.x + dx * gone - x;
      this.off.z = this.at.z + dz * gone - z;
    } else {
      if (!this.flies) { this.flies = true; this.at = { x: this.at.x + dx * carry, z: this.at.z + dz * carry }; }
      // Off with a kick, then slower and slower. She lands so that she is where she should be halfway through the next stand.
      const t = (part - this.stands) / (1 - this.stands);
      const far = 0.45 * (1 - (1 - t) ** 2) + 0.55 * t * t * (3 - 2 * t);
      const ahead = fast * (1 - part + this.stands / 2) * (lasts / 2) - carry / 2;
      this.off.x = (this.at.x - x) * (1 - far) + dx * ahead * far;
      this.off.z = (this.at.z - z) * (1 - far) + dz * ahead * far;
    }
    const long = Math.hypot(this.off.x, this.off.z);
    // After a jump or a push she is simply there.
    if (long > 3) { this.off.x *= 3 / long; this.off.z *= 3 / long; this.at = { x: x + this.off.x, z: z + this.off.z }; }
  }
}

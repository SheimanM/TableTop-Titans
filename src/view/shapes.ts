// Chunky pieces with soft edges, in the colors of the soldiers' models: each color runs from a light top to a darker bottom.
// Buildings are put together from them. The soldiers' own colors are in swordsmen/units/source/kit.py.

import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Building } from '../sim/game';
import { fogged } from './sight';

type Side = Building['team'];
type V3 = [number, number, number];
/** Top, bottom, and how much it glows by itself. */
type Paint = [top: number, bottom: number, glow?: number];

const PLAIN = {
  steel: [0xc3ccd6, 0x8591a0], steelL: [0xe6ecf1, 0xb3bdc9], steelD: [0x7c8794, 0x56606e], iron: [0x686479, 0x3f3b4b], ironL: [0x8d889c, 0x605b70],
  gold: [0xffd766, 0xdd9a34], leather: [0xa9663d, 0x7a4329], leatherD: [0x6b4531, 0x452a20], cream: [0xfbf1dc, 0xe0cba6], bone: [0xf3e6c6, 0xcdb083],
  black: [0x2b2a33, 0x1d1c24], rope: [0xd6bd80, 0xa68a4e], fire: [0xffc23a, 0xff5a12, 0.55], food: [0xf06a72, 0xb8323f], leaf: [0x83a856, 0x51743a],
  log: [0xb27a46, 0x76481f], logEnd: [0xe2b67c, 0xb98a50], nugget: [0xffc93f, 0xd08a1e, 0.12], white: [0xffffff, 0xd9dfe6], dirt: [0x86705a, 0x6b5a44],
  gem: [0x9ffbe6, 0x3fd8b8, 0.6], potion: [0xa8527a, 0x64283f], soil: [0x3a2c26, 0x1c1512],
} satisfies Record<string, Paint>;
/** Those that differ from side to side: Good, Evil and nobody. */
const SIDES = {
  team: [[0x4f8fea, 0x2a57b5], [0xe2504a, 0xa3232f], [0xb98f66, 0x86603f]],
  team2: [[0x3567c4, 0x21428f], [0xb3303a, 0x74182a], [0x94704e, 0x664830]],
  trim: [[0xffd766, 0xdd9a34], [0xc98a35, 0x965c22], [0xd6bd80, 0xa68a4e]],
  stone: [[0xd6d1c4, 0xa19b8e], [0x7a7385, 0x4d4758], [0xbcb8ae, 0x87837b]],
  stoneL: [[0xece8dc, 0xbfb9ab], [0x928b9e, 0x625b6e], [0xcfcbc1, 0x9c988f]],
  stoneD: [[0xa5a095, 0x726d64], [0x554e60, 0x332e3c], [0x8a867e, 0x5c5952]],
  metal: [[0xc3ccd6, 0x8591a0], [0x8d889c, 0x605b70], [0x9aa1a8, 0x666d76]],
  metalL: [[0xe6ecf1, 0xb3bdc9], [0xb3adc0, 0x827c94], [0xc3ccd6, 0x8591a0]],
  metalD: [[0x7c8794, 0x56606e], [0x5a5569, 0x35313f], [0x69727f, 0x4b535f]],
  wood: [[0xb27a46, 0x76481f], [0x80604f, 0x4e372f], [0xa8794e, 0x6e4a2c]],
  woodD: [[0x83582f, 0x4f3119], [0x5c443b, 0x35261f], [0x7b5836, 0x4c341f]],
  plaster: [[0xfbf1dc, 0xe0cba6], [0x8f7a72, 0x5d4c4a], [0xe0cba6, 0xb79f7a]],
  hide: [[0xe0bd8c, 0xb08a5a], [0x9a6a58, 0x66403a], [0xcda878, 0x97734a]],
  light: [[0xffd878, 0xffab3a, 0.6], [0xff9a3a, 0xff4418, 0.75], [0xffd070, 0xffa838, 0.5]],
  rune: [[0x9beeff, 0x3fb8f0, 0.7], [0xffa05a, 0xff4a2a, 0.8], [0xf2e2ff, 0xb48cf0, 0.6]],
  robe: [[0x3f78d8, 0x24499a], [0x6a3350, 0x3a1b33], [0x8a7a6a, 0x5a4c40]],
  robe2: [[0xeef4fb, 0xbccede], [0xb3303a, 0x74182a], [0xcdbb9f, 0x9a8768]],
  skin: [[0xf2c3a0, 0xdc9c7c], [0xb4d06c, 0x86a84e], [0xd9a57e, 0xb87a58]],
  beard: [[0xffffff, 0xd2dbe6], [0x9a93a2, 0x5a5262], [0xd5d6d6, 0xa3a5aa]],
} satisfies Record<string, [Paint, Paint, Paint]>;
export type PaintName = keyof typeof PLAIN | keyof typeof SIDES;
const paintOf = (name: PaintName, side: Side): Paint => name in SIDES ? SIDES[name as keyof typeof SIDES][side === 'good' ? 0 : side === 'evil' ? 1 : 2] : PLAIN[name as keyof typeof PLAIN];

/** One paint for every building: color and glow are on the shape itself. */
const SOFT = (() => {
  const m = fogged(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }));
  const fog = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    fog(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float shine;\nvarying float vShine;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShine = shine;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vShine;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vShine;');
  };
  return m;
})();

const CREASE = 0.68;
/** Edges sharper than about 40 degrees stay crisp; everything else is round. */
function solid(spots: ArrayLike<number>, faces: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
  g.setIndex(faces);
  return tidy(g);
}
function tidy(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const plain = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(plain.attributes)) if (name !== 'position') plain.deleteAttribute(name);
  return toCreasedNormals(plain, CREASE);
}

const made = new Map<string, THREE.BufferGeometry>();
/** Shapes are used over and over while a building is put together. */
const once = <F extends (...a: never[]) => THREE.BufferGeometry>(name: string, f: F) => ((...a: Parameters<F>) => {
  const key = name + JSON.stringify(a);
  let g = made.get(key);
  if (!g) made.set(key, (g = f(...a)));
  return g;
}) as F;

/** A block with cut edges. `top` is how wide its top is next to its bottom. */
export const box = once('box', (w: number, h: number, d: number, cut = 0.08, top = 1) => {
  const c = Math.min(cut, w * 0.45, h * 0.45, d * 0.45);
  const spots: number[] = [];
  const [X, Y, Z] = [w / 2, h / 2, d / 2];
  // Three points at each corner, one on each face that meets there.
  for (let i = 0; i < 8; i++) {
    const [sx, sy, sz] = [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1];
    const k = sy > 0 ? top : 1;
    spots.push(sx * X * k, sy * (Y - c), sz * (Z * k - c), sx * (X * k - c), sy * Y, sz * (Z * k - c), sx * (X * k - c), sy * (Y - c), sz * Z * k);
  }
  const faces: number[] = [];
  const at = (i: number, axis: number) => i * 3 + axis;
  const quad = (a: number, b: number, e: number, f: number) => faces.push(a, b, e, a, e, f);
  const bits = [1, 2, 4];
  for (let axis = 0; axis < 3; axis++) {
    const [u, v] = [bits[(axis + 1) % 3], bits[(axis + 2) % 3]];
    const n = bits[axis];
    quad(at(n, axis), at(n | u, axis), at(n | u | v, axis), at(n | v, axis));
    quad(at(0, axis), at(v, axis), at(u | v, axis), at(u, axis));
    // The four cut edges along this axis.
    const [p, q] = [(axis + 1) % 3, (axis + 2) % 3];
    for (const i of [0, u, v, u | v]) quad(at(i, p), at(i, q), at(i | n, q), at(i | n, p));
  }
  for (let i = 0; i < 8; i++) faces.push(at(i, 0), at(i, 1), at(i, 2));
  return outward(solid(spots, faces));
});

/** Turns each face of a bulging shape away from its middle. */
function outward(g: THREE.BufferGeometry) {
  const p = g.attributes.position;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    const mid = a.clone().add(b).add(c);
    if (b.clone().sub(a).cross(c.clone().sub(a)).dot(mid) >= 0) continue;
    p.setXYZ(i + 1, c.x, c.y, c.z);
    p.setXYZ(i + 2, b.x, b.y, b.z);
  }
  g.deleteAttribute('normal');
  return tidy(g);
}

/** A shape turned on a wheel: `rows` go from its foot to its top as [radius, height]. A `square` above 2 makes it squarer. */
export const round = once('round', (rows: Array<[number, number]>, seg = 14, square = 2) => {
  const spots: number[] = [];
  const faces: number[] = [];
  const bend = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / square);
  for (const [r, y] of rows) for (let i = 0; i < seg; i++) { const a = ((i + 0.5) / seg) * Math.PI * 2; spots.push(bend(Math.sin(a)) * r, y, bend(Math.cos(a)) * r); }
  for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < seg; i++) {
    const [a, b] = [j * seg + i, j * seg + ((i + 1) % seg)];
    if (rows[j][0] > 0.001) faces.push(a, b, b + seg);
    if (rows[j + 1][0] > 0.001) faces.push(a, b + seg, a + seg);
  }
  for (const [j, up] of [[0, false], [rows.length - 1, true]] as const) {
    if (rows[j][0] <= 0.001) continue;
    const mid = spots.length / 3;
    spots.push(0, rows[j][1], 0);
    for (let i = 0; i < seg; i++) { const [a, b] = [j * seg + i, j * seg + ((i + 1) % seg)]; if (up) faces.push(a, b, mid); else faces.push(b, a, mid); }
  }
  return solid(spots, faces);
});

export const ball = once('ball', (x: number, y: number, z: number, seg = 10) => tidy(new THREE.SphereGeometry(1, seg, Math.max(5, Math.round(seg * 0.6))).scale(x, y, z)));

/** A lump of rock or gold. */
export const lump = once('lump', (x: number, y: number, z: number) => {
  const g = new THREE.DodecahedronGeometry(1, 0).scale(x, y, z);
  g.computeVertexNormals();
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  return g;
});

/** A tube through these points that gets thinner or thicker on the way: horns, ropes, claws. */
export const tube = once('tube', (points: V3[], thick: number[], seg = 7, steps = 2) => {
  const line = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const n = (points.length - 1) * steps;
  const spots: number[] = [];
  const faces: number[] = [];
  const side = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const [p, way] = [line.getPoint(t), line.getTangent(t)];
    if (!i) side.set(0.3, 0.1, 1).cross(way);
    side.addScaledVector(way, -side.dot(way)).normalize();
    const up = way.clone().cross(side);
    const j = Math.min(points.length - 2, Math.floor(t * (points.length - 1)));
    const r = Math.max(0.004, THREE.MathUtils.lerp(thick[j], thick[j + 1], t * (points.length - 1) - j));
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const q = p.clone().addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r);
      spots.push(q.x, q.y, q.z);
    }
  }
  for (let i = 0; i < n; i++) for (let k = 0; k < seg; k++) { const [a, b] = [i * seg + k, i * seg + ((k + 1) % seg)]; faces.push(a, b, b + seg, a, b + seg, a + seg); }
  for (let k = 1; k + 1 < seg; k++) faces.push(0, k + 1, k, n * seg, n * seg + k, n * seg + k + 1);
  return solid(spots, faces);
});

/** A flat outline in x and y, this thick, with cut edges at the front. */
export const slab = once('slab', (outline: Array<[number, number]>, thick: number, cut = 0.04) => {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))),
    { depth: Math.max(0.001, thick - cut * 2), bevelEnabled: cut > 0, bevelThickness: cut, bevelSize: cut, bevelOffset: -cut, bevelSegments: 1, steps: 1, curveSegments: 1 });
  return tidy(g.translate(0, 0, -thick / 2 + cut));
});

/** The painted buildings, each with a picture of its own. They have to be here before the first one is put together. */
export const handmade = new Map<string, THREE.BufferGeometry>();
export const fresh = () => fogged(new THREE.MeshStandardMaterial({ roughness: 0.9 }));
type Joined = (name: string, side: Side, g: THREE.BufferGeometry, kinds: Array<{ paint: string; points: number }>) => void;
let joined: Joined | null = null;
export const whenJoined = (f: Joined) => { joined = f; };

/** Collects pieces and turns them into a single shape. */
export class Kit {
  private pieces: THREE.BufferGeometry[] = [];
  private place = new THREE.Matrix4();
  /** What each piece is made of, for the painter. */
  readonly kinds: Array<{ paint: string; points: number }> = [];
  readonly evil: boolean;
  readonly free: boolean;
  constructor(readonly side: Side) { this.evil = side === 'evil'; this.free = side === 'neutral'; }

  put(shape: THREE.BufferGeometry, paint: PaintName, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], size: number | V3 = 1) {
    const s = typeof size === 'number' ? [size, size, size] as V3 : size;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...s)).premultiply(this.place);
    const g = shape.clone().applyMatrix4(m);
    const p = g.attributes.position;
    let [low, high] = [Infinity, -Infinity];
    for (let i = 0; i < p.count; i++) { low = Math.min(low, p.getY(i)); high = Math.max(high, p.getY(i)); }
    const [top, bottom, glow = 0] = paintOf(paint, this.side);
    const [a, b, c] = [new THREE.Color(bottom), new THREE.Color(top), new THREE.Color()];
    const color = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) c.lerpColors(a, b, (p.getY(i) - low) / Math.max(0.001, high - low)).toArray(color, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(color, 3));
    g.setAttribute('shine', new THREE.BufferAttribute(new Float32Array(p.count).fill(glow), 1));
    this.kinds.push({ paint, points: p.count });
    this.pieces.push(g);
  }

  /** Everything `f` puts down is moved, turned to the side and sized together. */
  at(x: number, y: number, z: number, turn: number, f: () => void, size = 1) {
    const old = this.place.clone();
    this.place.multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, turn, 0)), new THREE.Vector3(size, size, size)));
    f();
    this.place.copy(old);
  }

  /** All of it as one shape. The pieces are gone afterwards. */
  join(name = ''): THREE.BufferGeometry {
    const own = handmade.get(name);
    if (own) { for (const g of this.pieces) g.dispose(); this.pieces = []; return own; }
    const all = mergeGeometries(this.pieces);
    for (const g of this.pieces) g.dispose();
    this.pieces = [];
    joined?.(name, this.side, all, this.kinds);
    return all;
  }
}

export function softMesh(g: THREE.BufferGeometry) {
  const m = new THREE.Mesh(g, (g.userData.byHand as THREE.Material | undefined) ?? SOFT);
  m.castShadow = m.receiveShadow = true;
  return m;
}

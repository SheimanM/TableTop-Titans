// Where the corners of a model are while it moves. The card works that out for the picture, but whatever comes apart has to know it too, for tens of thousands of corners at once.
import * as THREE from 'three';

/** A model's corners as plain numbers, whatever way they are stored: where they are, up to four bones each, and how much each bone counts. */
interface Plain { at: Float32Array; bones: Uint16Array; shares: Float32Array }
const plains = new WeakMap<object, Plain>();

function plain(geo: THREE.BufferGeometry): Plain {
  const { position, skinIndex, skinWeight } = geo.attributes;
  const old = plains.get(position);
  if (old) return old;
  const n = position.count;
  const all = { at: new Float32Array(n * 3), bones: new Uint16Array(n * 4), shares: new Float32Array(n * 4) };
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) all.at[i * 3 + k] = position.getComponent(i, k);
    for (let k = 0; k < 4; k++) { all.bones[i * 4 + k] = skinIndex.getComponent(i, k); all.shares[i * 4 + k] = skinWeight.getComponent(i, k); }
  }
  plains.set(position, all);
  return all;
}

const [m, home] = [new THREE.Matrix4(), new THREE.Matrix4()];
/** The model's bones as they are now, as `body` sees them, or on the board without one. Its matrices have to be up to date. */
export function pose(body: THREE.Object3D | null, skin: THREE.SkinnedMesh): Float64Array {
  if (body) home.copy(body.matrixWorld).invert(); else home.multiplyMatrices(skin.matrixWorld, skin.bindMatrixInverse);
  const { bones, boneInverses } = skin.skeleton;
  const all = new Float64Array(bones.length * 16);
  bones.forEach((b, i) => all.set(m.multiplyMatrices(home, b.matrixWorld).multiply(boneInverses[i]).multiply(skin.bindMatrix).elements, i * 16));
  return all;
}

/** Puts where corner `which[k]` is now into `out`, one after the other, for `k` below `count`. They go to `to[k]` instead if that is given. */
export function corners(geo: THREE.BufferGeometry, bones: Float64Array, which: ArrayLike<number>, count: number, out: Float32Array | Float64Array, to?: ArrayLike<number>) {
  const { at, bones: owners, shares } = plain(geo);
  for (let k = 0; k < count; k++) {
    const i = which[k];
    const px = at[i * 3], py = at[i * 3 + 1], pz = at[i * 3 + 2];
    let x = 0, y = 0, z = 0;
    for (let j = i * 4; j < i * 4 + 4; j++) {
      const w = shares[j];
      if (!w) continue;
      const b = owners[j] * 16;
      x += (bones[b] * px + bones[b + 4] * py + bones[b + 8] * pz + bones[b + 12]) * w;
      y += (bones[b + 1] * px + bones[b + 5] * py + bones[b + 9] * pz + bones[b + 13]) * w;
      z += (bones[b + 2] * px + bones[b + 6] * py + bones[b + 10] * pz + bones[b + 14]) * w;
    }
    const o = (to ? to[k] : k) * 3;
    out[o] = x; out[o + 1] = y; out[o + 2] = z;
  }
}

/** Every side gets its own direction. The sides are three corners each, one after the other. */
export function facets(spots: Float32Array): Float32Array {
  const out = new Float32Array(spots.length);
  for (let i = 0; i < spots.length; i += 9) {
    const ax = spots[i + 6] - spots[i + 3], ay = spots[i + 7] - spots[i + 4], az = spots[i + 8] - spots[i + 5];
    const bx = spots[i] - spots[i + 3], by = spots[i + 1] - spots[i + 4], bz = spots[i + 2] - spots[i + 5];
    let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
    const long = Math.sqrt(x * x + y * y + z * z) || 1;
    x /= long; y /= long; z /= long;
    for (let k = 0; k < 9; k += 3) { out[i + k] = x; out[i + k + 1] = y; out[i + k + 2] = z; }
  }
  return out;
}

/** Throws away a shape that borrows its corners from another one. Without this, the card would forget the corners of the other one too, and need all of them again. */
export function dropBorrowed(part: THREE.BufferGeometry) {
  for (const name of Object.keys(part.attributes)) part.deleteAttribute(name);
  part.dispose();
}

/** `count` corners spread evenly over the whole model, as numbers for corners(). */
export function spread(skin: THREE.SkinnedMesh, count: number): Uint32Array {
  const all = skin.geometry.getAttribute('position').count;
  return Uint32Array.from({ length: count }, (_, i) => Math.floor(((i * 0.6180339887) % 1) * all));
}

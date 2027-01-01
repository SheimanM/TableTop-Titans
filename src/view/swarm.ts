// Specks that each follow a path of their own: around someone, out of someone, or into the shape of a hand or an arrow.
import * as THREE from 'three';

/** Where a speck is at `k`, from 0 to 1 of its life. All of it is in places on the board. */
export type Way = (k: number, out: THREE.Vector3) => void;
interface Speck { way: Way; age: number; life: number; size: number; color: THREE.Color; /** What its color turns into. */ ends?: THREE.Color; phase: number }

const at = new THREE.Vector3();
const ahead = new THREE.Vector3();
const home = new THREE.Matrix4();
/** How long one of them lasts, for grow(). */
export const lifeOf = (s: { life: number }) => s.life;

export const hues = (...list: number[]) => list.map((c) => new THREE.Color(c));
export const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

/** Sends only the first `count` numbers to the card, not all the room there is. */
export function sendFirst(to: THREE.BufferAttribute, count: number) {
  to.clearUpdateRanges();
  to.addUpdateRange(0, count);
  to.needsUpdate = true;
}

/** Moves everyone on by `dt` and takes out whoever is done, without making a new list. True if anyone went. */
export function grow<T extends { age: number }>(all: T[], dt: number, life: (one: T) => number) {
  let n = 0;
  for (let i = 0; i < all.length; i++) {
    const s = all[i];
    if ((s.age += dt) < life(s)) all[n++] = s;
  }
  const went = n < all.length;
  all.length = n;
  return went;
}

/** One drawing for all the specks of someone. Put its mesh anywhere: it works out for itself where that is. */
export class Swarm {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private all: Speck[] = [];
  private owed: Record<string, number> = {};
  /** Colors have to be sent again, because someone came, went or changes theirs. */
  private stale = true;
  /** The paths are as seen from whatever carries the mesh, not places on the board. */
  carried = false;

  /** `lean` makes each speck point along its path. */
  constructor(private most = 400, private lean = false, shape: THREE.BufferGeometry = new THREE.OctahedronGeometry(1, 0).scale(1, 1.5, 1), opacity = 1) {
    this.mesh = new THREE.InstancedMesh(shape, new THREE.MeshBasicMaterial({ toneMapped: false, transparent: opacity < 1, opacity, depthWrite: opacity === 1 }), most);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.count = 0; // or it shows as a blob in the portraits
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => {};
    this.mesh.userData.own = true;
  }

  /** How many are due now, at so many a second. */
  take(what: string, rate: number, dt: number): number {
    const due = (this.owed[what] ?? 0) + rate * dt;
    this.owed[what] = due % 1;
    return Math.floor(due);
  }

  send(way: Way, life: number, wide: number, color: THREE.Color, ends?: THREE.Color) {
    this.stale = true;
    if (this.all.length < this.most) this.all.push({ way, age: 0, life, size: wide, color, ends, phase: Math.random() * 6.3 });
  }

  clear() { this.all = []; this.mesh.count = 0; this.stale = true; }

  /** Runs for hundreds of specks in every frame, so it writes its numbers straight into what the card gets, and makes nothing new. */
  move(dt: number) {
    const { all, mesh, lean } = this;
    // As grow() does it, but without asking anyone how long each one lasts.
    let n = 0;
    for (let i = 0; i < all.length; i++) {
      const s = all[i];
      if ((s.age += dt) < s.life) all[n++] = s;
    }
    if (n < all.length) { all.length = n; this.stale = true; }
    mesh.count = n;
    mesh.visible = n > 0;
    if (!n) return;
    mesh.updateWorldMatrix(true, false);
    if (this.carried) home.identity(); else home.copy(mesh.matrixWorld).invert();
    const [h0, h1, h2, , h4, h5, h6, , h8, h9, h10, , h12, h13, h14] = home.elements;
    const m = mesh.instanceMatrix.array;
    const c = mesh.instanceColor!.array;
    for (let i = 0, o = 0, q = 0; i < n; i++, o += 16, q += 3) {
      const s = all[i];
      const k = s.age / s.life;
      s.way(k, at);
      const { x, y, z } = at;
      const wide = s.size * Math.min(1, k * 6) * Math.min(1, (1 - k) * 3) * (0.85 + 0.15 * Math.sin(s.phase + s.age * 22));
      // Which way its own x, y and z point.
      let ax = wide, ay = 0, az = 0, bx = 0, by = wide, bz = 0, cx = 0, cy = 0, cz = wide;
      if (lean) {
        s.way(Math.min(1, k + 0.02), ahead);
        let dx = ahead.x - x, dy = ahead.y - y, dz = ahead.z - z;
        const far = dx * dx + dy * dy + dz * dz;
        if (far > 1e-9) {
          const by1 = 1 / Math.sqrt(far);
          dx *= by1; dy *= by1; dz *= by1;
          if (dy > -0.999999) {
            // The shortest turn from straight up to there.
            const f = 1 / (1 + dy);
            ax = (1 - dx * dx * f) * wide; ay = -dx * wide; az = -dx * dz * f * wide;
            bx = dx * wide; by = dy * wide; bz = dz * wide;
            cx = az; cy = -dz * wide; cz = (1 - dz * dz * f) * wide;
          } else ax = by = -wide;
        }
      } else {
        const turn = s.phase + s.age * 4;
        const cos = Math.cos(turn) * wide, sin = Math.sin(turn) * wide;
        ax = cz = cos; az = -sin; cx = sin;
      }
      m[o] = h0 * ax + h4 * ay + h8 * az; m[o + 1] = h1 * ax + h5 * ay + h9 * az; m[o + 2] = h2 * ax + h6 * ay + h10 * az;
      m[o + 4] = h0 * bx + h4 * by + h8 * bz; m[o + 5] = h1 * bx + h5 * by + h9 * bz; m[o + 6] = h2 * bx + h6 * by + h10 * bz;
      m[o + 8] = h0 * cx + h4 * cy + h8 * cz; m[o + 9] = h1 * cx + h5 * cy + h9 * cz; m[o + 10] = h2 * cx + h6 * cy + h10 * cz;
      m[o + 12] = h0 * x + h4 * y + h8 * z + h12; m[o + 13] = h1 * x + h5 * y + h9 * z + h13; m[o + 14] = h2 * x + h6 * y + h10 * z + h14;
      m[o + 15] = 1;
      const { color: a, ends: b } = s;
      if (b) {
        c[q] = a.r + (b.r - a.r) * k; c[q + 1] = a.g + (b.g - a.g) * k; c[q + 2] = a.b + (b.b - a.b) * k;
        this.stale = true;
      } else { c[q] = a.r; c[q + 1] = a.g; c[q + 2] = a.b; }
    }
    sendFirst(mesh.instanceMatrix, n * 16);
    if (this.stale) sendFirst(mesh.instanceColor!, n * 3);
    this.stale = false;
  }

  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); }
}

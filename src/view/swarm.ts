// Specks that each follow a path of their own: around someone, out of someone, or into the shape of a hand or an arrow.
import * as THREE from 'three';

/** Where a speck is at `k`, from 0 to 1 of its life. All of it is in places on the board. */
export type Way = (k: number, out: THREE.Vector3) => void;
interface Speck { way: Way; age: number; life: number; size: number; color: THREE.Color; /** What its color turns into. */ ends?: THREE.Color; phase: number }

const at = new THREE.Vector3();
const ahead = new THREE.Vector3();
const turned = new THREE.Quaternion();
const size = new THREE.Vector3();
const pose = new THREE.Matrix4();
const home = new THREE.Matrix4();
const tone = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

export const hues = (...list: number[]) => list.map((c) => new THREE.Color(c));
export const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

/** One drawing for all the specks of someone. Put its mesh anywhere: it works out for itself where that is. */
export class Swarm {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private all: Speck[] = [];
  private owed: Record<string, number> = {};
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
    if (this.all.length < this.most) this.all.push({ way, age: 0, life, size: wide, color, ends, phase: Math.random() * 6.3 });
  }

  clear() { this.all = []; this.mesh.count = 0; }

  move(dt: number) {
    this.all = this.all.filter((s) => (s.age += dt) < s.life);
    this.mesh.count = this.all.length;
    this.mesh.visible = this.all.length > 0;
    if (!this.all.length) return;
    this.mesh.updateWorldMatrix(true, false);
    if (this.carried) home.identity(); else home.copy(this.mesh.matrixWorld).invert();
    this.all.forEach((s, i) => {
      const k = s.age / s.life;
      s.way(k, at);
      if (this.lean) {
        s.way(Math.min(1, k + 0.02), ahead);
        ahead.sub(at);
        turned.setFromUnitVectors(UP, ahead.lengthSq() > 1e-9 ? ahead.normalize() : UP);
      } else turned.setFromAxisAngle(UP, s.phase + s.age * 4);
      const wide = s.size * Math.min(1, k * 6) * Math.min(1, (1 - k) * 3) * (0.85 + 0.15 * Math.sin(s.phase + s.age * 22));
      this.mesh.setMatrixAt(i, pose.compose(at, turned, size.setScalar(wide)).premultiply(home));
      this.mesh.setColorAt(i, s.ends ? tone.lerpColors(s.color, s.ends, k) : s.color);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }

  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); }
}

// Torrgar: a hammer that plows the ground behind him, a lightning mark on it that charges before a slam, hot breath, and the crash when he falls.
import * as THREE from 'three';
import { splitGround, SPLIT_SECONDS } from './cracks';
import { Smoke } from './hollow';
import { light } from './orb';
import { sendFirst } from './swarm';

const { clamp, smoothstep } = THREE.MathUtils;
/** Each of these can go on its own. */
export const HOOVES = {
  /** The hammer leaves a furrow. That he drags it at all is the move `Stomp` in torrgar.py. */ furrow: true,
  /** He snorts hot breath. */ breath: true,
  /** The mark on the hammer charges before Q and R land. */ charge: true,
  /** He crashes down and cracks the ground. The move for it is `falls` in LOOKS, and how long he stays `lies`. */ crash: true,
};
/** When the hammer lands, as in torrgar.py and wardens.ts. */
const LANDS: Record<string, number> = { q: 0.4, r: 0.6 };
/** Seconds the light takes to go out of the mark again. */
const FADES = 0.7;
/** How far ahead of him the hammer comes down in Q, as in torrgar.py. */
export const HAMMERED = 6.4;
/** Seconds into his fall: the hammer on the ground, his knees, and all of him. */
const [DROPS, KNEES, DOWN] = [0.38, 0.32, 0.74];
/** The split under him is made in the game's size, and shrinks to his own. */
const [CRASH, SPLIT_SIZE] = [4.6, 1 / 4.14];
/** Seconds between two breaths, standing and running, and how long one lasts. */
const [CALM, HARD, SNORT] = [2.7, 0.69, 0.26];
/** Seconds the furrow stays open. */
const HEALS = 2.6;

const spot = new THREE.Vector3();
const way = new THREE.Vector3();
const size = new THREE.Vector3();
const pose = new THREE.Matrix4();
const still = new THREE.Quaternion();

/** The mark as a shape of its own, as the hand sees it, and the middle and the lower edge of the hammer's head. */
interface Hammer { mark: THREE.BufferGeometry; middle: THREE.Vector3; stone: THREE.Vector3[] }
const known = new WeakMap<THREE.BufferGeometry, Hammer>();
/** Places in the color chart: rune, stone and black in PAL, wkit.py. */
const [RUNE, STONE, BLACK] = [40, 27, 29];
function study(skin: THREE.SkinnedMesh, bone: number): Hammer {
  const geo = skin.geometry;
  const old = known.get(geo);
  if (old) return old;
  const { position, uv, skinIndex } = geo.attributes;
  const place = skin.skeleton.boneInverses[bone].clone().multiply(skin.bindMatrix);
  const column = (i: number) => Math.floor(uv.getX(i) * 32) + 32 * Math.floor(uv.getY(i) * 4);
  const count = geo.index ? geo.index.count : position.count;
  const marks: THREE.Vector3[] = [];
  const stone: THREE.Vector3[] = [];
  for (let t = 0; t < count; t++) {
    const i = geo.index ? geo.index.getX(t) : t;
    if (skinIndex.getX(i) !== bone) continue;
    const list = column(i) === RUNE ? marks : column(i) === STONE ? stone : null;
    list?.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(place));
  }
  const middle = stone.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(stone.length || 1);
  // A little larger than the mark itself, so that it lies over it.
  const mark = new THREE.BufferGeometry().setFromPoints(marks.map((p) => p.clone().sub(middle).multiplyScalar(1.05).add(middle)));
  const hammer = { mark, middle, stone };
  known.set(geo, hammer);
  return hammer;
}

/** The foremost black spots on his head, one on each side. */
function nostrils(skin: THREE.SkinnedMesh, bone: number, seen: THREE.Matrix4) {
  const { position, uv, skinIndex } = skin.geometry.attributes;
  const tips = [-1, 1].map(() => new THREE.Vector3(0, 0, -9));
  for (let i = 0; i < position.count; i++) {
    if (skinIndex.getX(i) !== bone || Math.floor(uv.getX(i) * 32) + 32 * Math.floor(uv.getY(i) * 4) !== BLACK) continue;
    spot.fromBufferAttribute(position, i).applyMatrix4(seen);
    if (spot.z > tips[spot.x < 0 ? 0 : 1].z) tips[spot.x < 0 ? 0 : 1].copy(spot);
  }
  return tips.map((at, i) => ({ at, go: new THREE.Vector3(i ? 0.42 : -0.42, -0.38, 0.8).normalize() }));
}

const GLOW = new THREE.Color(0xffb040);
const HOT = new THREE.Color(0xfff3cc);
const BITS = 72;
const CRUMBS = 90;

interface Bit { at: THREE.Vector3; go: THREE.Vector3; age: number; size: number; turn: THREE.Quaternion }
/** Where the hammer's head has plowed: a dark groove with a crumbled edge. It lies on the board, whoever carries it. */
class Furrow {
  readonly root = new THREE.Group();
  private path: Array<{ x: number; z: number; age: number; first: boolean; wide: number }> = [];
  private groove: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private crumbs = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0).scale(1, 0.7, 0.85), new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true }), CRUMBS);
  private bits: Bit[] = [];
  private open = false;

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BITS * 4 * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(BITS * 4 * 4), 4));
    const index: number[] = [];
    for (let i = 1; i < BITS; i++) for (let k = 0; k < 3; k++) { const [p, q] = [(i - 1) * 4 + k, i * 4 + k]; index.push(p, q, p + 1, q, q + 1, p + 1); }
    geo.setIndex(index);
    this.groove = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, forceSinglePass: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.crumbs.setColorAt(0, GLOW);
    this.crumbs.count = 0; // nothing to see before the first step, as in the portraits
    this.crumbs.castShadow = true;
    for (const m of [this.groove, this.crumbs]) { m.frustumCulled = false; m.raycast = () => {}; m.userData.own = true; this.root.add(m); }
  }

  /** The head is at this place on the ground, or in the air. */
  plow(x: number, z: number, down: boolean, unit: number) {
    if (!down) { this.open = false; return; }
    const last = this.path[this.path.length - 1];
    const gone = last ? Math.hypot(x - last.x, z - last.z) : 99;
    if (this.open && gone < 0.16 * unit) return;
    const jumped = gone > 1.2 * unit;
    this.path.push({ x, z, age: 0, first: !this.open || jumped, wide: 0.85 + 0.3 * Math.random() });
    if (this.path.length > BITS) this.path.shift();
    if (this.open && !jumped) for (const side of [-1, 1]) {
      if (this.bits.length >= CRUMBS) this.bits.shift();
      const [dx, dz] = [(x - last.x) / gone, (z - last.z) / gone];
      const out = side * (0.11 + 0.05 * Math.random()) * unit;
      this.bits.push({
        at: new THREE.Vector3(x + dz * out, 0.02 * unit, z - dx * out), age: 0, size: (0.018 + 0.03 * Math.random() ** 2) * unit, turn: new THREE.Quaternion().random(),
        go: new THREE.Vector3(dz * side * 0.3 + dx * 0.4, 0.5 + 0.7 * Math.random(), -dx * side * 0.3 + dz * 0.4).multiplyScalar(unit),
      });
    }
    this.open = true;
  }

  /** `ground` is where the board is, and `slide` how fast it passes under someone who walks in place. */
  move(dt: number, unit: number, ground: number, slide: number) {
    for (const p of this.path) { p.age += dt; p.z += slide * dt; }
    this.path = this.path.filter((p) => p.age < HEALS);
    this.root.updateWorldMatrix(true, false);
    this.root.parent!.getWorldPosition(spot);
    const home = this.root.parent!.matrixWorld.clone().invert();
    this.root.matrixAutoUpdate = false;
    this.root.matrix.copy(home);
    const { position, color } = this.groove.geometry.attributes;
    this.path.forEach((p, i) => {
      const [a, b] = [this.path[p.first ? i : i - 1] ?? p, this.path[i + 1] && !this.path[i + 1].first ? this.path[i + 1] : p];
      const n = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const [sx, sz] = [(b.z - a.z) / n, -(b.x - a.x) / n];
      const see = 0.62 * Math.min(1, (1 - p.age / HEALS) * 1.8) * (p.first ? 0 : 1);
      [-1, -0.45, 0.45, 1].forEach((k, j) => {
        const half = k * 0.125 * unit * p.wide;
        position.setXYZ(i * 4 + j, p.x + sx * half, ground, p.z + sz * half);
        color.setXYZW(i * 4 + j, 0.075, 0.042, 0.022, Math.abs(k) === 1 ? 0 : see);
      });
    });
    const steps = Math.max(0, this.path.length - 1);
    this.groove.visible = steps > 0;
    this.groove.geometry.setDrawRange(0, steps * 18);
    if (steps) {
      sendFirst(position as THREE.BufferAttribute, this.path.length * 12);
      sendFirst(color as THREE.BufferAttribute, this.path.length * 16);
    }
    this.bits = this.bits.filter((b) => (b.age += dt) < HEALS);
    this.crumbs.count = this.bits.length;
    this.crumbs.visible = this.bits.length > 0;
    this.bits.forEach((b, i) => {
      b.at.z += slide * dt;
      if (b.go.y !== 0) {
        b.go.y -= 5 * unit * dt;
        b.at.addScaledVector(b.go, dt);
        if (b.at.y < ground) { b.at.y = ground; b.go.set(0, 0, 0); }
      }
      this.crumbs.setMatrixAt(i, pose.compose(b.at, b.turn, size.setScalar(b.size * Math.min(1, (1 - b.age / HEALS) * 3))));
      this.crumbs.setColorAt(i, tint.set(i % 3 ? 0x7a6146 : 0x594330));
    });
    if (!this.bits.length) return;
    sendFirst(this.crumbs.instanceMatrix, this.bits.length * 16);
    sendFirst(this.crumbs.instanceColor!, this.bits.length * 3);
  }

  clear() { this.path = []; this.bits = []; this.open = false; }
  dispose() { this.groove.geometry.dispose(); this.groove.material.dispose(); this.crumbs.geometry.dispose(); (this.crumbs.material as THREE.Material).dispose(); this.crumbs.dispose(); }
}
const tint = new THREE.Color();

const ARCS = 5;
const JOINTS = 5;
export class Bull {
  private hammer: Hammer;
  private hand: THREE.Object3D;
  private head: THREE.Object3D;
  private mark: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private halo = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), light(0xffa030, 0, 0.75));
  private arcs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffe9a8, toneMapped: false }), ARCS * JOINTS);
  private steam = new Smoke(new THREE.Color(0.94, 0.93, 0.9), 0.42);
  private dust = new Smoke(new THREE.Color(0.42, 0.34, 0.24));
  private furrow = new Furrow();
  private nose: { at: THREE.Vector3; go: THREE.Vector3 }[];
  private spell: string | null = null;
  private since = 0;
  private charge = 0;
  private breath = 0.6;
  private jumps = 0;
  private fallen = 0;
  private split: ReturnType<typeof splitGround> | null = null;
  private last = new THREE.Vector3();

  constructor(private body: THREE.Object3D, skin: THREE.SkinnedMesh) {
    this.hand = body.getObjectByName('handslotr')!;
    this.head = body.getObjectByName('head')!;
    const bones = skin.skeleton.bones;
    this.hammer = study(skin, bones.indexOf(this.hand as THREE.Bone));
    this.mark = new THREE.Mesh(this.hammer.mark, new THREE.MeshBasicMaterial({ transparent: true, forceSinglePass: true, side: THREE.DoubleSide, toneMapped: false }));
    this.halo.position.copy(this.hammer.middle);
    this.hand.add(this.mark, this.halo, this.arcs);
    const seen = skin.skeleton.boneInverses[bones.indexOf(this.head as THREE.Bone)].clone().multiply(skin.bindMatrix);
    // Out of his nostrils, and forward, down and a little aside from there.
    this.nose = nostrils(skin, bones.indexOf(this.head as THREE.Bone), seen);
    body.add(this.steam.mesh, this.dust.mesh, this.furrow.root);
    for (const m of [this.mark, this.halo, this.arcs]) { m.userData.own = true; m.raycast = () => {}; m.frustumCulled = false; m.castShadow = false; }
    this.shine();
  }

  cast(slot: string) {
    this.spell = slot;
    this.since = 0;
    // One hard snort goes with it: as he charges, or once the hammer is down.
    if (slot !== 'w') this.breath = slot in LANDS ? LANDS[slot] + 0.2 : 0.02;
  }

  calm() {
    this.spell = null;
    this.charge = this.fallen = 0;
    this.breath = 0.6;
    this.furrow.clear();
    this.heal();
    this.shine();
  }

  /** Call each frame after the moves. `ground` is how high the board lies, `slide` how fast it passes under someone who walks in place. */
  move(dt: number, down: boolean, moving: boolean, ground = 0.19, slide = 0) {
    const unit = this.body.getWorldScale(size).x;
    this.since += dt;
    const before = this.fallen;
    this.fallen = down ? this.fallen + dt : 0;

    const lands = this.spell ? LANDS[this.spell] : undefined;
    const t = this.since;
    this.charge = !HOOVES.charge || !lands || down ? Math.max(0, this.charge - dt * 4) : t < lands ? clamp((t + 0.04) / lands, 0, 1) ** 1.4 : t < lands + 0.07 ? 1.35 : Math.max(0, 1 - (t - lands) / FADES) ** 1.6;
    this.shine((this.jumps -= dt) <= 0);

    this.hand.updateWorldMatrix(true, false);
    this.hand.localToWorld(spot.copy(this.hammer.middle));
    const [x, z] = [spot.x, spot.z];
    let low = 9e9;
    if (moving && !down && HOOVES.furrow) for (const p of this.hammer.stone) low = Math.min(low, spot.copy(p).applyMatrix4(this.hand.matrixWorld).y);
    const base = this.body.getWorldPosition(spot).y;
    const drags = low - base < 0.07 * unit;
    this.furrow.plow(x, z, drags, unit);
    if (drags) for (let n = this.dust.take(11, dt); n > 0; n--) this.dust.toss(way.set(x + jitter(0.12) * unit, base + 0.06 * unit, z + jitter(0.12) * unit), spot.set(jitter(0.15) * unit, (0.12 + 0.15 * Math.random()) * unit, jitter(0.15) * unit + slide), 0.7 + 0.4 * Math.random(), (0.1 + 0.08 * Math.random()) * unit);
    this.furrow.move(dt, unit, ground, slide);

    if (HOOVES.breath) this.snort(dt, unit, moving, down, slide);
    if (down && HOOVES.crash) {
      if (before < KNEES && this.fallen >= KNEES) this.thud(unit, 10, 0.3, 0.1);
      if (before < DROPS && this.fallen >= DROPS) for (let i = 0; i < 7; i++) this.dust.toss(way.set(x + jitter(0.15) * unit, base + 0.05 * unit, z + jitter(0.15) * unit), spot.set(jitter(0.6) * unit, 0.25 * unit, jitter(0.6) * unit), 0.6, 0.14 * unit);
      if (before < DOWN && this.fallen >= DOWN) this.crash(unit);
    }
    this.split?.show(Math.max(0, this.fallen - DOWN));
    if (this.split && this.fallen > DOWN + SPLIT_SECONDS) this.heal();
    this.steam.move(dt);
    this.dust.move(dt);
    this.last.copy(this.body.getWorldPosition(spot));
  }

  private snort(dt: number, unit: number, moving: boolean, down: boolean, slide: number) {
    this.breath -= dt;
    // The last one leaves him as he lies there.
    if (down && this.fallen > 0.2 && this.fallen < 1.2) { this.breath = 1.2 - this.fallen; return; }
    if (this.breath > 0 || (down && this.fallen > 1.6)) return;
    this.body.getWorldPosition(way).sub(this.last);
    const [vx, vz] = dt > 0 && way.length() < unit ? [way.x / dt, way.z / dt] : [0, 0];
    const hard = down ? 0.4 : moving || this.since < 1.2 ? 1 : 0.75;
    this.head.updateWorldMatrix(true, false);
    for (let n = this.steam.take(75, dt); n > 0; n--) for (const { at, go } of this.nose) {
      way.copy(go).transformDirection(this.head.matrixWorld).multiplyScalar(unit * hard * (0.75 + 0.5 * Math.random()));
      way.x += vx * 0.8 + jitter(0.22) * unit;
      way.y += jitter(0.2) * unit;
      way.z += vz * 0.8 + jitter(0.12) * unit + slide * 0.2;
      this.steam.toss(this.head.localToWorld(spot.copy(at)), way, 0.45 + 0.35 * Math.random(), (0.07 + 0.07 * Math.random()) * unit * hard);
    }
    if (this.breath < -SNORT) this.breath = down ? 99 : (moving ? HARD : CALM * (0.85 + 0.3 * Math.random())) - SNORT;
  }

  /** Dust all around a place ahead of him. */
  private thud(unit: number, many: number, wide: number, ahead: number) {
    for (let i = 0; i < many; i++) {
      const a = (i / many) * Math.PI * 2 + jitter(0.2);
      this.body.localToWorld(spot.set(Math.cos(a) * wide, 0.05, ahead + Math.sin(a) * wide * 1.3));
      way.set(Math.cos(a), 0, Math.sin(a)).transformDirection(this.body.matrixWorld).multiplyScalar((0.7 + 0.6 * Math.random()) * unit);
      way.y = (0.15 + 0.25 * Math.random()) * unit;
      this.dust.toss(spot, way, 0.55 + 0.4 * Math.random(), (0.14 + 0.1 * Math.random()) * unit);
    }
  }

  private crash(unit: number) {
    this.thud(unit, 34, 0.5, 0.9);
    this.heal();
    this.split = splitGround({ kind: 'nova', radius: CRASH });
    this.split.root.scale.setScalar(SPLIT_SIZE);
    this.split.root.position.z = 0.95;
    this.split.root.traverse((o) => { o.userData.own = true; o.raycast = () => {}; });
    this.body.add(this.split.root);
  }

  private heal() {
    this.split?.root.removeFromParent();
    this.split?.root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); } });
    this.split = null;
  }

  /** The mark, the light around it and the lightning that leaps about the hammer's head. */
  private shine(leap = true) {
    const c = this.charge;
    this.mark.visible = this.halo.visible = c > 0.01;
    this.arcs.visible = c > 0.3;
    this.mark.material.color.copy(GLOW).lerp(HOT, clamp(c, 0, 1)).multiplyScalar(1 + c * 0.6);
    this.mark.material.opacity = clamp(c * 2, 0, 1);
    this.halo.scale.setScalar(0.26 + 0.2 * c);
    this.halo.material.uniforms.shown.value = smoothstep(c, 0, 1.1) * 0.85;
    if (!this.arcs.visible || !leap) return;
    this.jumps = 0.045;
    const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < ARCS; i++) {
      const from = new THREE.Vector3().randomDirection();
      const to = new THREE.Vector3().randomDirection();
      const shown = Math.random() < c;
      const at = (k: number, out: THREE.Vector3) => out.lerpVectors(from, to, k / JOINTS).normalize().multiplyScalar(0.24 + 0.1 * c * Math.random()).add(this.hammer.middle);
      at(0, a);
      for (let k = 1; k <= JOINTS; k++) {
        at(k, b);
        const long = a.distanceTo(b);
        still.setFromUnitVectors(ALONG, way.copy(b).sub(a).normalize());
        const thick = shown ? 0.011 + 0.008 * c : 0;
        this.arcs.setMatrixAt(i * JOINTS + k - 1, pose.compose(spot.lerpVectors(a, b, 0.5), still, size.set(shown ? long * 1.05 : 0, thick, thick)));
        a.copy(b);
      }
    }
    this.arcs.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.heal();
    this.mark.material.dispose();
    this.halo.geometry.dispose();
    this.halo.material.dispose();
    this.arcs.geometry.dispose();
    (this.arcs.material as THREE.Material).dispose();
    this.arcs.dispose();
    this.steam.dispose();
    this.dust.dispose();
    this.furrow.dispose();
  }
}
const ALONG = new THREE.Vector3(1, 0, 0);
const jitter = (n: number) => (Math.random() - 0.5) * 2 * n;

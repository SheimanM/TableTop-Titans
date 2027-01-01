// Old Marrow: the horned skull on his staff that opens its mouth, the ghosts it lets out, a totem that breathes healing, and a serpent made of specks that sheds its scales over a place.
import * as THREE from 'three';
import { cutOut } from './brawler';
import type { Act } from './captain';
import { hues, pick, sendFirst, Swarm } from './swarm';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
/** Seconds into Q at which the ghost leaves the staff and when it reaches its prey. They fit Swirl in marrow.py and `bites` in wardens.ts. */
const [LETS, ARRIVES] = [0.34, 0.52];
/** Seconds of play into Skull_Bolt at which it leaves the mouth. See MEETS in troops.ts. */
const SPITS = 0.5;
/** Seconds into his fall at which his ghost leaves him. */
const LEAVES = 0.8;

const HOT = hues(0xffffff, 0xf4e0ff, 0xe0b0ff, 0xc880ff);
const COLD = hues(0x5a1ab0, 0x7a2ad8, 0x46108a);
const MIST = hues(0xd8ffe6, 0x8affbc, 0x4af0a0, 0x2ee08c);
const FADES = hues(0x1fb070, 0x128a58, 0x2cc884);
const SOIL = hues(0x6a4a30, 0x4a3422, 0x86643e, 0x574028);

const spot = new THREE.Vector3();
const size = new THREE.Vector3();
const near = (n: number) => (Math.random() - 0.5) * 2 * n;
const round = () => Math.random() * Math.PI * 2;
type Place = () => THREE.Vector3 | null;

/** Glows in its own colors, but the light still shows its facets. */
function ghostly(much: number, opacity = 1) {
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.6, transparent: opacity < 1, opacity });
  paint.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_fragment>', `totalEmissiveRadiance += diffuseColor.rgb * ${much.toFixed(2)};\n#include <lights_physical_fragment>`);
  };
  paint.customProgramCacheKey = () => `ghostly ${much}`;
  return paint;
}

// ---------------------------------------------------------------- the skull

interface Bones { /** As a ghost, and as real bone. */ top: THREE.BufferGeometry[]; jaw: THREE.BufferGeometry[]; /** What the jaw turns round. */ hinge: THREE.Vector3 }
/** The skull on his staff as a shape of its own: it looks along +z, and its middle is at 0. Everything made from it is about two across. */
let bones: Bones | null = null;
/** Places in the color chart. */
const [DARK, EYES, TEETH] = [29, 93, 33];

function takeSkull(skin: THREE.SkinnedMesh): Bones {
  const { skeleton } = skin;
  const find = (name: string) => skeleton.bones.findIndex((b) => b.name === name);
  const [skull, jaw, flame] = ['skull', 'jaw', 'flame'].map(find);
  const into = (bone: number) => skeleton.boneInverses[skull].clone().multiply(skeleton.boneInverses[bone].clone().invert());
  const [top, low] = [cutOut(skin, 'skull').shape.clone(), cutOut(skin, 'jaw').shape.clone().applyMatrix4(into(jaw))];
  // Which way is up and ahead, whatever the hand that holds the staff was built like.
  const up = new THREE.Vector3().setFromMatrixPosition(into(flame)).normalize();
  const { position, uv } = top.attributes;
  const color = (map: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => Math.floor(map.getX(i) * 32) + 32 * Math.floor(map.getY(i) * 4);
  const [eyes, all] = [new THREE.Vector3(), new THREE.Box3().setFromBufferAttribute(position as THREE.BufferAttribute)];
  for (let i = 0; i < position.count; i++) if (color(uv, i) === EYES) eyes.add(spot.fromBufferAttribute(position, i));
  const ahead = eyes.addScaledVector(up, -eyes.dot(up)).normalize();
  const turn = new THREE.Matrix4().makeBasis(up.clone().cross(ahead), up, ahead).invert();
  const wide = all.getSize(new THREE.Vector3()).length() || 1;
  const fit = new THREE.Matrix4().makeScale(3 / wide, 3 / wide, 3 / wide).multiply(turn);
  const hinge = new THREE.Vector3().setFromMatrixPosition(into(jaw)).applyMatrix4(fit);
  const kinds = [hues(0xa04cf4, 0x1c0530, 0xffffff, 0xe6c4ff), hues(0xd8c49c, 0x15100e, 0x7dffb8, 0xf4e6c0)];
  const dress = (from: THREE.BufferGeometry, off: THREE.Vector3 | null) => kinds.map(([bone, dark, eye, tooth]) => {
    const geo = from.clone().applyMatrix4(fit);
    const map = geo.attributes.uv;
    const paint = new Float32Array(map.count * 3);
    for (let i = 0; i < map.count; i++) { const c = color(map, i); (c === DARK ? dark : c === EYES ? eye : c === TEETH ? tooth : bone).toArray(paint, i * 3); }
    geo.setAttribute('color', new THREE.BufferAttribute(paint, 3));
    for (const name of ['uv', 'wet']) geo.deleteAttribute(name);
    return off ? geo.translate(-off.x, -off.y, -off.z) : geo;
  });
  return { top: dress(top, null), jaw: dress(low, hinge), hinge };
}

/** A skull of purple light, or of bone if it is `real`. It opens its mouth by `gape`, 0 to 1. */
export class Ghost {
  readonly root = new THREE.Group();
  private jaw: THREE.Object3D | null = null;
  readonly paint: THREE.MeshStandardMaterial;

  constructor(big = 1, real = false) {
    this.paint = real ? ghostly(0.12) : ghostly(0.75, 0.94);
    this.root.scale.setScalar(big);
    if (!bones) return;
    const top = new THREE.Mesh(bones.top[+real], this.paint);
    this.jaw = new THREE.Mesh(bones.jaw[+real], this.paint);
    this.jaw.position.copy(bones.hinge);
    for (const m of [top, this.jaw]) { m.userData.kept = true; m.raycast = () => {}; m.castShadow = real; this.root.add(m); }
  }

  gape(much: number) { if (this.jaw) this.jaw.rotation.x = 0.05 + 0.75 * much; }
  dispose() { this.paint.dispose(); }
}

/** Purple flames that something leaves behind. */
function trail(air: Swarm, at: THREE.Vector3, n: number, big: number, up = 0.5) {
  const { x, y, z } = at;
  for (; n > 0; n--) {
    const [a, b, c, rise] = [near(0.45) * big, near(0.45) * big, near(0.45) * big, (up + near(0.4)) * big];
    air.send((k, out) => out.set(x + a * (1 + k), y + b * (1 + k) + rise * k, z + c * (1 + k)), 0.35 + 0.35 * Math.random(), (0.12 + 0.12 * Math.random()) * big, pick(HOT), pick(COLD));
  }
}
function scatter(air: Swarm, at: THREE.Vector3, n: number, far: number, big: number) {
  const { x, y, z } = at;
  for (; n > 0; n--) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(far * (0.3 + 0.7 * Math.random()));
    air.send((k, out) => { const o = 1 - (1 - k) ** 2; out.set(x + v.x * o, Math.max(0.1, y + v.y * o - far * 0.35 * k * k), z + v.z * o); }, 0.3 + 0.4 * Math.random(), (0.1 + 0.12 * Math.random()) * big, pick(HOT), pick(COLD));
  }
}

// ---------------------------------------------------------------- on him

export class Voodoo {
  private air = new Swarm(420);
  private ghost: Ghost | null = null;
  private gone = 0;
  private from = new THREE.Vector3();
  private shed = new THREE.Vector3();

  constructor(private body: THREE.Object3D, skin: THREE.SkinnedMesh) {
    bones ??= takeSkull(skin);
    body.add(this.air.mesh);
  }

  private bone(name: string, out = new THREE.Vector3()) { return this.body.getObjectByName(name)!.getWorldPosition(out); }
  private get unit() { return this.body.getWorldScale(size).x / 4.1; }
  /** Between the jaws of the skull on the staff. */
  mouth(out = new THREE.Vector3()) {
    this.body.updateWorldMatrix(true, true);
    this.bone('skull', out).lerp(this.bone('jaw', spot), 0.8);
    this.body.getWorldDirection(spot).setY(0).normalize();
    return out.addScaledVector(spot, 0.35 * this.unit);
  }

  /** What the skull spits: a dart of purple light. It belongs to whoever takes it. */
  loose() {
    const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0).scale(1, 1, 3), new THREE.MeshBasicMaterial({ color: 0xf0d4ff, toneMapped: false }));
    const glow = new THREE.Mesh(new THREE.OctahedronGeometry(0.52, 1).scale(1, 1, 2.3), new THREE.MeshBasicMaterial({ color: 0x9a3aff, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }));
    mesh.add(glow);
    mesh.scale.setScalar(this.unit);
    this.mouth(mesh.position);
    return mesh;
  }

  calm() {
    this.air.clear();
    this.gone = 0;
    this.ghost?.root.removeFromParent();
    this.ghost?.dispose();
    this.ghost = null;
  }

  /** Call each frame after the moves, with the one his arms are in and how far it has come. */
  move(dt: number, down: boolean, clip: string, time: number) {
    const { unit, air } = this;
    this.body.updateWorldMatrix(true, true);
    const flame = this.body.getObjectByName('flame')!;
    if (!down || this.gone < LEAVES) {
      // The flame on the skull sheds sparks, more of them when he swings it.
      this.bone('flame', this.shed);
      const { x, y, z } = this.shed;
      for (let n = air.take('flame', 26 * flame.scale.x, dt); n > 0; n--) {
        const [a, r, up, turn] = [round(), 0.22 * Math.random() * unit, (0.9 + 0.9 * Math.random()) * unit, near(2)];
        air.send((k, out) => out.set(x + Math.cos(a + turn * k) * r * (1 + k), y + 0.2 * unit + up * k, z + Math.sin(a + turn * k) * r * (1 + k)), 0.5 + 0.5 * Math.random(), (0.05 + 0.06 * Math.random()) * unit, pick(HOT), pick(COLD));
      }
    }
    if (clip === 'Skull_Bolt' && time > 0.12 && time < SPITS) {
      // It breathes in before it spits.
      for (let n = air.take('breath', 190, dt); n > 0; n--) {
        const v = new THREE.Vector3().randomDirection().multiplyScalar((0.9 + 0.8 * Math.random()) * unit);
        const turn = 1.5 + Math.random();
        const to = new THREE.Vector3();
        air.send((k, out) => { this.mouth(to); const [c, s, o] = [Math.cos(turn * k), Math.sin(turn * k), 1 - k * k]; out.set(to.x + (v.x * c - v.z * s) * o, to.y + v.y * o, to.z + (v.x * s + v.z * c) * o); }, 0.18 + 0.1 * Math.random(), (0.07 + 0.06 * Math.random()) * unit, pick(HOT), pick(COLD));
      }
    }
    if (clip === 'Raise_Totem' && time > 0.42 && time < 0.95) {
      // What he pulls on: threads of light between his claws and the ground.
      const [hand, floor] = [this.bone('handslotl'), this.body.getWorldPosition(new THREE.Vector3()).y];
      for (let n = air.take('pull', 150, dt); n > 0; n--) {
        const [a, r] = [round(), (0.2 + 0.7 * Math.random()) * unit];
        air.send((k, out) => out.set(hand.x + Math.cos(a) * r * (1 - k), lerp(floor, hand.y, k), hand.z + Math.sin(a) * r * (1 - k)), 0.3 + 0.2 * Math.random(), (0.06 + 0.06 * Math.random()) * unit, pick(MIST), pick(FADES));
      }
    }
    if (clip === 'Charm' && time < 1.25) {
      // The air around the staff begins to coil.
      this.bone('skull', this.from);
      const { x, y, z } = this.from;
      for (let n = air.take('coil', 130, dt); n > 0; n--) {
        const [a, r, high, turn] = [round(), (0.5 + 0.7 * Math.random()) * unit, (1 + 1.2 * Math.random()) * unit, 4 + 2 * Math.random()];
        air.send((k, out) => out.set(x + Math.cos(a + turn * k) * r, y - high * (1 - k), z + Math.sin(a + turn * k) * r), 0.45 + 0.25 * Math.random(), (0.07 + 0.06 * Math.random()) * unit, pick(HOT), pick(COLD));
      }
    }
    if (down) this.haunt(dt); else if (this.ghost) this.calm();
    air.move(dt);
  }

  /** His own ghost leaves through the mask, laughs once and is gone. */
  private haunt(dt: number) {
    const was = this.gone;
    this.gone += dt;
    const { unit, air } = this;
    if (was < LEAVES && this.gone >= LEAVES) {
      this.ghost = new Ghost(1);
      this.bone('head', this.from);
      this.body.parent!.add(this.ghost.root);
      this.from.y += 1.6 * unit;
      scatter(air, this.from, 60, 1.8 * unit, unit);
    }
    if (!this.ghost) return;
    const t = this.gone - LEAVES;
    const LASTS = 1.5;
    const k = t / LASTS;
    if (k >= 1) { if (this.ghost.root.visible) scatter(air, this.shed, 70, 2.2 * unit, unit); this.ghost.root.visible = false; return; }
    this.shed.copy(this.from).add(spot.set(0.35 * Math.sin(t * 5) * unit, (0.4 + 4.6 * smoothstep(k, 0, 1)) * unit, 0));
    const { root } = this.ghost;
    const carrier = root.parent!;
    carrier.updateWorldMatrix(true, false);
    root.position.copy(carrier.worldToLocal(spot.copy(this.shed)));
    root.scale.setScalar((0.75 * unit * smoothstep(t, 0, 0.3)) / carrier.getWorldScale(size).x);
    root.rotation.set(-0.25, 0.4 * Math.sin(t * 5), 0.15 * Math.sin(t * 7));
    this.ghost.gape(0.45 + 0.4 * Math.sin(t * 22));
    trail(air, this.shed, air.take('ghost', 90, dt), 1.1 * unit, -0.9);
  }

  dispose() { this.calm(); this.air.dispose(); }
}

// ---------------------------------------------------------------- Q

/** A skull that grows out of the swirling staff, flies over to someone and circles them for `seconds`, chattering. */
export function hexed(from: Place, who: Place, holds: () => boolean, seconds: number, wide = 2.6, high = 4.6, unit = 1): Act {
  const root = new THREE.Group();
  const air = new Swarm(260);
  const skull = new Ghost(1);
  root.add(skull.root, air.mesh);
  const [start, at, to, last] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const [LIFE, FAST] = [ARRIVES + seconds, 5];
  let ends = Infinity;
  let known = false;
  return { root, life: LIFE + 0.8, move: (age, dt) => {
    const p = who();
    if (p) { to.copy(p); known = true; }
    if (ends === Infinity && (age >= LIFE || (known && (!p || !holds())))) { ends = age; scatter(air, at, 60, 2.4 * unit, unit); }
    const turn = (age - ARRIVES) * FAST;
    const flown = smoothstep(age, LETS, ARRIVES);
    if (age < LETS + 0.03) { const f = from(); if (f) start.copy(f); else if (!known) start.copy(to).setY(to.y + 6 * unit); }
    last.copy(at);
    at.set(to.x + Math.cos(turn) * wide, to.y + high + 0.35 * unit * Math.sin(age * 4.4), to.z + Math.sin(turn) * wide);
    at.lerp(start, 1 - flown);
    at.y += Math.sin(flown * Math.PI) * 1.2 * unit;
    skull.root.visible = age < ends && known;
    skull.root.position.copy(at);
    const way = lerp(Math.atan2(to.x - start.x, to.z - start.z), Math.atan2(-Math.sin(turn), Math.cos(turn)), flown >= 1 ? 1 : 0);
    // It leans into the turn and leers at whoever it goes round.
    skull.root.rotation.set(0.1, way - (flown >= 1 ? 0.45 : 0), flown >= 1 ? 0.25 : 0, 'YXZ');
    skull.root.scale.setScalar(unit * smoothstep(age, 0.05, LETS) * (flown < 1 ? 0.8 : 1));
    skull.gape(0.35 + 0.35 * Math.sin(age * 19));
    if (skull.root.visible && dt > 0) trail(air, at, air.take('trail', flown > 0 ? 130 : 60, dt), 0.95 * unit);
    air.move(dt);
  } };
}

// ---------------------------------------------------------------- W

/** Colored pieces that become one drawing with hard facets. */
class Carving {
  private at: number[] = [];
  private tint: number[] = [];
  add(geo: THREE.BufferGeometry, color: number, place: THREE.Matrix4, vary = 0.1) {
    const g = (geo.index ? geo.toNonIndexed() : geo).applyMatrix4(place);
    const { position } = g.attributes;
    for (let i = 0; i < position.count; i += 3) {
      const c = new THREE.Color(color).multiplyScalar(1 + near(vary));
      for (let k = 0; k < 3; k++) { this.at.push(position.getX(i + k), position.getY(i + k), position.getZ(i + k)); this.tint.push(c.r, c.g, c.b); }
    }
    geo.dispose();
    g.dispose();
  }
  done() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.tint, 3));
    geo.computeVertexNormals();
    return geo;
  }
}
const place = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z);
const [WOOD, DARKWOOD, PALE, RED, OCHRE, STONE] = [0x7a5030, 0x4e3220, 0xa87848, 0xb8362e, 0xe0a83c, 0x77726a];

/** The post without its skull: two carved faces one over the other, a crossbar with feathers, and stones round the foot. Four and a half high. */
function carve() {
  const c = new Carving();
  const post = (y0: number, y1: number, r0: number, r1: number, color: number) => c.add(new THREE.CylinderGeometry(r1, r0, y1 - y0, 9, 2), color, place(0, (y0 + y1) / 2, 0, 0, y0), 0.12);
  post(-0.6, 0.35, 0.72, 0.66, DARKWOOD);
  post(0.35, 1.75, 0.66, 0.6, WOOD);
  post(1.75, 1.95, 0.7, 0.7, RED);
  post(1.95, 3.2, 0.58, 0.52, PALE);
  post(3.2, 3.36, 0.62, 0.62, OCHRE);
  post(3.36, 3.95, 0.44, 0.36, WOOD);
  post(0.3, 0.44, 0.75, 0.75, OCHRE);
  for (const [y, k, wood, paint] of [[1.05, 1, DARKWOOD, OCHRE], [2.55, 0.88, WOOD, RED]] as const) for (const back of [0, Math.PI]) {
    const on = (x: number, h: number, z: number, rx = 0, rz = 0) => new THREE.Matrix4().makeRotationY(back).multiply(place(x * k, y + h * k, z * k, rx, 0, rz));
    for (const s of [1, -1]) {
      c.add(new THREE.BoxGeometry(0.46 * k, 0.15 * k, 0.24 * k), wood, on(s * 0.25, 0.38, 0.58, 0, s * 0.28)); // brows
      c.add(new THREE.CylinderGeometry(0.15 * k, 0.17 * k, 0.12 * k, 7).rotateX(Math.PI / 2), paint, on(s * 0.25, 0.16, 0.6));
      c.add(new THREE.CylinderGeometry(0.075 * k, 0.075 * k, 0.14 * k, 6).rotateX(Math.PI / 2), 0x17120e, on(s * 0.25, 0.16, 0.63));
      c.add(new THREE.BoxGeometry(0.1 * k, 0.05 * k, 0.05 * k), 0xf4efe0, on(s * 0.38, -0.08, 0.6, 0, s * -0.5), 0);
    }
    c.add(new THREE.ConeGeometry(0.17 * k, 0.46 * k, 4).rotateY(Math.PI / 4), wood, on(0, 0.04, 0.68, -0.22));
    c.add(new THREE.BoxGeometry(0.72 * k, 0.3 * k, 0.2 * k), wood, on(0, -0.36, 0.56));
    c.add(new THREE.BoxGeometry(0.58 * k, 0.17 * k, 0.06 * k), 0x1a1210, on(0, -0.36, 0.665), 0);
    for (let i = 0; i < 5; i++) c.add(new THREE.ConeGeometry(0.055 * k, 0.13 * k, 4), 0xf4e6c4, on((i - 2) * 0.115, i % 2 ? -0.4 : -0.32, 0.7, i % 2 ? 0 : Math.PI), 0.05);
  }
  // The crossbar is tied on, and feathers hang from its ends.
  c.add(new THREE.CylinderGeometry(0.1, 0.13, 3.1, 7).rotateZ(Math.PI / 2), DARKWOOD, place(0, 3.5, 0, 0, 0, 0.05), 0.15);
  for (const s of [1, -1]) {
    for (let i = 0; i < 3; i++) c.add(new THREE.CylinderGeometry(0.155, 0.155, 0.07, 8).rotateZ(Math.PI / 2), i % 2 ? OCHRE : RED, place(s * (1.05 + 0.1 * i), 3.5 + s * 0.055, 0));
    for (let i = 0; i < 4; i++) {
      const [x, long, color] = [s * (0.78 + 0.22 * i), 0.75 + 0.2 * (i % 2), [RED, OCHRE, 0xf2ead8, RED][i]];
      c.add(new THREE.OctahedronGeometry(1, 0).scale(0.11, long / 2, 0.035), color, place(x, 3.4 - long / 2, near(0.05), 0, near(0.4), s * 0.06));
      c.add(new THREE.OctahedronGeometry(1, 0).scale(0.08, long / 6, 0.04), 0x3a1c18, place(x, 3.42 - long * 0.93, 0));
    }
    c.add(new THREE.ConeGeometry(0.09, 0.4, 5), 0xf2e4c0, place(s * 1.68, 3.5 + s * 0.08, 0, 0, 0, -s * Math.PI / 2));
  }
  for (let i = 0; i < 9; i++) { const [a, r] = [i * 0.7 + near(0.15), 0.85 + 0.2 * Math.random()]; c.add(new THREE.DodecahedronGeometry(0.26 + 0.12 * Math.random(), 0), STONE, place(Math.cos(a) * r, 0.08, Math.sin(a) * r, round(), round())); }
  return c.done();
}
let carved: THREE.BufferGeometry | null = null;
const BREATHS = 1.9;

/** Rises out of the ground at the middle of its root. The skull on top turns round and breathes over everything within `radius`. */
export class Totem {
  readonly root = new THREE.Group();
  private stands = new THREE.Group();
  private skull = new Ghost(1.25, true);
  private air = new Swarm(900);
  private paint = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 });
  private age = 0;

  constructor(private radius: number, private unit = 1) {
    const post = new THREE.Mesh(carved ??= carve(), this.paint);
    post.castShadow = true;
    post.userData.kept = true;
    this.skull.root.position.y = 4.55;
    this.stands.add(post, this.skull.root);
    this.stands.scale.setScalar(unit);
    this.root.add(this.stands, this.air.mesh);
  }

  move(dt: number, left: number) {
    const { unit, air, radius } = this;
    const was = this.age;
    this.age += dt;
    const t = this.age;
    const up = 1 - (1 - clamp(t / 0.28, 0, 1)) ** 3;
    const sinks = smoothstep(left, 0, 0.4);
    this.stands.position.y = (-6.4 * (1 - up) + (t < 0.45 ? 0.35 * Math.sin(clamp((t - 0.2) / 0.25, 0, 1) * Math.PI) : 0) - 6.4 * (1 - sinks)) * unit;
    const turn = t * 2.1;
    this.skull.root.rotation.y = turn;
    const breath = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * BREATHS / 2);
    this.skull.gape(0.35 + 0.6 * breath);
    this.root.updateWorldMatrix(true, false);
    const { x, y, z } = this.root.getWorldPosition(spot);
    if (was === 0 || (sinks < 1 && sinks > 0)) for (let n = was === 0 ? 46 : air.take('soil', 60, dt); n > 0; n--) {
      const [a, r, far, high] = [round(), (0.6 + 0.4 * Math.random()) * unit, (0.6 + 1.4 * Math.random()) * unit, (0.8 + 1.6 * Math.random()) * unit];
      air.send((k, out) => out.set(x + Math.cos(a) * (r + far * k), y + 0.1 * unit + high * 4 * k * (1 - k), z + Math.sin(a) * (r + far * k)), 0.4 + 0.3 * Math.random(), (0.12 + 0.14 * Math.random()) * unit, pick(SOIL));
    }
    if (up >= 1 && sinks >= 1) {
      // A stream out of the mouth that comes down in a wide sweep and curls along the ground out to the rim.
      const lips = 4.3 * unit;
      for (let n = air.take('mist', 520 * (0.45 + 0.55 * breath), dt); n > 0; n--) {
        const [a, far, swirl, low] = [turn + near(0.26), radius * (0.6 + 0.37 * Math.random()), 0.5 + 0.5 * Math.random(), (0.25 + 0.6 * Math.random()) * unit];
        air.send((k, out) => {
          const [r, q] = [0.75 * unit + (far - 0.75 * unit) * (1 - (1 - k) ** 2.3), a + swirl * k * k];
          out.set(x + Math.sin(q) * r, y + low + (lips - low) * (1 - smoothstep(k, 0, 0.6)) ** 1.4 + 0.5 * unit * smoothstep(k, 0.6, 1), z + Math.cos(q) * r);
        }, 0.9 + 0.5 * Math.random(), (0.13 + 0.17 * Math.random()) * unit, pick(MIST), pick(FADES));
      }
      for (let n = air.take('rim', 70, dt); n > 0; n--) {
        const [a, rise] = [round(), (0.8 + 1.4 * Math.random()) * unit];
        air.send((k, out) => out.set(x + Math.cos(a + k * 0.3) * radius * 0.97, y + 0.2 * unit + rise * k, z + Math.sin(a + k * 0.3) * radius * 0.97), 0.8 + 0.4 * Math.random(), (0.08 + 0.08 * Math.random()) * unit, pick(MIST), pick(FADES));
      }
    }
    air.move(dt);
  }

  dispose() { this.paint.dispose(); this.skull.dispose(); this.air.dispose(); }
}

// ---------------------------------------------------------------- R

const [RINGS, AROUND, HEAD] = [78, 13, 150];
/** How long it is, how high it hovers, and how long a scale takes to fall. */
const [LONG, HOVERS, FALLS] = [23, 9.2, 0.42];
const DROPS = 110;
/** How high one hovers that is up in the sky, and how wide a place it circles over as if it were as low as before. */
const [ALOFT, CIRCLES] = [19, 9];
const BACK = hues(0x7a2ae0, 0x7426d8, 0x8232e8);
const DIAMOND = hues(0xc484ff);
const BELLY = hues(0xa468f0);
interface Under { /** Where someone under it is, or null once they are gone. */ at: Place }
interface Drop { from: THREE.Vector3; to: () => THREE.Vector3; age: number; meant: boolean; spin: number }

/** It comes out of the staff at `mouth`, goes round over the middle of its root, and shakes every `every` seconds. Everyone in `under` gets a scale each time. */
export class Serpent {
  readonly root = new THREE.Group();
  private specks: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private shells: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private air = new Swarm(420);
  private drops: Drop[] = [];
  private age = 0;
  private noise = Array.from({ length: RINGS * AROUND + HEAD }, () => new THREE.Vector3(near(1), near(1), Math.random()));
  /** Where the head is made of, in its own size, looking along +z. */
  private face: Array<{ at: THREE.Vector3; big: number }> = [];

  private high: number;
  /** Half of how wide it circles. */
  private round: number;
  /** Light that falls from it over the whole place, for one high up. */
  private cone: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null;

  constructor(private radius: number, aloft: boolean, private every: number, private under: () => Under[], mouth: THREE.Vector3 | null = null, private unit = 1) {
    // Up there it is no bigger than ever, but what falls from it spreads out much wider.
    this.high = aloft ? ALOFT : HOVERS;
    this.round = (aloft ? CIRCLES : radius) * 0.58;
    if (aloft) {
      this.cone = new THREE.Mesh(new THREE.CylinderGeometry(this.round * 0.9, radius, ALOFT, 48, 1, true).translate(0, ALOFT / 2, 0), new THREE.MeshBasicMaterial({ color: 0xa050ff, transparent: true, forceSinglePass: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      this.cone.raycast = () => {};
      this.root.add(this.cone);
    }
    const paint = ghostly(0.5);
    const many = RINGS * AROUND + HEAD;
    this.specks = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0).scale(0.72, 0.42, 1.25), paint, many);
    this.shells = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0).scale(0.6, 0.16, 1), ghostly(0.7), DROPS);
    for (const m of [this.specks, this.shells]) {
      m.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(m.geometry.attributes.position.count * 3).fill(1), 3));
      m.frustumCulled = false;
      m.raycast = () => {};
      m.userData.own = true;
      m.setColorAt(0, BACK[0]);
    }
    this.specks.castShadow = true;
    this.shells.count = 0;
    this.start.copy(mouth ?? new THREE.Vector3(0, this.high * unit, 0));
    const tint = new THREE.Color();
    for (let i = 0; i < RINGS; i++) for (let j = 0; j < AROUND; j++) {
      const a = (j / AROUND) * 2 - 1 + 1 / AROUND; // 0 along the back, 1 and -1 under the belly
      const mark = Math.abs(a) < 0.34 * (1 - Math.abs(((i / 6) % 1) * 2 - 1)) + 0.02;
      this.specks.setColorAt(i * AROUND + j, tint.copy(pick(Math.abs(a) > 0.68 ? BELLY : mark ? DIAMOND : BACK)).multiplyScalar(0.92 + 0.16 * Math.random()));
    }
    for (let i = 0; i < HEAD; i++) {
      const at = new THREE.Vector3();
      let [big, color] = [0.2, pick(BACK)];
      if (i < 2) { at.set(i ? 0.56 : -0.56, 0.42, 0.8); big = 0.3; color = new THREE.Color(0xffffff); }
      else if (i < 6) { at.set((i % 2 ? 1 : -1) * 0.34, -0.32 - 0.24 * (i > 3 ? 1 : 0), 1.72); big = i > 3 ? 0.11 : 0.15; color = new THREE.Color(0xfff0ff); }
      else if (i < 14) { const k = (i - 6) / 7; at.set((i % 2 ? 1 : -1) * 0.2 * Math.max(0, k - 0.55), -0.42 - 0.1 * k, 1.7 + 1.1 * k); big = 0.09; color = new THREE.Color(0xff5ac8); }
      else {
        // A wedge: broad over the eyes, narrow at the snout. The lower third of it is the jaw, which hangs open.
        const q = (i - 14) / (HEAD - 14);
        const jaw = q > 0.7;
        const [u, a] = [(i * 0.618) % 1, i * 2.39996];
        const wide = 0.92 * (1 - 0.55 * smoothstep(u, 0.25, 1)) * smoothstep(u, -0.35, 0.2);
        at.set(Math.cos(a) * wide, (jaw ? -0.42 - 0.38 * u : 0.14) + Math.sin(a) * (jaw ? 0.13 : 0.42 * (1 - 0.45 * u)), -0.7 + 2.5 * u * (jaw ? 0.88 : 1));
        big = 0.25;
        color = pick(jaw ? BELLY : Math.sin(a) > 0.75 && u < 0.6 ? DIAMOND : BACK);
      }
      this.face.push({ at, big });
      this.specks.setColorAt(RINGS * AROUND + i, tint.copy(color).multiplyScalar(i < 14 ? 1.2 : 0.85 + 0.3 * Math.random()));
    }
    this.root.add(this.specks, this.shells, this.air.mesh);
  }

  private start = new THREE.Vector3();
  /** Its way through the air, `u` along it: out of the staff, up, and then round and round. */
  private way(u: number, out: THREE.Vector3) {
    const r = this.round / this.unit;
    const a = u / r + 0.6;
    out.set(Math.cos(a) * r + 0.7 * Math.cos(u * 0.75), this.high + 0.95 * Math.sin(u * 0.42), Math.sin(a) * r + 0.7 * Math.sin(u * 0.62)).multiplyScalar(this.unit);
    const k = smoothstep(u, 0, 13);
    if (k < 1) { out.lerp(this.start, 1 - k); out.y += Math.sin(k * Math.PI) * 1.6 * this.unit; }
    return out;
  }

  /** `left` is until it is gone. */
  move(dt: number, left: number) {
    const { unit, every, air } = this;
    const was = this.age;
    this.age += dt;
    const t = this.age;
    // Out of the staff in a rush, and then slowly round.
    const ahead = LONG * 1.25 * (1 - (1 - clamp(t / 0.85, 0, 1)) ** 2) + 5.2 * t;
    const goes = 1 - smoothstep(left, 0, 0.55);
    if (this.cone) this.cone.material.opacity = 0.075 * smoothstep(t, 0.4, 1) * (1 - goes);
    // It shakes right before each time that its scales strike.
    const beat = ((t + FALLS + 0.12) % every) / every;
    const shake = t > 0.35 && !goes ? Math.exp(-(((beat - 0.12) / 0.2) ** 2)) + 0.12 : 0.05;
    const [pose, turn, p, q, tangent, side, up, at] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const basis = new THREE.Matrix4();
    const frame = (s: number) => {
      const u = ahead - s;
      this.way(u, p);
      this.way(u + 0.3, q);
      tangent.subVectors(q, p);
      if (tangent.lengthSq() < 1e-6) tangent.set(0, 1, 0.01);
      tangent.normalize();
      side.set(0, 1, 0).cross(tangent).normalize();
      up.crossVectors(tangent, side);
      p.addScaledVector(side, Math.sin(s * 1.5 - t * 46) * 0.34 * shake * unit * Math.min(1, 0.3 + s / 6));
      p.y += 0.12 * unit * Math.sin(t * 2 + s * 0.4);
      basis.makeBasis(side, up, tangent);
      turn.setFromRotationMatrix(basis);
      return u;
    };
    for (let i = 0; i < RINGS; i++) {
      const k = i / (RINGS - 1);
      const s = 0.9 + k * LONG;
      const out = smoothstep(frame(s), 0, 2);
      // Thin at the neck, spread out into a hood behind the head, and a long tail.
      const hood = smoothstep(k, 0.015, 0.07) * (1 - smoothstep(k, 0.1, 0.24));
      const thick = (0.55 + 0.45 * smoothstep(k, 0.1, 0.4)) * (1 - smoothstep(k, 0.5, 1.02)) ** 0.8 * unit * out;
      for (let j = 0; j < AROUND; j++) {
        const n = i * AROUND + j;
        const w = this.noise[n];
        const a = ((j + (i % 2 ? 0.5 : 0)) / AROUND) * Math.PI * 2 - Math.PI + Math.PI / AROUND;
        const loose = 1 + 0.07 * w.x + goes * (1.5 + 4 * w.z);
        at.copy(p).addScaledVector(side, Math.sin(a) * thick * (1 + 1.5 * hood) * loose).addScaledVector(up, Math.cos(a) * thick * (1 - 0.45 * hood) * loose);
        const big = (0.12 + 0.2 * Math.min(1, thick / unit)) * (1 + 0.35 * hood) * (1 + 0.2 * w.y) * unit * out * (1 - goes);
        this.specks.setMatrixAt(n, pose.compose(at, turn, size.setScalar(Math.max(0.0001, big))));
      }
    }
    frame(0);
    const bite = 1 + 0.25 * Math.sin(t * 6);
    this.face.forEach(({ at: f, big }, i) => {
      const w = this.noise[RINGS * AROUND + i];
      const low = f.y < -0.3 && i >= 14 ? bite : 1;
      at.copy(p).addScaledVector(side, f.x * 1.9 * unit * (1 + goes * 5 * w.z)).addScaledVector(up, (f.y * low + 0.1) * 1.8 * unit).addScaledVector(tangent, f.z * 1.9 * unit);
      this.specks.setMatrixAt(RINGS * AROUND + i, pose.compose(at, turn, size.setScalar(Math.max(0.0001, big * 1.75 * unit * smoothstep(t, 0, 0.25) * (1 - goes)))));
    });
    this.specks.instanceMatrix.needsUpdate = true;

    // ---- its scales
    this.root.updateWorldMatrix(true, false);
    const home = this.root.getWorldPosition(new THREE.Vector3());
    const shed = (to: () => THREE.Vector3, meant: boolean, wait = 0) => {
      const from = new THREE.Vector3();
      frame(2 + Math.random() * (LONG - 7));
      from.copy(p).add(home).add(at.set(near(0.4), -0.6, near(0.4)).multiplyScalar(unit));
      if (this.drops.length < DROPS) this.drops.push({ from, to, age: -wait, meant, spin: round() });
    };
    const next = Math.floor((t + FALLS) / every);
    if (next > Math.floor((was + FALLS) / every) && t > 0.02 && left > FALLS * 0.5) this.under().forEach(({ at: whose }, i) => {
      const last = whose()?.clone();
      if (last) shed(() => { const now = whose(); if (now) last.copy(now); return last; }, true, (i % 6) * 0.035);
    });
    // Others that hit nobody, so that it rains over the whole place.
    if (t > 0.45 && !goes) for (let n = air.take('rain', 20 + 26 * shake, dt); n > 0; n--) {
      const [a, r] = [round(), this.radius * 0.94 * Math.sqrt(Math.random())];
      const to = home.clone().add(new THREE.Vector3(Math.cos(a) * r, 0.15 * unit, Math.sin(a) * r));
      shed(() => to, false);
    }
    this.drops = this.drops.filter((d) => {
      d.age += dt;
      if (d.age < FALLS) return true;
      const end = d.to();
      scatter(air, end, d.meant ? 16 : 4, (d.meant ? 1.5 : 0.7) * unit, (d.meant ? 1 : 0.7) * unit);
      return false;
    });
    this.shells.count = this.drops.length;
    this.shells.visible = this.drops.length > 0;
    this.drops.forEach((d, i) => {
      const k = Math.max(0, d.age / FALLS);
      const end = d.to();
      at.lerpVectors(d.from, end, k * k * 0.75 + k * 0.25);
      tangent.subVectors(end, d.from).normalize();
      turn.setFromUnitVectors(q.set(0, 0, 1), tangent).multiply(new THREE.Quaternion().setFromAxisAngle(q, d.spin + d.age * 14));
      this.shells.setMatrixAt(i, pose.compose(at.sub(home), turn, size.setScalar((d.meant ? 0.5 : 0.3) * unit * smoothstep(k, 0, 0.12))));
      this.shells.setColorAt(i, HOT[d.meant ? 2 : 3]);
      if (d.meant && dt > 0) trail(air, at.add(home), air.take(`t${i}`, 40, dt), 0.45 * unit, 0.6);
    });
    if (this.drops.length) { sendFirst(this.shells.instanceMatrix, this.drops.length * 16); sendFirst(this.shells.instanceColor!, this.drops.length * 3); }
    // Specks that come off it as it goes.
    if (!goes || goes < 0.6) for (let n = air.take('dust', 60, dt); n > 0; n--) { frame(Math.random() * LONG); trail(air, at.copy(p).add(home), 1, 0.7 * unit, -0.8); }
    air.move(dt);
  }

  dispose() { for (const m of [this.specks, this.shells]) { m.geometry.dispose(); m.material.dispose(); m.dispose(); } this.air.dispose(); }
}

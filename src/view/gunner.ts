// Bram: two barrels that spit fire and smoke, spent shells, a burst of pellets, flasks that blow up or are poured down the barrels, and one very long shot.
import * as THREE from 'three';
import { cutOut } from './brawler';
import type { Act } from './captain';
import { hues, pick, Swarm } from './swarm';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
/** Seconds into W at which the flask leaves the hand, and into R at which he fires. They fit the moves in bram.py. */
export const TOSSES = 0.42;
export const FIRES = 0.8;
/** Seconds into the moves at which the first barrel goes off, then the second, and both together. */
const [ONE, BOTH] = [0.35, 0.5];
/** When he breaks the gun open and the empty shells jump out. */
const OPENS: Record<string, number> = { Shot_B: 0.78, Buckshot: 0.05 };
/** Between when he pours, and when the barrels take fire. */
const POURS: [number, number] = [0.3, 0.64];
const LIGHTS = 0.5;

const FLAME = hues(0xffffff, 0xfff2b8, 0xffd25a, 0xff9a2a, 0xff5a1a);
const EMBERS = hues(0xffd25a, 0xff9a2a, 0xff5a1a, 0xe0320c);
const SMOKE = hues(0xb8aea2, 0x9a9088, 0x7c746e, 0x625b57);
const LEAD = hues(0xfff6d8, 0xffdc8a, 0xd8b070);
/** What is in his flasks. */
const BREW = hues(0xfffbd8, 0xffe27a, 0xffc02a, 0xff8a1a, 0xff4a1a);
const GLASS = hues(0xffffff, 0xd8f4e8, 0x9ad8c4);

/** The barrels as their bone sees them: which way they point, which way is up, and how far along the shells go in and the shots come out. */
const AHEAD = new THREE.Vector3(-0.669, 0, 0.743);
const ABOVE = new THREE.Vector3(0.743, 0, 0.669);
const [BREECH, MUZZLE, HIGH, APART] = [0.04, 0.694, 0.072, 0.074];

const UP = new THREE.Vector3(0, 1, 0);
const spot = new THREE.Vector3();
const way = new THREE.Vector3();
const size = new THREE.Vector3();
const near = (n: number) => (Math.random() - 0.5) * 2 * n;
const round = () => Math.random() * Math.PI * 2;
/** Fast at first, then slower and slower. */
const slows = (k: number) => 1 - (1 - k) ** 2.4;
const light = (color: number, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, forceSinglePass: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });

/** Fire that shoots out ahead, and smoke that rolls after it. `big` is 1 for a single barrel. */
function blast(fire: Swarm, smoke: Swarm, from: THREE.Vector3, dir: THREE.Vector3, big: number, unit: number) {
  const side = new THREE.Vector3().crossVectors(dir, UP).normalize();
  const up = new THREE.Vector3().crossVectors(side, dir);
  const spray = (far: number, wide: number) => {
    const [a, r] = [round(), Math.sqrt(Math.random()) * wide];
    return dir.clone().multiplyScalar(far).addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).multiplyScalar(unit);
  };
  for (let i = 0; i < 34 * big; i++) {
    const [at, go] = [from.clone(), spray(lerp(0.6, 3.4, Math.random()) * big ** 0.5, 0.75 * big ** 0.5)];
    fire.send((k, out) => out.copy(at).addScaledVector(go, slows(k)), 0.1 + Math.random() * 0.14, (0.16 + Math.random() * 0.2) * unit * big ** 0.35, pick(FLAME));
  }
  for (let i = 0; i < 20 * big; i++) {
    const [at, go, rise] = [from.clone(), spray(lerp(0.5, 2.6, Math.random()) * big ** 0.5, 0.7 * big ** 0.5), (0.5 + Math.random()) * unit];
    smoke.send((k, out) => out.copy(at).addScaledVector(go, slows(k)).addScaledVector(UP, rise * k * k), 0.5 + Math.random() * 0.45, (0.16 + Math.random() * 0.2) * unit * big ** 0.3, pick(SMOKE));
  }
  for (let i = 0; i < 12 * big; i++) {
    const [at, go] = [from.clone(), spray(lerp(2, 5, Math.random()), 1.8)];
    fire.send((k, out) => out.copy(at).addScaledVector(go, slows(k)).addScaledVector(UP, -1.8 * unit * k * k), 0.25 + Math.random() * 0.3, 0.07 * unit, pick(EMBERS));
  }
}

const swarms = (fire = 420, smoke = 220) => {
  const all = { fire: new Swarm(fire, true, new THREE.OctahedronGeometry(1, 0).scale(0.45, 1.7, 0.45)), smoke: new Swarm(smoke, false, new THREE.IcosahedronGeometry(0.9, 0)) };
  return { ...all, meshes: [all.smoke.mesh, all.fire.mesh], move(dt: number) { all.fire.move(dt); all.smoke.move(dt); } };
};

interface Shell { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>; go: THREE.Vector3; spin: THREE.Vector3; age: number; lies: boolean }
/** How long an empty shell stays on the ground, and how long it then takes to fade, in seconds. */
const LITTER = { stays: 6, fades: 0.8 };

export class Gunner {
  /** How many barrels are empty. The second shot is the one he reloads after. */
  spent = 0;
  private puffs = swarms();
  private barrels: THREE.Object3D;
  private flask: THREE.Object3D;
  private glow: THREE.SkinnedMesh;
  private primed = 0;
  /** How hot the last shot has left the barrels, 0 to 1. */
  warm = 0;
  private clip = '';
  private time = -1;
  private shells: Shell[] = [];
  private shell: THREE.BufferGeometry | null = null;

  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh, private paint: THREE.Material) {
    this.barrels = body.getObjectByName('barr')!;
    this.flask = body.getObjectByName('flk')!;
    this.glow = this.heat();
    body.add(...this.puffs.meshes);
  }

  /** The barrels once more, in light, to lay over them while they burn. */
  private heat(): THREE.SkinnedMesh {
    const { skin } = this;
    const { attributes, index } = skin.geometry;
    const bone = skin.skeleton.bones.indexOf(this.barrels as THREE.Bone);
    const { skinIndex, skinWeight, position } = attributes;
    const on = (v: number) => [0, 1, 2, 3].some((k) => skinIndex.getComponent(v, k) === bone && skinWeight.getComponent(v, k) > 0.5);
    const list: number[] = [];
    const count: number = skin.geometry.userData.shown ?? index?.count ?? position.count;
    for (let i = 0; i < count; i += 3) {
      const tri = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k));
      if (tri.every(on)) list.push(...tri);
    }
    const shape = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'skinIndex', 'skinWeight']) shape.setAttribute(name, attributes[name]);
    shape.setIndex(list);
    const paint = light(0xff7a1a, 0);
    paint.side = THREE.FrontSide;
    paint.polygonOffset = true;
    paint.polygonOffsetFactor = paint.polygonOffsetUnits = -2;
    const mesh = new THREE.SkinnedMesh(shape, paint);
    mesh.bind(skin.skeleton, skin.bindMatrix);
    mesh.position.copy(skin.position);
    mesh.quaternion.copy(skin.quaternion);
    mesh.scale.copy(skin.scale);
    mesh.frustumCulled = mesh.visible = false;
    mesh.boundingSphere = skin.boundingSphere;
    mesh.raycast = () => {};
    mesh.userData.own = true;
    skin.parent!.add(mesh);
    return mesh;
  }

  /** How big he stands compared to the game, so that the smoke fits in the studio too. */
  private get unit() { return this.body.getWorldScale(size).x / 3.46; }
  /** The attack that comes next: one barrel, or the other and then the reload. */
  next() { return this.spent ? 'Shot_B' : 'Shot_A'; }
  /** The barrels burn with what he poured into them. */
  get hot() { return this.primed > 0 && this.primed < Gunner.LASTS - LIGHTS; }
  static readonly LASTS = 5;

  private along(far: number, side: number, out: THREE.Vector3) {
    return this.barrels.localToWorld(out.copy(AHEAD).multiplyScalar(far).addScaledVector(ABOVE, HIGH).add(spot.set(0, side * APART, 0)));
  }
  /** Where shots come out on the board: of one barrel, 1 or -1, or between the two. */
  muzzle(side = 0, out = new THREE.Vector3()) { return this.along(MUZZLE, side, out); }
  private points(out = new THREE.Vector3()) { return out.copy(AHEAD).transformDirection(this.barrels.matrixWorld); }
  hand(out = new THREE.Vector3()) { return this.flask.getWorldPosition(out); }

  /** The flask he has just let go of. What it is made of is his, so don't throw that away. */
  loose(): THREE.Group {
    const mesh = new THREE.Mesh(cutOut(this.skin, 'flk').shape, this.paint);
    mesh.castShadow = true;
    mesh.userData.kept = true;
    const root = new THREE.Group();
    root.scale.setScalar(this.body.getWorldScale(size).x);
    root.add(mesh);
    return root;
  }

  cast(slot: string) { if (slot === 'e') this.primed = Gunner.LASTS; }

  calm() {
    this.primed = this.warm = 0;
    this.spent = 0;
    this.time = -1;
    this.puffs.fire.clear();
    this.puffs.smoke.clear();
    for (const s of this.shells) this.clear(s);
    this.shells = [];
  }

  private clear(s: Shell) { s.mesh.removeFromParent(); if (s.mesh.material !== SHELL) s.mesh.material.dispose(); }

  /** Two empty shells jump out over his shoulder. */
  private eject(unit: number) {
    this.shell ??= shellShape();
    this.body.updateWorldMatrix(true, false);
    const back = new THREE.Vector3(0, 0, -1).transformDirection(this.body.matrixWorld);
    const aside = new THREE.Vector3(-1, 0, 0).transformDirection(this.body.matrixWorld);
    for (const side of [1, -1]) {
      const mesh = new THREE.Mesh(this.shell, SHELL);
      mesh.userData.own = true;
      mesh.raycast = () => {};
      this.along(BREECH, side, mesh.position);
      this.shells.push({ mesh, age: 0, lies: false, go: back.clone().multiplyScalar(2 + Math.random()).addScaledVector(aside, 2 + side + Math.random()).addScaledVector(UP, 7 + Math.random() * 2).multiplyScalar(unit), spin: new THREE.Vector3(near(14), near(6), near(14)) });
      // On the board itself, so that it stays behind when he walks on.
      let board = this.body;
      while (board.parent) board = board.parent;
      board.add(mesh);
      mesh.scale.setScalar(this.body.getWorldScale(size).x);
    }
  }

  /** Call each frame after the moves. */
  move(dt: number, down: boolean, name: string, time: number) {
    this.body.updateWorldMatrix(true, true);
    const clip = name.replace(/ (upper|legs)$/, '');
    const was = clip === this.clip && time >= this.time ? this.time : -1;
    const due = (s: number) => time >= s && was < s;
    const { unit } = this;
    const fire = (side: number, big: number) => { this.warm = 1; blast(this.puffs.fire, this.puffs.smoke, this.muzzle(side), this.points(way), big, unit); };
    if (!down && time < 2.2) {
      if (clip === 'Shot_A' && due(ONE)) fire(1, this.hot ? 2.4 : 1.7);
      if (clip === 'Shot_B' && due(ONE)) fire(-1, this.hot ? 2.4 : 1.7);
      if (clip === 'Buckshot' && due(BOTH)) { fire(1, 2.2); fire(-1, 2.2); }
      if (clip === 'Long_Shot' && due(FIRES)) { fire(1, 2.6); fire(-1, 2.6); }
      if (OPENS[clip] && due(OPENS[clip])) this.eject(unit);
      if (clip === 'Prime') this.pour(dt, time, unit);
    }
    this.clip = clip;
    this.time = time;
    this.primed = down ? 0 : Math.max(0, this.primed - dt);
    this.warm = down ? 0 : Math.max(0, this.warm - dt / 2.4);
    if (this.warm > 0) this.smoulder(dt, unit, clip);
    this.burn(dt, unit);
    this.puffs.move(dt);
    this.shells = this.shells.filter((s) => {
      // They must not outlast him.
      s.age += down ? dt * 4 : dt;
      if (!s.lies) {
        s.go.y -= 26 * unit * dt;
        s.mesh.position.addScaledVector(s.go, dt);
        s.mesh.rotation.x += s.spin.x * dt;
        s.mesh.rotation.y += s.spin.y * dt;
        s.mesh.rotation.z += s.spin.z * dt;
        const floor = 0.19 + 0.055 * unit;
        if (s.mesh.position.y < floor) {
          s.mesh.position.y = floor;
          // After the last hop it lies on its side.
          s.lies = Math.abs(s.go.y) < 3 * unit;
          if (s.lies) s.mesh.rotation.set(Math.PI / 2, 0, s.mesh.rotation.y);
          s.go.multiplyScalar(0.45).setY(Math.abs(s.go.y) * 0.8);
          s.spin.multiplyScalar(0.6);
        }
      }
      const left = (LITTER.stays + LITTER.fades - s.age) / LITTER.fades;
      if (left < 1) {
        if (s.mesh.material === SHELL) s.mesh.material = Object.assign(SHELL.clone(), { transparent: true });
        s.mesh.material.opacity = Math.max(0, left);
      }
      if (left > 0) return true;
      this.clear(s);
      return false;
    });
  }

  /** A stream from the neck of the flask into the open barrels, and a splash where it goes in. */
  private pour(dt: number, time: number, unit: number) {
    if (time < POURS[0] || time > POURS[1]) return;
    const neck = this.flask.localToWorld(new THREE.Vector3(0, 0.088, 0));
    for (let n = this.puffs.fire.take('pour', 230, dt); n > 0; n--) {
      const [from, to] = [neck.clone().add(way.set(near(0.03), 0, near(0.03)).multiplyScalar(unit)), this.along(BREECH, n % 2 ? 1 : -1, new THREE.Vector3())];
      const high = Math.max(from.y, to.y);
      this.puffs.fire.send((k, out) => out.lerpVectors(from, to, Math.sqrt(k)).setY(lerp(high, to.y, k * k)), 0.16, 0.11 * unit, pick(BREW));
    }
    for (let n = this.puffs.fire.take('splash', 60, dt); n > 0; n--) {
      const [at, a, r] = [this.along(BREECH, near(1), new THREE.Vector3()), round(), (0.2 + Math.random() * 0.4) * unit];
      this.puffs.fire.send((k, out) => out.set(at.x + Math.cos(a) * r * k, at.y + (1.6 * k - 2 * k * k) * r * 1.6, at.z + Math.sin(a) * r * k), 0.3, 0.06 * unit, pick(BREW));
    }
  }

  /** Thin smoke out of both muzzles after a shot, and out of the breech as well while he has the gun open. */
  private smoulder(dt: number, unit: number, clip: string) {
    const open = clip === 'Shot_B' && this.time > OPENS.Shot_B;
    for (let n = this.puffs.smoke.take('smoulder', (open ? 95 : 48) * this.warm, dt); n > 0; n--) {
      const at = this.along(open && Math.random() < 0.6 ? BREECH : MUZZLE, Math.random() < 0.5 ? 1 : -1, new THREE.Vector3());
      const [a, up, wave] = [round(), (1.5 + 1.3 * Math.random()) * unit, (0.12 + 0.14 * Math.random()) * unit];
      this.puffs.smoke.send((k, out) => out.set(at.x + Math.sin(a + k * 5) * wave * k * 2, at.y + up * k, at.z + Math.cos(a + k * 4) * wave * k * 2), 0.8 + 0.6 * Math.random(), (0.07 + 0.07 * Math.random()) * unit, pick(SMOKE));
    }
  }

  /** The barrels glow and drip flames for as long as his shots hit harder. */
  private burn(dt: number, unit: number) {
    const paint = this.glow.material as THREE.MeshBasicMaterial;
    const age = Gunner.LASTS - this.primed;
    const much = this.primed > 0 ? smoothstep(age, LIGHTS, LIGHTS + 0.4) * smoothstep(this.primed, 0, 0.5) : 0;
    this.glow.visible = much > 0 && this.skin.visible;
    paint.opacity = much * (0.42 + 0.12 * Math.sin(age * 13) + 0.06 * Math.sin(age * 31));
    if (!much) return;
    for (let n = this.puffs.fire.take('burn', 75 * much, dt); n > 0; n--) {
      const at = this.along(lerp(0.12, MUZZLE, Math.sqrt(Math.random())), near(1.3), new THREE.Vector3());
      const [x, y, z] = [near(0.35) * unit, (0.6 + Math.random() * 0.9) * unit, near(0.35) * unit];
      this.puffs.fire.send((k, out) => out.set(at.x + x * k, at.y + y * k, at.z + z * k), 0.3 + Math.random() * 0.3, (0.08 + Math.random() * 0.09) * unit, pick(FLAME));
    }
  }

  dispose() {
    this.puffs.fire.dispose();
    this.puffs.smoke.dispose();
    this.glow.geometry.dispose();
    (this.glow.material as THREE.Material).dispose();
    for (const s of this.shells) this.clear(s);
    this.shell?.dispose();
  }
}

const SHELL = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.6 });
function shellShape(): THREE.BufferGeometry {
  const line: Array<[number, number]> = [[0, 0], [0.03, 0], [0.03, 0.03], [0.026, 0.031], [0.026, 0.1], [0, 0.1]];
  const geo = new THREE.LatheGeometry(line.map(([x, y]) => new THREE.Vector2(x * 2, y * 2 - 0.1)), 8).toNonIndexed();
  const at = geo.attributes.position;
  const [brass, red] = hues(0xd8a03a, 0x9a1f22);
  const color: number[] = [];
  for (let i = 0; i < at.count; i += 3) {
    const c = (at.getY(i) + at.getY(i + 1) + at.getY(i + 2)) / 3 < -0.036 ? brass : red;
    for (let k = 0; k < 3; k++) color.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return geo;
}

// ---------------------------------------------------------------- what flies

/** Specks that follow paths as seen from whatever they are part of. */
function part(most: number, shape?: THREE.BufferGeometry) {
  const s = new Swarm(most, !!shape, shape);
  s.carried = true;
  return s;
}
const needle = (wide: number, long: number) => new THREE.OctahedronGeometry(1, 0).scale(wide, long, wide);
const FRONT = new THREE.Vector3(0, 0, 1);
const along = new THREE.Vector3();
/** Turns something so that it looks along `dir`. */
const points = (m: THREE.Object3D, dir: THREE.Vector3) => m.quaternion.setFromUnitVectors(FRONT, along.copy(dir).normalize());

/** Where a shot starts, for someone who stands closer to him than the end of his barrels: `far` is how near them it may be. */
export function before(muzzle: THREE.Vector3, him: { x: number; z: number }, at: { x: number; z: number }, far = 0.8) {
  const [gun, gap] = [Math.hypot(muzzle.x - him.x, muzzle.z - him.z), Math.hypot(at.x - him.x, at.z - him.z)];
  const k = Math.min(1, Math.max(0.1, gap - far) / Math.max(0.1, gun));
  muzzle.x = him.x + (muzzle.x - him.x) * k;
  muzzle.z = him.z + (muzzle.z - him.z) * k;
  return muzzle;
}

/** One shot of the gun, on its way to where `to` says they are by now, and the sparks where it hits. */
export function slug(from: THREE.Vector3, to: () => THREE.Vector3 | null, hot: boolean): Act {
  const root = new THREE.Group();
  const specks = part(120, needle(0.4, 1.8));
  const last = (to() ?? from).clone();
  const flight = Math.max(0.07, from.distanceTo(last) / 95);
  const wide = hot ? 0.28 : 0.2;
  const streak = new THREE.Mesh(new THREE.CylinderGeometry(wide, 0.02, 1, 6).rotateX(Math.PI / 2).translate(0, 0, -0.5), light(hot ? 0xff9a2a : 0xffe6a8, 0.9));
  root.add(streak, specks.mesh);
  let met = false;
  return {
    root, life: flight + 0.5,
    move(age, dt) {
      if (!met) last.copy(to() ?? last);
      const t = Math.min(1, age / flight);
      way.subVectors(last, from);
      const far = way.length();
      streak.visible = age < flight + 0.05;
      streak.position.lerpVectors(from, last, t);
      points(streak, way);
      streak.scale.z = Math.max(0.1, Math.min(hot ? 4.5 : 3, far * t));
      if (hot && t < 1) for (let n = specks.take('tail', 260, dt); n > 0; n--) {
        const at = streak.position.clone().addScaledVector(way, (-Math.random() * 1.5) / Math.max(1, far));
        const [x, y, z] = [near(0.5), 0.3 + Math.random() * 0.6, near(0.5)];
        specks.send((k, out) => out.set(at.x + x * k, at.y + y * k, at.z + z * k), 0.3, 0.13, pick(FLAME));
      }
      if (t >= 1 && !met) {
        met = true;
        sparks(specks, last, way.normalize(), hot ? 40 : 18, hot ? 2.4 : 1.6, hot ? FLAME : LEAD);
      }
      specks.move(dt);
    },
  };
}

/** Sparks that fly back from where something hit. */
function sparks(specks: Swarm, at: THREE.Vector3, dir: THREE.Vector3, many: number, far: number, colors: THREE.Color[]) {
  const from = at.clone().addScaledVector(dir, -0.6);
  for (let i = 0; i < many; i++) {
    const go = new THREE.Vector3().randomDirection().multiplyScalar(far * (0.4 + Math.random() * 0.6)).addScaledVector(dir, -far * 0.4);
    specks.send((k, out) => out.copy(from).addScaledVector(go, slows(k)).addScaledVector(UP, -1.6 * k * k), 0.18 + Math.random() * 0.24, 0.07 + Math.random() * 0.09, pick(colors));
  }
}

/** Q: pellets all across the arc, each with a tail, and the dirt they kick up where they end. The root is on the ground at his feet and looks along +z. */
export function buckshot(range: number, arc: number, from: THREE.Vector3): Act {
  const root = new THREE.Group();
  const [pellets, dirt] = [part(150, needle(0.45, 3.4)), part(220)];
  root.add(pellets.mesh, dirt.mesh);
  const fan = new THREE.Mesh(new THREE.RingGeometry(0.12, 1, 28, 1, Math.PI / 2 - arc / 2, arc).rotateX(-Math.PI / 2).rotateY(Math.PI), light(0xffb05a, 0));
  fan.position.y = 0.12;
  root.add(fan);
  let begun = false;
  return {
    root, life: 0.95,
    move(age, dt) {
      if (!begun) {
        begun = true;
        for (let i = 0; i < 74; i++) {
          const a = ((i + Math.random()) / 74 - 0.5) * arc;
          const far = range * (0.72 + Math.random() * 0.3);
          const end = new THREE.Vector3(Math.sin(a) * far, Math.random() ** 2 * 2.2, Math.cos(a) * far);
          const life = 0.13 + Math.random() * 0.09;
          pellets.send((k, out) => out.lerpVectors(from, end, 1 - (1 - k) ** 1.4), life, 0.1 + Math.random() * 0.07, pick(i % 3 ? LEAD : FLAME));
          for (let n = 0; n < 2; n++) {
            const [x, y, z, wait] = [near(0.9), 0.6 + Math.random() * 1.5, near(0.9), life * 0.8];
            const all = wait + 0.35 + Math.random() * 0.25;
            dirt.send((k, out) => {
              const t = clamp((k * all - wait) / (all - wait), 0, 1);
              out.set(end.x + x * t, t ? 0.1 + 4 * y * t * (1 - t) : -50, end.z + z * t);
            }, all, 0.12 + Math.random() * 0.14, pick(n ? SMOKE : EMBERS));
          }
        }
      }
      fan.scale.setScalar(range * Math.min(1, 0.35 + age * 6));
      fan.material.opacity = 0.4 * Math.max(0, 1 - age / 0.32);
      pellets.move(dt);
      dirt.move(dt);
    },
  };
}

/** W: the flask bursts, with its glass, what was in it and the smoke. The root is where it hit the ground. What is left goes on burning for `after` seconds. */
export function shatterFlask(radius: number, after = 1.5): Act {
  const root = new THREE.Group();
  const [brew, glass, smoke] = [part(520), part(70, new THREE.TetrahedronGeometry(1, 0).scale(0.5, 1.6, 0.5)), part(120, new THREE.IcosahedronGeometry(0.9, 0))];
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2), light(0xffc02a));
  const pool = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), light(0xff7a1a, 0));
  ring.position.y = 0.16;
  pool.position.y = 0.1;
  root.add(pool, ring, brew.mesh, glass.mesh, smoke.mesh);
  let begun = false;
  return {
    root, life: after + 0.6,
    move(age, dt) {
      if (!begun) {
        begun = true;
        for (let i = 0; i < 330; i++) {
          const [a, far, high] = [round(), radius * Math.sqrt(Math.random()) * 1.02, Math.random() ** 1.6 * 5.2 + 0.4];
          const [x, z] = [Math.cos(a) * far, Math.sin(a) * far];
          brew.send((k, out) => out.set(x * slows(k), 0.2 + 4 * high * k * (1 - k), z * slows(k)), 0.45 + Math.random() * 0.45, 0.14 + Math.random() * 0.22, pick(BREW));
        }
        for (let i = 0; i < 44; i++) {
          const [a, far, high] = [round(), radius * (0.3 + Math.random() * 0.8), 1 + Math.random() * 3];
          glass.send((k, out) => out.set(Math.cos(a) * far * k, 0.2 + 4 * high * k * (1 - k), Math.sin(a) * far * k), 0.4 + Math.random() * 0.35, 0.1 + Math.random() * 0.1, pick(GLASS));
        }
        for (let i = 0; i < 46; i++) {
          const [a, far, high] = [round(), radius * 0.6 * Math.random(), 1.5 + Math.random() * 4];
          smoke.send((k, out) => out.set(Math.cos(a) * far * slows(k), 0.4 + high * k, Math.sin(a) * far * slows(k)), 0.8 + Math.random() * 0.6, 0.25 + Math.random() * 0.35, pick(SMOKE));
        }
      }
      const lasts = clamp((after + 0.3 - age) * 2.5, 0, 1);
      for (let n = age < after ? brew.take('burn', 95, dt) : 0; n > 0; n--) {
        const [a, far, high] = [round(), radius * Math.sqrt(Math.random()) * 0.95, 0.5 + Math.random()];
        const [x, z] = [Math.cos(a) * far, Math.sin(a) * far];
        brew.send((k, out) => out.set(x, 0.1 + high * k, z), 0.4 + Math.random() * 0.3, 0.1 + Math.random() * 0.14, pick(BREW));
      }
      ring.scale.setScalar(radius * slows(clamp(age / 0.3, 0, 1)));
      ring.material.opacity = Math.max(0, 1 - age / 0.4);
      pool.scale.setScalar(radius * slows(clamp(age / 0.25, 0.05, 1)));
      pool.material.opacity = 0.34 * lasts * (0.85 + 0.15 * Math.sin(age * 19));
      for (const s of [brew, glass, smoke]) s.move(dt);
    },
  };
}

/** R: a thin line that finds its mark while he aims, and then one shot straight down it. `on` is false once he has fallen. */
export function longShot(muzzle: () => THREE.Vector3 | null, mark: () => THREE.Vector3 | null, on: () => boolean): Act {
  const root = new THREE.Group();
  const specks = part(420, needle(0.45, 1.6));
  const smoke = part(120, new THREE.IcosahedronGeometry(0.9, 0));
  const rod = (wide: number) => new THREE.CylinderGeometry(wide, wide, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  const line = new THREE.Mesh(rod(0.045), light(0xff3a1a, 0));
  const core = new THREE.Mesh(rod(0.2), light(0xfff6d8, 0));
  const beam = new THREE.Mesh(rod(0.46), light(0xff8a2a, 0));
  const aim = new THREE.Group();
  const paint = light(0xff3a1a, 0);
  for (let i = 0; i < 4; i++) {
    aim.add(new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 10, 1, i * Math.PI / 2 + 0.25, Math.PI / 2 - 0.5), paint));
    const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.07).translate(0.95, 0, 0), paint);
    tick.rotation.z = (i * Math.PI) / 2;
    aim.add(tick);
  }
  const wave = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 36), light(0xffc02a, 0));
  root.add(line, beam, core, aim, wave, specks.mesh, smoke.mesh);
  const [from, to, dir] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(0, 0, 1)];
  let [fired, off] = [false, false];
  const lay = (m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) => { m.position.copy(a); points(m, along.subVectors(b, a)); m.scale.set(m.scale.x, m.scale.y, Math.max(0.01, a.distanceTo(b))); };
  return {
    root, life: FIRES + 1.1,
    move(age, dt) {
      if (!fired) {
        off ||= !on();
        const [a, b] = [muzzle(), mark()];
        if (a) from.copy(a);
        if (b) to.copy(b);
        dir.subVectors(to, from).normalize();
      }
      const ready = smoothstep(age, 0.18, 0.55);
      const aims = !fired && !off && age < FIRES;
      line.visible = aim.visible = aims;
      line.material.opacity = 0.75 * ready;
      paint.opacity = 0.95 * ready;
      lay(line, from, to);
      // It hangs in front of them, facing him, and closes in.
      aim.position.copy(to).addScaledVector(dir, -1.3);
      points(aim, along.copy(dir).negate());
      aim.rotateZ(lerp(1.6, 0, ready));
      aim.scale.setScalar(lerp(3.6, 1.35, smoothstep(age, 0.18, FIRES)));
      if (!fired && !off && age >= FIRES) {
        fired = true;
        const far = from.distanceTo(to);
        sparks(specks, to, dir, 110, 4.2, FLAME);
        for (let i = 0; i < Math.min(220, far * 9); i++) {
          const [d, a, r] = [Math.random() * far, round(), 0.25 + Math.random() * 0.5];
          const at = from.clone().addScaledVector(dir, d);
          const [x, y, z] = [Math.cos(a) * r * -dir.z, Math.sin(a) * r, Math.cos(a) * r * dir.x];
          (i % 2 ? specks : smoke).send((k, out) => out.set(at.x + x * k, at.y + y * k + 0.5 * k * k, at.z + z * k), 0.35 + Math.random() * 0.55, 0.1 + Math.random() * 0.12, pick(i % 2 ? EMBERS : SMOKE));
        }
      }
      const past = fired ? age - FIRES : -1;
      beam.visible = core.visible = past >= 0 && past < 0.3;
      wave.visible = past >= 0 && past < 0.35;
      if (beam.visible) {
        const thin = Math.max(0.02, 1 - past / 0.3);
        // The tail follows the bullet.
        spot.copy(from).lerp(to, clamp((past - 0.05) / 0.25, 0, 0.98));
        for (const m of [beam, core]) { m.scale.x = m.scale.y = thin; lay(m, spot, to); }
        beam.material.opacity = 0.6 * thin;
        core.material.opacity = thin;
      }
      wave.position.copy(to).addScaledVector(dir, -1);
      points(wave, along.copy(dir).negate());
      wave.scale.setScalar(0.5 + 3.4 * slows(clamp(past / 0.35, 0, 1)));
      wave.material.opacity = clamp(1 - past / 0.35, 0, 1) * 0.9;
      specks.move(dt);
      smoke.move(dt);
    },
  };
}

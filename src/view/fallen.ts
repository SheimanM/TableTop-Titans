// Sythar: footsteps burnt into the ground by feet nobody can see, a poisonous flame in the lantern, and the specks that every spell of his is made of.
import * as THREE from 'three';
import { flare, glaze, type Glaze } from './glaze';
import { light } from './orb';
import { hues, pick, Swarm } from './swarm';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
/** Each of these can go on its own. */
export const BLIGHT = {
  /** Footsteps branded into the ground. */ steps: true,
  /** The flame in the lantern sheds sparks. */ flame: true,
  /** The cracks in his skin flare up while E drains someone. */ cracks: true,
};
/** Reach of Q in the model's own size, and seconds the pulse takes to get there. */
const [PULSE, SPREADS] = [2.43, 0.5];
/** From when to when: the beat of the wing during W, the life drawn out during E and the ring during R. They fit the moves in sythar.py. */
const [GUST, DRAWN, RINGS]: Array<[number, number]> = [[0.22, 0.46], [0.16, 0.86], [0.12, 1.2]];
/** Where the flame is, below the hook. */
const FLAME = 0.185;

const TOXIC = hues(0xf2ffc8, 0xc4ff7a, 0x7be84e, 0x3fae3a, 0x1f6b34);
/** The palm is darker than the fingers that close in front of it, and those are brightest at the tips. */
const PALM = hues(0x1f6b34, 0x14472a, 0x2a8a3a);
const LIFE = hues(0xffffff, 0xd6ffe4, 0x8affc0, 0x4ae0a0);
/** The number of the green in his cracks on the color chart. */
const SICK = 81;
/** How high up his hat begins, in the model's own size. */
const HAT = 1.84;
const spot = new THREE.Vector3();
const flame = new THREE.Vector3();
const size = new THREE.Vector3();
const round = () => Math.random() * Math.PI * 2;

// ---------------------------------------------------------------- footsteps

/** The mark of a bare foot, `left` or right, pointing along +z. */
function sole(left: boolean, grow: number): THREE.BufferGeometry {
  const side = left ? 1 : -1;
  const shape = new THREE.Shape();
  const line: Array<[number, number]> = [[-0.03, -0.13], [0.025, -0.13], [0.043, -0.09], [0.04, -0.04], [0.035, 0.0], [0.05, 0.05], [0.058, 0.09], [0.04, 0.125], [-0.03, 0.125], [-0.052, 0.09], [-0.045, 0.04], [-0.02, 0.0], [-0.03, -0.05], [-0.045, -0.095]];
  line.forEach(([x, z], i) => shape[i ? 'lineTo' : 'moveTo']((x * side) + Math.sign(x * side) * grow, -(z + Math.sign(z) * grow)));
  const toes = [[-0.043, 0.16, 0.021], [-0.012, 0.167, 0.015], [0.014, 0.162, 0.014], [0.036, 0.152, 0.012], [0.054, 0.137, 0.011]].map(([x, z, r]) => {
    const toe = new THREE.Shape();
    toe.absarc(x * side, -z, r + grow, 0, Math.PI * 2);
    return toe;
  });
  return new THREE.ShapeGeometry([shape, ...toes], 5).rotateX(-Math.PI / 2);
}
interface Step { root: THREE.Group; ember: THREE.MeshBasicMaterial; burn: THREE.MeshBasicMaterial; age: number }
/** Glowing footsteps that burn out. `shape` draws the mark of the left or the right foot, a little wider by `grow` for its rim. */
export class Brands {
  readonly root = new THREE.Group();
  private steps: Step[] = [];
  private shapes: THREE.BufferGeometry[][];
  private hot: THREE.Color;
  private core: THREE.Color;
  private burnt: THREE.Color;

  /** `lasts` is for how many seconds a step glows, and for how many its mark stays. */
  constructor(shape: (left: boolean, grow: number) => THREE.BufferGeometry = sole, colors = { hot: 0xc8ff70, core: 0x3fae3a, burnt: 0x0a0f08 }, private lasts = [0.9, 4.5]) {
    this.shapes = [true, false].map((left) => [shape(left, 0.013), shape(left, 0)]);
    [this.hot, this.core, this.burnt] = [colors.hot, colors.core, colors.burnt].map((c) => new THREE.Color(c));
  }

  step(x: number, z: number, facing: number, left: boolean, unit: number) {
    const paint = () => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false });
    const [ember, burn] = [paint(), paint()];
    const root = new THREE.Group();
    this.shapes[left ? 0 : 1].forEach((shape, i) => {
      const m = new THREE.Mesh(shape, i ? burn : ember);
      m.renderOrder = 1 + i;
      m.position.y = i * 0.004;
      m.raycast = () => {};
      m.userData.own = true;
      root.add(m);
    });
    root.position.set(x, 0, z);
    root.rotation.y = facing;
    root.scale.setScalar(unit * 1.25);
    this.root.add(root);
    this.steps.push({ root, ember, burn, age: 0 });
  }

  /** `ground` is where the board is, and `slide` how fast it passes under someone who walks in place. */
  move(dt: number, ground: number, slide: number) {
    this.root.updateWorldMatrix(true, false);
    this.root.matrixAutoUpdate = false;
    this.root.matrix.copy(this.root.parent!.matrixWorld).invert();
    this.steps = this.steps.filter((s) => {
      s.age += dt;
      s.root.position.z += slide * dt;
      s.root.position.y = ground;
      const heat = Math.max(0, 1 - s.age / this.lasts[0]);
      const left = Math.min(1, (1 - s.age / this.lasts[1]) * 2.2);
      // The rim goes from glowing to scorched, and the middle is burnt from the start.
      s.ember.color.copy(this.burnt).lerp(this.hot, heat ** 0.7);
      s.ember.opacity = lerp(0.35, 1, heat) * left;
      s.burn.color.copy(this.burnt).lerp(this.core, heat * heat * 0.6);
      s.burn.opacity = 0.72 * left;
      if (s.age < this.lasts[1]) return true;
      this.drop(s);
      return false;
    });
    this.root.updateMatrixWorld(true);
  }

  private drop(s: Step) { s.root.removeFromParent(); s.ember.dispose(); s.burn.dispose(); }
  clear() { this.steps.forEach((s) => this.drop(s)); this.steps = []; }
  dispose() { this.clear(); for (const pair of this.shapes) for (const g of pair) g.dispose(); }
}

// ---------------------------------------------------------------- him

export class Fallen {
  private specks = new Swarm(420);
  private brands = new Brands();
  private lantern: THREE.Object3D;
  private wing: THREE.Object3D[];
  private hand: THREE.Object3D;
  private feet: THREE.Object3D[];
  private fire: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private halo: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private spell: string | null = null;
  private since = 0;
  private aim: THREE.Vector3 | null = null;
  private age = Math.random() * 9;
  private pace: number | null = null;
  private lit = 1;
  /** How much the flame has been fed. */
  private fed = 0;

  private cracks: { core: Glaze; haze: Glaze; shine: ReturnType<typeof flare> } | null = null;
  private flares = 0;

  constructor(private body: THREE.Object3D, private skin?: THREE.SkinnedMesh) {
    const bone = (n: string) => body.getObjectByName(n)!;
    this.lantern = bone('lantern');
    this.wing = ['wingbl', 'wingcl'].map(bone);
    this.hand = bone('handslotl');
    this.feet = [bone('footl'), bone('footr')];
    this.fire = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), light(0x9dff5a, 0.2, 1));
    this.halo = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), light(0x54e060, 0, 0.42));
    // Taller towards the top, like a flame.
    const p = this.fire.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y > 0) p.setXYZ(i, p.getX(i) * (1 - y * 0.55), y * 1.9, p.getZ(i) * (1 - y * 0.55)); }
    for (const m of [this.fire, this.halo]) { m.userData.own = true; m.raycast = () => {}; body.add(m); }
    body.add(this.specks.mesh, this.brands.root);
    this.move(0, false);
  }

  /** `to` is the place or the enemy the spell is meant for. */
  cast(slot: string, to: THREE.Vector3 | null = null) { this.spell = slot; this.since = 0; this.aim = to && to.clone(); }

  calm() { this.spell = null; this.lit = 1; this.fed = 0; this.specks.clear(); this.brands.clear(); this.pace = null; }

  /** Where the flame is on the board right now. */
  flame(out = new THREE.Vector3()) {
    this.lantern.getWorldPosition(out);
    out.y -= FLAME * this.body.getWorldScale(size).x;
    return out;
  }

  /** Call each frame after the moves. `pace` is how far through a pair of steps he is, from 0 to 1, or null when he stands. */
  move(dt: number, down: boolean, pace: number | null = null, ground = 0.19, slide = 0) {
    this.since += dt;
    this.age += dt;
    const unit = this.body.getWorldScale(size).x;
    this.body.updateWorldMatrix(true, true);
    this.lit = clamp(this.lit + (down ? -dt / 0.45 : dt / 0.3), 0, 1);
    this.fed = Math.max(0, this.fed - dt * 1.6);
    this.burn(dt, unit, down);
    if (!down && this.spell) this.work(dt, unit);
    if (BLIGHT.steps && !down) this.walk(pace, unit);
    this.brands.move(dt, ground, slide);
    this.flareUp(dt, down);
    this.specks.move(dt);
  }

  private burn(dt: number, unit: number, down: boolean) {
    this.flame(flame);
    const t = this.age;
    const big = this.lit * (1 + 0.55 * this.fed);
    for (const [m, wide, high] of [[this.fire, 0.03, 0.052], [this.halo, 0.17, 0.17]] as const) {
      m.position.copy(this.body.worldToLocal(spot.copy(flame)));
      m.visible = this.lit > 0.01;
      const flick = m === this.fire ? 1 + 0.16 * Math.sin(t * 17) + 0.1 * Math.sin(t * 29) : 1 + 0.06 * Math.sin(t * 9);
      m.scale.set(wide * big, high * big * flick, wide * big);
      m.material.uniforms.shown.value = this.lit * (m === this.fire ? 0.95 : 0.75 + 0.25 * this.fed);
    }
    if (!BLIGHT.flame || down) return;
    for (let n = this.specks.take('flame', 9 + 40 * this.fed, dt); n > 0; n--) {
      const [x, y, z] = [flame.x + (Math.random() - 0.5) * 0.05 * unit, flame.y, flame.z + (Math.random() - 0.5) * 0.05 * unit];
      const [a, rise] = [round(), (0.18 + 0.16 * Math.random()) * unit];
      this.specks.send((k, out) => out.set(x + Math.sin(a + k * 5) * 0.025 * unit * (0.4 + k), y + rise * k, z + Math.cos(a + k * 4) * 0.025 * unit * (0.4 + k)), 0.7 + 0.5 * Math.random(), (0.008 + 0.009 * Math.random()) * unit, pick(TOXIC));
    }
  }

  /** Light runs through the cracks from the hand that drains up to his face. */
  private flareUp(dt: number, down: boolean) {
    const on = BLIGHT.cracks && !down && this.spell === 'e' && this.since > DRAWN[0] - 0.06 && this.since < DRAWN[1] + 0.1;
    this.flares = clamp(this.flares + (on ? dt / 0.14 : -dt / 0.45), 0, 1);
    if (down) this.flares = 0;
    if (BLIGHT.cracks && !this.cracks && this.skin) {
      const code = (much: string) => `
        float pulse = 0.5 + 0.5 * sin(age * 17.0 - length(home - vec3(0.6, 1.4, 0.0)) * 14.0);
        tint = mix(vec3(0.03, 0.62, 0.04), vec3(0.42, 1.0, 0.16), pulse);
        shown = lit * ${much};`;
      // Not the crosses on his hat and his robe, which have the same green.
      const mine = (t: { color: number; bone: string; mid: THREE.Vector3 }) => t.color === SICK && (/arm|hand|wrist/.test(t.bone) || (t.bone === 'head' && t.mid.y < HAT));
      const shine = flare(0x66ff50, 0.62);
      this.body.getObjectByName('head')!.add(shine.mesh);
      shine.mesh.position.set(0, 0.12, 0.05);
      this.cracks = { core: glaze(this.skin, mine, code('(0.9 + 0.1 * pulse)'), 0.0032), haze: glaze(this.skin, mine, code('(0.4 + 0.3 * pulse)'), 0.0075), shine };
    }
    if (!this.cracks) return;
    for (const g of [this.cracks.core, this.cracks.haze]) { g.lit.value = this.flares; g.age.value = this.age; g.mesh.visible = this.flares > 0; }
    this.cracks.shine.show(this.flares * (0.13 + 0.06 * Math.sin(this.age * 17)));
  }

  /** A mark each time the robe comes down on a foot that isn't there. */
  private walk(pace: number | null, unit: number) {
    const last = this.pace;
    this.pace = pace;
    if (pace === null) return;
    // The left one comes down at the start, the right one halfway.
    const left = last === null ? false : pace < last;
    const right = last !== null && last < 0.5 && pace >= 0.5;
    if (!left && !right) return;
    this.body.getWorldPosition(spot);
    const [cx, cz] = [spot.x, spot.z];
    this.body.getWorldDirection(size);
    const facing = Math.atan2(size.x, size.z);
    this.feet[left ? 0 : 1].getWorldPosition(spot);
    // Never farther aside than a foot would be.
    const ahead = (spot.x - cx) * Math.sin(facing) + (spot.z - cz) * Math.cos(facing) + 0.06 * unit;
    const side = (left ? 0.1 : -0.1) * unit;
    const [x, z] = [cx + Math.sin(facing) * ahead + Math.cos(facing) * side, cz + Math.cos(facing) * ahead - Math.sin(facing) * side];
    this.brands.step(x, z, facing, left, unit);
    for (let n = 0; n < 7; n++) {
      const [a, r, up] = [round(), (0.03 + 0.09 * Math.random()) * unit, (0.12 + 0.2 * Math.random()) * unit];
      this.specks.send((k, out) => out.set(x + Math.cos(a) * r * (1 + k), 0.25 + up * k, z + Math.sin(a) * r * (1 + k)), 0.4 + 0.4 * Math.random(), (0.008 + 0.01 * Math.random()) * unit, pick(TOXIC));
    }
  }

  private work(dt: number, unit: number) {
    const t = this.since;
    const now = ([from, to]: [number, number]) => t >= from && t < to;
    this.body.getWorldPosition(spot);
    const [x, y, z] = [spot.x, spot.y, spot.z];

    // Q: it runs out over the ground from his feet, in two waves.
    if (this.spell === 'q') for (const [at, many] of [[0.02, 130], [0.17, 80]]) if (t >= at && t - dt < at) for (let n = 0; n < many; n++) {
      const [a, far, high] = [(n / many) * Math.PI * 2 + 0.1 * Math.random(), PULSE * unit * (0.86 + 0.14 * Math.random()), (0.05 + 0.2 * Math.random()) * unit];
      this.specks.send((k, out) => {
        const r = far * Math.min(1, 1 - (1 - k) ** 2.2);
        out.set(x + Math.cos(a + 0.35 * k) * r, y + 0.03 * unit + high * Math.sin(Math.min(1, k * 1.15) * Math.PI), z + Math.sin(a + 0.35 * k) * r);
      }, SPREADS * (1.2 + 0.35 * Math.random()), (0.02 + 0.024 * Math.random()) * unit, pick(TOXIC));
    }

    // W: the wing throws a few of them at the place he cursed.
    if (this.spell === 'w' && now(GUST)) {
      const to = this.target(1.9, unit);
      for (let n = this.specks.take('gust', 170, dt); n > 0; n--) {
        const u = Math.random();
        const from = this.wing[0].getWorldPosition(new THREE.Vector3()).lerp(this.wing[1].getWorldPosition(spot), u * 1.6);
        from.y -= Math.random() * 0.5 * unit;
        const [a, r, arc] = [round(), 0.75 * unit * Math.sqrt(Math.random()), (0.15 + 0.25 * Math.random()) * unit];
        this.specks.send((k, out) => {
          out.lerpVectors(from, spot.set(to.x + Math.cos(a) * r, 0.4, to.z + Math.sin(a) * r), k);
          out.y += arc * Math.sin(k * Math.PI);
        }, 0.4 + 0.2 * Math.random(), (0.015 + 0.02 * Math.random()) * unit, pick(TOXIC));
      }
    }

    // E: the life of the enemy runs to his open hand, and round it into the flame.
    if (this.spell === 'e' && now(DRAWN)) {
      const from = this.target(2, unit);
      for (let n = this.specks.take('life', 300, dt); n > 0; n--) {
        const [a, r, high, bend] = [round(), 0.22 * unit * Math.sqrt(Math.random()), (0.45 + 0.8 * Math.random()) * unit, round()];
        const start = new THREE.Vector3(from.x + Math.cos(a) * r, from.y + high, from.z + Math.sin(a) * r);
        this.specks.send((k, out) => {
          const [hand, goal] = [this.hand.getWorldPosition(spot), this.flame(flame)];
          const u = k * k * (3 - 2 * k);
          // Past the hand on the way to the flame, winding round its own path.
          out.set(0, 0, 0).addScaledVector(start, (1 - u) ** 2).addScaledVector(hand, 2 * u * (1 - u)).addScaledVector(goal, u * u);
          const wind = 0.07 * unit * Math.sin(k * Math.PI);
          out.x += Math.cos(bend + k * 9) * wind;
          out.y += Math.sin(bend + k * 9) * wind;
        }, 0.42 + 0.16 * Math.random(), (0.02 + 0.024 * Math.random()) * unit, pick(LIFE));
      }
      this.fed = smoothstep(t, DRAWN[0] + 0.25, DRAWN[1]);
    }

    // R: they race around him in a circle that climbs.
    if (this.spell === 'r' && now(RINGS)) {
      this.fed = Math.max(this.fed, smoothstep(t, 0.1, 0.5));
      for (let n = this.specks.take('ring', 230, dt); n > 0; n--) {
        const low = Math.random() < 0.6;
        const [a, r, high] = [round(), (low ? 0.78 + 0.1 * Math.random() : 0.62 + 0.3 * Math.random()) * unit, (low ? 0.9 + 0.08 * Math.random() : 0.1 + 1.7 * Math.random()) * unit];
        this.specks.send((k, out) => {
          this.body.getWorldPosition(out);
          const turn = a - k * 5.2;
          out.set(out.x + Math.cos(turn) * r, out.y + high + 0.16 * unit * k, out.z + Math.sin(turn) * r);
        }, 0.7 + 0.3 * Math.random(), (0.02 + 0.026 * Math.random()) * unit, pick(TOXIC));
      }
    }
  }

  /** What the spell is aimed at, or a place this far ahead. */
  private target(far: number, unit: number): THREE.Vector3 {
    if (this.aim) return this.aim;
    this.body.getWorldDirection(size);
    return this.body.getWorldPosition(new THREE.Vector3()).addScaledVector(size, far * unit);
  }

  dispose() {
    this.specks.dispose();
    this.brands.dispose();
    for (const part of this.cracks ? Object.values(this.cracks) : []) part.dispose();
    for (const m of [this.fire, this.halo]) { m.geometry.dispose(); m.material.dispose(); }
  }
}

// ---------------------------------------------------------------- the hand out of the ground

/** Seconds until it is up, until it has closed, and that it takes to fall apart. */
const [UP_, SHUT, FALLS] = [0.16, 0.32, 0.45];
/** Big enough to reach round a warden and to be seen past their wings. */
const BIG = 1.55;
/** Each finger: where it begins on the palm, which way it leans, and how long it is. The last one is the thumb. */
const FINGERS: Array<[x: number, y: number, lean: number, long: number]> = [[-0.98, 2.35, -0.26, 2.1], [-0.36, 2.6, -0.09, 2.6], [0.3, 2.58, 0.08, 2.5], [0.93, 2.3, 0.26, 1.95], [-1.0, 1.2, -1.0, 1.9]];
/** A hand made of specks that shoots up out of the ground, closes around whoever stands there for `seconds`, and falls apart. `unit` is the size of things: 1 in the game. */
export function graspingHand(seconds: number, unit = 1) {
  const spots: Array<{ finger: number; along: number; round: number; out: number; seed: number; size: number }> = [];
  for (let i = 0; i < 240; i++) spots.push({ finger: -1, along: Math.random(), round: Math.random() * 2 - 1, out: Math.random() * 2 - 1, seed: Math.random(), size: 0.06 + 0.07 * Math.random() });
  FINGERS.forEach((_, finger) => { for (let i = 0; i < 105; i++) spots.push({ finger, along: (i + Math.random()) / 105, round: round(), out: 0.75 + 0.35 * Math.random(), seed: Math.random(), size: 0.05 + 0.055 * Math.random() }); });
  const mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0).scale(1, 1.4, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), spots.length);
  spots.forEach((s, i) => mesh.setColorAt(i, s.finger < 0 ? pick(PALM) : TOXIC[clamp(Math.floor(4.4 - 3.4 * s.along + (s.seed - 0.5) * 1.6), 0, 4)]));
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  const root = new THREE.Group();
  root.add(mesh);
  const [at, pose, turn, wide] = [new THREE.Vector3(), new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3()];
  const life = seconds + FALLS;
  return {
    root, life,
    show(age: number) {
      const up = 1 - (1 - clamp(age / UP_, 0, 1)) ** 2;
      const shut = smoothstep(age, UP_ * 0.7, SHUT);
      const gone = clamp((age - seconds) / FALLS, 0, 1);
      // It squeezes a little while it holds.
      const curl = lerp(0.12, 1, shut) + 0.05 * Math.sin(age * 11) * shut * (1 - gone);
      spots.forEach((s, i) => {
        // The hand stands behind whoever it holds, with its palm towards them (+z), and closes over them.
        if (s.finger < 0) {
          const w = lerp(0.55, 1.15, s.along ** 0.7);
          at.set(s.round * w, s.along * 2.7, s.out * 0.26 - 1.2 - 0.25 * Math.sin(s.along * 3));
        } else {
          const [x, y, lean, long] = FINGERS[s.finger];
          const thumb = s.finger === 4;
          // Three joints, each bending as much as the one before.
          let [px, py, pz, bend] = [x, y, -1.15, 0.12];
          for (let j = 0, left = s.along * long; j < 3 && left > 0; j++) {
            const go = Math.min(left, long / 3);
            bend += curl * (thumb ? 0.55 : 0.72);
            px += go * Math.sin(lean) * Math.cos(bend) + (thumb ? go * Math.sin(bend) * 0.35 : 0);
            py += go * Math.cos(bend) * Math.cos(lean);
            pz += go * Math.sin(bend);
            left -= go;
          }
          const thick = (thumb ? 0.23 : 0.2) * (1 - 0.45 * s.along) * s.out;
          at.set(px + Math.cos(s.round) * thick, py + Math.sin(s.round) * thick * Math.sin(bend), pz + Math.sin(s.round) * thick * Math.cos(bend));
        }
        at.y = at.y * up - 1.2 * (1 - up);
        const wild = 0.02 + gone * 0.5;
        at.x += Math.sin(age * 9 + s.seed * 40) * wild;
        at.z += Math.cos(age * 8 + s.seed * 50) * wild;
        at.y += Math.sin(age * 7 + s.seed * 60) * 0.02 - gone * gone * (2.6 + 2 * s.seed);
        turn.setFromAxisAngle(size.set(0, 1, 0), age * 5 + s.seed * 6);
        const shown = at.y < 0.05 ? 0 : 1 - gone * gone;
        mesh.setMatrixAt(i, pose.compose(at.multiplyScalar(unit * BIG), turn, wide.setScalar(s.size * unit * BIG * shown * (0.85 + 0.25 * Math.sin(age * 16 + s.seed * 30)))));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

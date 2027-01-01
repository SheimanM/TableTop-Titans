// Vesper: purple footsteps, a dagger that spins away and draws purple blood, and the clouds that Vesper goes into and comes out of.
import * as THREE from 'three';
import { cutOut, slash, type Blood, type Tint } from './brawler';
import type { Act } from './captain';
import { Brands } from './fallen';
import { corners, pose, spread } from './skin';
import { hues, pick, Swarm } from './swarm';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
/** Seconds into R at which both daggers land, and into Q at which the dagger leaves the hand. They fit the moves in vesper.py. */
export const REAPS = 0.36;

/** Her colors: splinters of light, and dark flakes. */
export const GLASS = hues(0xffffff, 0xf0dcff, 0xd9a8ff, 0xb46bff, 0x9340f0);
export const SMOKE = hues(0x2a1048, 0x3d1a6b, 0x55259a, 0x6d35c4, 0x8a4be0);
const VIOLET: Tint = { wet: 0xa63cff, lands: 0x7420c0, dries: 0x33105c };

const spot = new THREE.Vector3();
const aside = new THREE.Vector3();
const size = new THREE.Vector3();
const round = () => Math.random() * Math.PI * 2;
const near = (n: number) => (Math.random() - 0.5) * 2 * n;

/** The mark of a boot with a split toe, `left` or right, pointing along +z. */
function sole(left: boolean, grow: number): THREE.BufferGeometry {
  const side = left ? 1 : -1;
  const part = (line: Array<[number, number]>) => {
    const shape = new THREE.Shape();
    const [mx, mz] = [0, 1].map((k) => line.reduce((sum, p) => sum + p[k], 0) / line.length);
    line.forEach(([x, z], i) => shape[i ? 'lineTo' : 'moveTo']((x + Math.sign(x - mx) * grow) * side, -(z + Math.sign(z - mz) * grow)));
    return shape;
  };
  return new THREE.ShapeGeometry([
    part([[-0.036, -0.15], [0.03, -0.15], [0.045, -0.11], [0.04, -0.055], [-0.044, -0.055], [-0.048, -0.11]]),
    part([[-0.044, -0.03], [0.042, -0.03], [0.062, 0.05], [0.066, 0.11], [0.044, 0.155], [0.008, 0.16], [-0.004, 0.075], [-0.056, 0.05]]),
    part([[-0.058, 0.075], [-0.018, 0.09], [-0.014, 0.165], [-0.036, 0.182], [-0.058, 0.16]]),
  ]).rotateX(-Math.PI / 2);
}

export class Shadow {
  down = false;
  /** Nobody can see where someone invisible has walked. */
  unseen = false;
  private specks = new Swarm(260);
  private brands = new Brands(sole, { hot: 0xd08aff, core: 0x8a35f0, burnt: 0x2b0f52 }, [1.5, 3.2]);
  private feet: THREE.Object3D[];
  private pace: number | null = null;

  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh) {
    this.feet = ['footl', 'footr'].map((n) => body.getObjectByName(n)!);
    body.add(this.specks.mesh, this.brands.root);
  }

  cast() { this.down = false; }
  calm() { this.down = this.unseen = false; this.pace = null; this.specks.clear(); this.brands.clear(); }

  hand(side: 'l' | 'r', out = new THREE.Vector3()) { return this.body.getObjectByName(`handslot${side}`)!.getWorldPosition(out); }

  /** The dagger that just left the right hand, with its middle at the center so that it can spin. */
  loose(): THREE.Group {
    const { shape } = cutOut(this.skin, 'glassr');
    const m = new THREE.Mesh(shape, (this.skin.userData.paint as THREE.Material | undefined) ?? this.skin.material);
    shape.computeBoundingBox();
    m.position.copy(shape.boundingBox!.getCenter(spot)).negate();
    m.castShadow = true;
    m.userData.kept = true; // its shape and paint are still Vesper's
    const root = new THREE.Group();
    root.scale.copy(this.body.getWorldScale(size));
    root.add(m);
    return root;
  }

  /** Call each frame after the moves. `pace` is how far through a pair of steps Vesper is, or null when not running. */
  move(dt: number, pace: number | null, ground = 0.19, slide = 0) {
    this.body.updateWorldMatrix(true, true);
    if (!this.down && !this.unseen) this.tread(pace);
    this.brands.move(dt, ground, slide);
    this.specks.move(dt);
  }

  private tread(pace: number | null) {
    const last = this.pace;
    this.pace = pace;
    if (pace === null || last === null) return;
    const left = pace < last;
    if (!left && !(last < 0.5 && pace >= 0.5)) return;
    const unit = this.body.getWorldScale(size).x;
    this.body.getWorldDirection(size);
    const facing = Math.atan2(size.x, size.z);
    this.feet[left ? 0 : 1].getWorldPosition(spot);
    const [x, z] = [spot.x + size.x * 0.05 * unit, spot.z + size.z * 0.05 * unit];
    this.brands.step(x, z, facing, left, unit);
    // Shadow smokes off each print.
    for (let n = 0; n < 14; n++) {
      const [a, r, up, turn] = [round(), (0.03 + 0.1 * Math.random()) * unit, (0.15 + 0.32 * Math.random()) * unit, near(3)];
      const smoke = n % 2;
      this.specks.send((k, out) => out.set(x + Math.cos(a + turn * k) * r * (1 + k), 0.25 + up * k, z + Math.sin(a + turn * k) * r * (1 + k)), 0.5 + 0.5 * Math.random(), (smoke ? 0.022 : 0.01) * (0.7 + 0.6 * Math.random()) * unit, pick(smoke ? SMOKE : GLASS));
    }
  }
}

// ---------------------------------------------------------------- Q: the wound

/** Purple blood that runs from someone. `at` says where they stand, or null once it should stop. `high` is how tall they are and `unit` the size of things: 1 in the game. */
export function bleed(blood: Blood, seconds: number, high: number, at: () => { x: number; z: number } | null, unit = 1): Act {
  let owed = 0;
  let over = false;
  const wide = Math.min(1, high * 0.16);
  const spurt = (n: number, v: number, x: number, z: number) => {
    for (let i = 0; i < n; i++) {
      const [a, y] = [round(), high * (0.42 + 0.3 * Math.random())];
      blood.drip(spot.set(x + Math.cos(a) * wide, y, z + Math.sin(a) * wide), Math.cos(a) * v * Math.random(), v * (0.2 + 0.7 * Math.random()), Math.sin(a) * v * Math.random(), (0.07 + 0.07 * Math.random()) * unit, VIOLET);
    }
  };
  let first = true;
  return { root: new THREE.Group(), life: seconds, move: (_, dt) => {
    const p = over ? null : at();
    if (!p) { over = true; return; }
    if (first && dt > 0) { first = false; spurt(42, 8 * unit, p.x, p.z); }
    owed += dt * 75;
    const n = Math.floor(owed);
    owed -= n;
    spurt(n, 2.6 * unit, p.x, p.z);
  } };
}

// ---------------------------------------------------------------- clouds

/** Specks for one act: dark flakes and splinters of light, both where they stand on the board. */
function haze() {
  const [smoke, sparks] = [new Swarm(700), new Swarm(700)];
  smoke.carried = sparks.carried = true;
  return { smoke, sparks, move: (dt: number) => { smoke.move(dt); sparks.move(dt); } };
}

/** Particles that burst out from where someone stood and curl away upward. They start up to `high` above the ground. */
function billow({ smoke, sparks }: ReturnType<typeof haze>, at: THREE.Vector3, much: number, wide: number, high = 7) {
  for (let i = 0; i < 210 * much; i++) {
    const [a, y, r, up, turn] = [round(), 0.4 + high * Math.random(), wide * (0.25 + 0.65 * Math.random()), 0.8 + 2.4 * Math.random(), near(1.4)];
    smoke.send((k, out) => {
      const o = 1 - (1 - k) ** 3;
      out.set(at.x + Math.cos(a + turn * o) * (0.5 + r * o), y + up * k, at.z + Math.sin(a + turn * o) * (0.5 + r * o));
    }, 0.45 + 0.65 * Math.random(), 0.14 + 0.22 * Math.random(), pick(SMOKE));
  }
  for (let i = 0; i < 150 * much; i++) {
    const [a, y, r, up, turn] = [round(), 0.4 + high * Math.random(), wide * (0.5 + 1.1 * Math.random()), near(1.4) + 1.6, 1.2 + 1.8 * Math.random()];
    sparks.send((k, out) => {
      const o = 1 - (1 - k) ** 2.4;
      out.set(at.x + Math.cos(a + turn * o) * (0.4 + r * o), y + up * k, at.z + Math.sin(a + turn * o) * (0.4 + r * o));
    }, 0.5 + 0.7 * Math.random(), 0.08 + 0.13 * Math.random(), pick(GLASS));
  }
}

const halo = (color: number, wide: number) => {
  const m = new THREE.Mesh(new THREE.RingGeometry(1 - wide, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, toneMapped: false }));
  m.renderOrder = 2;
  return m;
};

/** W and E: a likeness of `skin` made of flakes that stays at `at`, in the pose Vesper left it in, and then drifts apart from the feet up. */
export function leftBehind(skin: THREE.SkinnedMesh, at: THREE.Vector3, unit = 1): Act {
  const N = 2600;
  const [stays, life] = [0.75, 1.75];
  const root = new THREE.Group();
  const likeness = new Swarm(N);
  likeness.carried = true;
  root.add(likeness.mesh);
  skin.updateWorldMatrix(true, false);
  const middle = skin.parent!.getWorldPosition(new THREE.Vector3());
  const spots = new Float32Array(N * 3);
  corners(skin.geometry, pose(null, skin), spread(skin, N), N, spots);
  for (let i = 0; i < N; i++) {
    spot.fromArray(spots, i * 3);
    const [x, y, z] = [at.x + (spot.x - middle.x) / unit, spot.y / unit, at.z + (spot.z - middle.z) / unit];
    const [a, far, up, wave] = [round(), 0.5 + 1.9 * Math.random(), 0.8 + 2.6 * Math.random(), round()];
    const leaves = (stays + 0.07 * y + 0.2 * Math.random()) / life;
    likeness.send((k, out) => {
      const o = Math.max(0, k - leaves) / (1 - leaves);
      const sway = 0.03 * Math.sin(wave + k * 14);
      out.set(x + sway + Math.cos(a + 1.5 * o) * far * o, y + up * o * o + sway, z + Math.sin(a + 1.5 * o) * far * o);
    }, life * (0.85 + 0.15 * Math.random()), 0.05 + 0.065 * Math.random(), pick(i % 3 ? SMOKE : GLASS));
  }
  return { root, life, move: (_, dt) => likeness.move(dt) };
}

/** E, and the start of R: shadow pours from one place to another and stands up there as a cloud.
 * With `thin`, for R, a cloud stays behind too, and there is less of it at the end, so that what happens there can be seen. After E only the silhouette stays behind, see leftBehind(). */
export function shade(from: THREE.Vector3, to: THREE.Vector3, thin = false): Act {
  const root = new THREE.Group();
  const cloud = haze();
  root.add(cloud.smoke.mesh, cloud.sparks.mesh);
  if (thin) billow(cloud, from, 0.5, 3.4);
  billow(cloud, to, thin ? 0.2 : 0.75, 2.8);
  aside.subVectors(to, from).setY(0);
  const far = aside.length();
  aside.set(aside.z, 0, -aside.x).normalize();
  const [sx, sz] = [aside.x, aside.z];
  const clear = Math.min(0.5, 3 / Math.max(1, far));
  for (let i = 0; i < Math.min(260, 60 + far * 14); i++) {
    const big = i % 2 === 0;
    const [y, off, waves, starts] = [0.6 + 5.4 * Math.random(), near(1.5), round(), thin ? 0.55 * Math.random() : lerp(clear, 0.8, Math.random())];
    (big ? cloud.smoke : cloud.sparks).send((k, out) => {
      const o = smoothstep(k, 0, 0.75) * (1 - starts) + starts;
      const s = off * Math.sin(Math.PI * o) + 0.35 * Math.sin(waves + o * 9);
      out.set(lerp(from.x, to.x, o) + sx * s, y + 0.7 * Math.sin(waves + o * 6), lerp(from.z, to.z, o) + sz * s);
    }, 0.4 + 0.4 * Math.random(), big ? 0.14 + 0.2 * Math.random() : 0.1 + 0.14 * Math.random(), pick(big ? SMOKE : GLASS));
  }
  return { root, life: 1.2, move: (_, dt) => cloud.move(dt) };
}

/** R: the shadows close in around the leap, and burst where both daggers come down. `prey` is where the target stands and `hands` where the daggers are held. */
export function reap(prey: () => THREE.Vector3, facing: () => number, hands: () => THREE.Vector3[]): Act {
  const root = new THREE.Group();
  const cloud = haze();
  const trails = new Swarm(300);
  trails.carried = true;
  const first = prey();
  const cuts = [1, -1].map((s) => {
    const m = slash(5.6, 2.1, 1.9, s > 0 ? 0xd9a8ff : 0xa64dff);
    m.userData.side = s;
    return m;
  });
  const swing = new THREE.Group();
  swing.add(...cuts);
  const rings = [halo(0xe6c4ff, 0.08), halo(0x8a3ff0, 0.2)];
  root.add(cloud.smoke.mesh, cloud.sparks.mesh, trails.mesh, swing, ...rings);
  // Drawn in from all around while the daggers are up.
  for (let i = 0; i < 230; i++) {
    const [a, r, y, turn] = [round(), 4 + 4.5 * Math.random(), 0.3 + 2.5 * Math.random(), 2.2 + 1.6 * Math.random()];
    const big = i % 4 === 0;
    (big ? cloud.smoke : cloud.sparks).send((k, out) => {
      const w = r * (1 - k) ** 1.2 + 1.2;
      out.set(first.x + Math.cos(a + turn * k) * w, y + 1.2 * k, first.z + Math.sin(a + turn * k) * w);
    }, 0.24 + 0.2 * Math.random(), big ? 0.16 + 0.18 * Math.random() : 0.12 + 0.16 * Math.random(), pick(big ? SMOKE : GLASS));
  }
  let struck = false;
  return { root, life: 1.5, move: (age, dt) => {
    if (dt > 0 && age < REAPS + 0.06) for (const h of hands()) for (let n = trails.take('trail', 190, dt); n > 0; n--) {
      const [x, y, z, dx, dy, dz] = [h.x + near(0.25), h.y + near(0.25), h.z + near(0.25), near(0.7), 0.4 + near(0.6), near(0.7)];
      trails.send((k, out) => out.set(x + dx * k, y + dy * k, z + dz * k), 0.3 + 0.25 * Math.random(), 0.12 + 0.14 * Math.random(), pick(GLASS));
    }
    const p = prey();
    const turn = facing();
    // Two cuts, side by side, from overhead down into them.
    const t = clamp((age - REAPS + 0.09) / 0.42, 0, 1);
    swing.visible = t > 0 && t < 1;
    swing.position.set(p.x - Math.sin(turn) * 3.2, 3.6, p.z - Math.cos(turn) * 3.2);
    swing.rotation.y = turn;
    for (const m of cuts) {
      m.position.x = m.userData.side * 0.55;
      m.rotation.set(0, lerp(2.3, 0.25, 1 - (1 - Math.min(1, t * 2.6)) ** 2), Math.PI / 2);
      m.rotation.order = 'ZYX';
      m.material.opacity = 1 - smoothstep(t, 0.4, 1);
    }
    if (!struck && age >= REAPS) {
      struck = true;
      for (const r of rings) r.position.set(p.x, 0.3, p.z);
      billow(cloud, p, 1.3, 5.5, 2.2);
      for (let i = 0; i < 90; i++) {
        const [a, lift, far] = [round(), 0.15 + 0.9 * Math.random(), 4 + 6 * Math.random()];
        trails.send((k, out) => { const o = 1 - (1 - k) ** 2.6; out.set(p.x + Math.cos(a) * far * o, 3 + (lift * far - 5 * k) * o, p.z + Math.sin(a) * far * o); }, 0.45 + 0.35 * Math.random(), 0.12 + 0.16 * Math.random(), pick(GLASS));
      }
    }
    rings.forEach((r, i) => {
      const k = clamp((age - REAPS - 0.05 * i) / 0.55, 0, 1);
      r.visible = k > 0 && k < 1;
      r.scale.setScalar(0.6 + (7 - i) * (1 - (1 - k) ** 3));
      r.material.opacity = 0.95 * (1 - k) ** 1.3;
    });
    cloud.move(dt);
    trails.move(dt);
  } };
}

// Pim's little turret: how it stands, turns and shoots, and the ball that it comes out of.
// The model is built by turret.py in the size it has on the board. The game moves its pieces by itself.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Drip, jitter, type Fire } from './fire';
import { hues, pick } from './swarm';

const { clamp, smoothstep, lerp } = THREE.MathUtils;
const BEAM = hues(0xffffff, 0xc4ecff, 0x7ccbff, 0x3f9bff, 0x2f74f0);
const ACROSS = new THREE.Vector3(1, 0, 0);
const turned = new THREE.Quaternion();
const own = (o: THREE.Object3D) => o.traverse((m) => { m.userData.kept = true; });
let whole: THREE.Group | null = null;

/** Call once, before anything is drawn. `paint` is what the wardens wear. */
export async function loadTurret(glb: ArrayBuffer, paint: THREE.Material) {
  whole = (await new GLTFLoader().parseAsync(glb, '')).scene;
  whole.name = 'turret';
  whole.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.material = paint;
    o.castShadow = o.receiveShadow = true;
  });
}

/** The turret on its legs, with a band in the color of its team. */
export function turretModel(cloth: THREE.Material): THREE.Group {
  const root = whole!.clone();
  for (const n of ['shella', 'shellb']) root.getObjectByName(n)!.removeFromParent();
  root.getObjectByName('band')!.traverse((o) => { if (o instanceof THREE.Mesh) o.material = cloth; });
  return root;
}

export class Turret {
  private head: THREE.Object3D;
  private at: THREE.Vector3;
  private joints: Array<{ part: THREE.Object3D; rest: THREE.Quaternion; tucked: number }> = [];
  private age = 0;
  private yaw: number | null = null;
  private since = 9;

  constructor(readonly root: THREE.Object3D) {
    this.head = root.getObjectByName('head')!;
    this.at = this.head.position.clone();
    for (const i of [0, 1, 2]) for (const [name, tucked] of [[`leg${i}`, -1.9], [`shin${i}`, 2.5]] as const) {
      const part = root.getObjectByName(name)!;
      this.joints.push({ part, rest: part.quaternion.clone(), tucked });
    }
  }

  /** How far the legs have unfolded, from 0 to 1 and a little beyond. */
  open(k: number) {
    for (const { part, rest, tucked } of this.joints) part.quaternion.copy(rest).multiply(turned.setFromAxisAngle(ACROSS, tucked * (1 - k)));
  }

  /** The middle of the big lens. */
  lens(out = new THREE.Vector3()) { return this.head.localToWorld(out.set(0, 0.33, 1.6)); }

  shoot() { this.since = 0; }

  /** The legs stay where they came down and only the head turns. `facing` is which way the whole figure is turned. */
  stand(dt: number, facing: number) {
    this.age += dt;
    this.since += dt;
    this.yaw ??= facing;
    this.root.rotation.y = this.yaw - facing;
    this.head.rotation.y = facing - this.yaw + 0.05 * Math.sin(this.age * 1.7);
    // The legs give as it lands, and each shot throws the head back.
    const give = Math.exp(-this.age * 7) * Math.cos(this.age * 24);
    this.open(1 + 0.12 * give);
    this.root.position.y = -0.14 * give;
    const kick = this.since < 0.4 ? Math.sin(Math.min(1, this.since / 0.06) * Math.PI / 2) * (1 - smoothstep(this.since, 0.06, 0.4)) : 0;
    const a = facing - this.yaw;
    this.head.position.set(this.at.x - Math.sin(a) * 0.2 * kick, this.at.y + 0.02 * Math.sin(this.age * 3.1), this.at.z - Math.cos(a) * 0.2 * kick);
  }
}

// ---------------------------------------------------------------- the laser

/** A thin beam wrapped in blue specks that race along it. `show` is given how far along it is, 0 to 1. */
export function laser(from: THREE.Vector3, to: THREE.Vector3) {
  const root = new THREE.Group();
  const long = from.distanceTo(to);
  const many = Math.round(clamp(long * 9, 40, 170));
  const mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0).scale(1, 1, 2.6), new THREE.MeshBasicMaterial({ toneMapped: false }), many);
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  const light = (color: number, wide: number, opacity: number) => {
    const paint = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const m = new THREE.Mesh(new THREE.CylinderGeometry(wide, wide, 1, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5), paint);
    m.scale.z = long;
    root.add(m);
    return { m, paint, opacity };
  };
  const beams = [light(0xd8f4ff, 0.055, 1), light(0x3f9bff, 0.17, 0.5)];
  const flare = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xa8e0ff, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
  root.add(mesh, flare);
  root.position.copy(from);
  root.lookAt(to);
  const specks = Array.from({ length: many }, (_, i) => {
    mesh.setColorAt(i, pick(BEAM));
    return { at: i / many, turn: i * 0.9, out: 0.06 + 0.2 * Math.random(), size: 0.045 + 0.05 * Math.random(), seed: Math.random() };
  });
  const pose = new THREE.Matrix4();
  return {
    root,
    show(t: number) {
      const reach = Math.min(1, t * 6);
      const fade = 1 - smoothstep(t, 0.45, 1);
      for (const b of beams) { b.m.scale.set(fade, fade, long * reach); b.paint.opacity = b.opacity * fade; }
      flare.scale.setScalar(0.42 * fade * (0.8 + 0.2 * Math.sin(t * 60)) + 0.001);
      specks.forEach((s, i) => {
        const u = (s.at + t * 0.5) % 1;
        const a = s.turn + t * 9;
        const r = s.out * (1 + t * 2.2);
        const big = u < reach ? s.size * fade * (0.7 + 0.6 * s.seed) : 0;
        mesh.setMatrixAt(i, pose.makeScale(big, big, big).setPosition(Math.cos(a) * r, Math.sin(a) * r, u * long));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------- out of the slingshot

/** Share of the flight after which the ball pops open, and how high it is then. */
const [OPENS, PEAK, POPPED] = [0.56, 11, 6.6];

/** The ball on its way from `from` to the middle of `root`, and the turret that drops out of it. Everything in it is shared. */
export function turretFlight(cloth: THREE.Material, from: THREE.Vector3, small: number) {
  const root = new THREE.Group();
  const halves = ['shella', 'shellb'].map((n) => { const m = whole!.getObjectByName(n)!.clone(); m.position.set(0, 0, 0); return m; });
  const ball = new THREE.Group();
  ball.add(...halves);
  const model = turretModel(cloth);
  const turret = new Turret(model);
  model.visible = false;
  root.add(ball, model);
  own(root);
  const drip = new Drip();
  const at = new THREE.Vector3();
  let popped = false;
  return {
    root,
    /** `t` goes from 0, when it leaves the sling, to 1, when the turret stands. */
    show(t: number, seconds: number, dt: number, fire: Fire | null) {
      const place = (x: number, y: number, z: number) => at.set(x, y, z).add(root.parent?.position ?? new THREE.Vector3());
      const up = Math.min(1, t / OPENS);
      const [x, z] = [lerp(from.x, 0, up), lerp(from.z, 0, up)];
      const y = (1 - up) ** 2 * from.y + 2 * up * (1 - up) * PEAK * 1.35 + up * up * POPPED;
      const size = lerp(small, 1.35, smoothstep(up, 0.35, 1));
      if (t < OPENS) {
        ball.position.set(x, y, z);
        ball.scale.setScalar(size);
        ball.rotation.set(t * 17, 0.4, 0);
        place(x, y, z);
        for (let n = fire ? drip.take(100, dt) : 0; n > 0; n--) fire!.toss(at.x + jitter(0.3), at.y + jitter(0.3), at.z + jitter(0.3), jitter(0.8), jitter(0.8), jitter(0.8), { size: 0.3, life: 0.45, ramp: n % 3 ? 'smoke' : 'sun', lift: 1 });
        return;
      }
      if (!popped) {
        popped = true;
        place(x, y, z);
        fire?.burst(at, at.y, 34, 8, { size: 0.42, life: 0.5, ramp: 'smoke', lift: 0 });
        fire?.burst(at, at.y, 26, 10, { size: 0.24, life: 0.4, ramp: 'sun', lift: -10 });
      }
      // The halves are flung apart and tumble down, shrinking away as they go.
      const age = (t - OPENS) * seconds;
      halves.forEach((h, i) => {
        const s = i ? -1 : 1;
        h.position.set(s * age * 6.5, age * 3 - age * age * 16, s * age * 2);
        h.rotation.set(age * 7 * s, 0, age * 9 * s);
        h.scale.setScalar(clamp(1 - (age - 0.12) * 3.4, 0.001, 1));
      });
      ball.position.set(0, POPPED, 0);
      ball.rotation.set(0, 0, 0);
      const fall = (t - OPENS) / (1 - OPENS);
      model.visible = true;
      model.position.set(0, POPPED * (1 - fall ** 1.8), 0);
      model.rotation.y = (1 - fall) * 5;
      model.scale.setScalar(lerp(0.62, 1, smoothstep(fall, 0, 0.45)));
      const k = smoothstep(fall, 0.05, 0.6);
      turret.open(k + 0.18 * Math.sin(k * Math.PI));
    },
  };
}

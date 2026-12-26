// The energy that a weapon leaves in the air on a basic attack. It carries the blow on to whoever is hit, so the weapon and the move stay as they are.
import * as THREE from 'three';
import { hues, pick, Swarm } from './swarm';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

/** One cut: which bone holds the weapon, and from when to when it cuts, in seconds of the move before and after the blow. */
interface Cut {
  bone: string; from: number; to: number;
  /** Where on its bone this one ends, if not where the others do. */
  tip?: Spot;
  /** Claws, teeth and horns are too short to draw an arc of their own. Theirs starts where the bone is, moved by `off`, and turns from one angle to another: up and to the left, in degrees. */
  arc?: { off: Spot; up: [number, number]; left: [number, number]; /** How much of the way to the enemy it fills, seen from the rim. */ thick: number };
  /** A stab leaves a lance of light instead, from the tip of the weapon to the enemy. */
  stab?: boolean;
  /** How far behind the tip that begins. */
  back?: number;
}
type Spot = [number, number, number];
interface Edge {
  /** Where on its bone the weapon ends. Bones look along their own weapon, so this is all there is to know. */
  tip: Spot;
  cuts: Record<string, Cut[]>;
  /** The body of the trail, its bright rim, and the dark at its end. */
  colors: [number, number, number];
  /** Shows the night sky inside, or straight rays. */
  kind: 0 | 1 | 2;
  specks: THREE.Color[];
  /** The same while they are wild. */
  wild?: { colors: [number, number, number]; specks: THREE.Color[] };
}

const SLICE = '1H_Melee_Attack_Slice_Diagonal';
const CHOP = '1H_Melee_Attack_Chop';
/** Three marks beside each other, from the middle outward. */
const claws = (side: number, high = 0): Cut[] => [0.16, 0, -0.16].map((y) => ({ bone: side < 0 ? 'handr' : 'handl', from: -0.02, to: 0.11, arc: { off: [-side * 0.25, high + y, -0.3], up: [14, -10], left: [-side * 38, side * 42], thick: 0.16 } }));
/** The upper and the lower jaw, which shut on the enemy. */
const TEETH: Cut[] = [1, -1].map((s) => ({ bone: 'head', from: -0.03, to: 0.07, arc: { off: [0, 0.05, 0], up: [s * 46, s * 3], left: [0, 0], thick: 0.45 } }));
const EDGES: Record<string, Edge> = {
  vesper: {
    tip: [0, 0, 0.5], kind: 0, colors: [0x9340f0, 0xf0dcff, 0x2a0a52], specks: hues(0xf0dcff, 0xd9a8ff, 0xb46bff, 0x9340f0),
    cuts: {
      Flurry_A: [{ bone: 'glassr', from: -0.34, to: -0.17 }, { bone: 'glassl', from: -0.08, to: 0.11 }],
      Flurry_B: [{ bone: 'glassl', from: -0.34, to: -0.17 }, { bone: 'glassr', from: -0.08, to: 0.11 }],
    },
  },
  brannoc: {
    tip: [0, 1.04, 0], kind: 1, colors: [0x7a4bff, 0xd8f4ff, 0x1a1a8c], specks: hues(0xffffff, 0x7fe0ff, 0xc85cff, 0xff6fd0, 0xffd98a),
    cuts: { [SLICE]: [{ bone: 'handslotr', from: -0.02, to: 0.14 }], [CHOP]: [{ bone: 'handslotr', from: -0.02, to: 0.16 }] },
  },
  edric: {
    tip: [0, 0, 1.01], kind: 2, colors: [0xffc23a, 0xffffff, 0xe07a10], specks: hues(0xffffff, 0xfff6d8, 0xffe9a0, 0xffd766),
    cuts: { [SLICE]: [{ bone: 'maul', from: -0.02, to: 0.14 }], [CHOP]: [{ bone: 'maul', from: -0.02, to: 0.16 }] },
  },
  hookmaw: {
    tip: [0.1, 0.7, 0], kind: 0, colors: [0x7ab83a, 0xe6ffb0, 0x2c3a10], specks: hues(0xe6ffb0, 0xb8ff70, 0x8ae050, 0x5a9a34),
    cuts: { [SLICE]: [{ bone: 'handslotr', from: -0.02, to: 0.14 }], [CHOP]: [{ bone: 'handslotr', from: -0.02, to: 0.16 }] },
  },
  torrgar: {
    tip: [0, 0.97, 0], kind: 0, colors: [0xc8702c, 0xffd890, 0x3a2416], specks: hues(0xffd890, 0xffa040, 0x8b7a68, 0x5a4a3c),
    cuts: {
      '2H_Melee_Attack_Slice': [{ bone: 'handslotr', from: -0.06, to: 0.12 }], '2H_Melee_Attack_Chop': [{ bone: 'handslotr', from: -0.11, to: 0.09 }],
      // Both horns, from below.
      Gore: [0.3, -0.3].map((x) => ({ bone: 'head', from: -0.04, to: 0.14, arc: { off: [x, 0, 0.1], up: [-48, 42], left: [0, 0], thick: 0.4 } })),
    },
  },
  grusk: {
    tip: [0, 0, 0.75], kind: 0, colors: [0xc41018, 0xffb0a0, 0x4a0a0c], specks: hues(0xffb0a0, 0xff5a48, 0xf02a28, 0xc01020),
    cuts: {
      Dualwield_Melee_Attack_Slice: [{ bone: 'axer', from: 0, to: 0.24 }, { bone: 'axel', from: 0, to: 0.24 }],
      Dualwield_Melee_Attack_Chop: [{ bone: 'axer', from: 0, to: 0.18 }, { bone: 'axel', from: 0.36, to: 0.52 }],
    },
  },
  kiru: {
    tip: [0, 0.99, 0], kind: 0, colors: [0xc9b0ff, 0xffffff, 0x8a6ad0], specks: hues(0xffffff, 0xf2ecff, 0xdccbff, 0xb48cff),
    cuts: { '2H_Melee_Attack_Slice': [{ bone: 'handslotr', from: -0.06, to: 0.12 }], '2H_Melee_Attack_Chop': [{ bone: 'handslotr', from: -0.11, to: 0.09 }] },
  },
  fenra: {
    tip: [0, 0.16, 0], kind: 0, colors: [0x3f9a44, 0xe2ffb0, 0x12381c], specks: hues(0xe2ffb0, 0xa8e86a, 0x6cc84a, 0x3f9a44),
    // His ultimate turns him red.
    wild: { colors: [0xe02420, 0xffc0a8, 0x5a0a14], specks: hues(0xffb0a0, 0xff5a48, 0xf02a28, 0xc01020) },
    cuts: {
      Dualwield_Melee_Attack_Slice: [...claws(-1), ...claws(1)],
      Dualwield_Melee_Attack_Stab: ['handr', 'handl'].map((bone) => ({ bone, from: 0, to: 0.12, tip: [0, 0, 0], stab: true })),
      Bite: TEETH, Snap: TEETH, Maul_R: claws(-1, 0.6), Maul_L: claws(1, 0.6),
    },
  },
  caelia: {
    tip: [0, 0, 1.2], kind: 2, colors: [0xffd45a, 0xffffff, 0xffc23a], specks: hues(0xffffff, 0xfff3c4, 0xffdf7e, 0xffd45a),
    cuts: Object.fromEntries(['Stab_High', 'Stab_Low'].map((clip) => [clip, [{ bone: 'lance', from: 0, to: 0.09, stab: true, back: 0.9 }]])),
  },
};

/** Points along a cut, and seconds until one of them has faded. */
const [POINTS, FADES] = [48, 0.26];
/** How high their hands are in front of them, in the size of the body. */
const MIDDLE = 1.8;
/** How much of the arc goes by before the trail begins, measured on an enemy at the usual distance. */
const [SKIPS, USUAL] = [1 / 3, 2.1];
/** The trail starts this far along the weapon. */
const ROOT = 0.45;
/** Half the width of a lance of light. */
const WIDE = 0.24;

const spot = new THREE.Vector3();
const way = new THREE.Vector3();

interface Path { from: number; to: number; stab: boolean; back: number; /** Null for those that begin at the weapon. */ thick: number | null; grip: THREE.Vector3[]; tip: THREE.Vector3[] }
/** What the weapon does in each move is worked out once, in small steps, so that the trail is just as round on a slow computer. */
const paths = new Map<string, Path[]>();

function follow(body: THREE.Object3D, clips: THREE.AnimationClip[], edge: Edge, cuts: Cut[], meets: number): Path[] {
  const mixer = new THREE.AnimationMixer(body);
  for (const c of clips) mixer.clipAction(c).play();
  const out = cuts.map(({ bone, from, to, tip = edge.tip, arc, stab = false, back = 0.25 }): Path => {
    const holder = body.getObjectByName(bone)!;
    const sample = (starts: number): Path => {
      const path: Path = { from: starts, to: meets + to, stab, back, thick: arc?.thick ?? null, grip: [], tip: [] };
      for (let i = 0; i < POINTS; i++) {
        mixer.setTime(lerp(path.from, path.to, i / (POINTS - 1)));
        body.updateMatrixWorld(true);
        path.grip.push(body.worldToLocal(holder.localToWorld(new THREE.Vector3())));
        path.tip.push(body.worldToLocal(holder.localToWorld(new THREE.Vector3(...tip))));
      }
      return path;
    };
    if (stab) {
      // Where the weapon has gone as far as it goes.
      const path = sample(meets + from);
      path.grip.fill(path.grip[POINTS - 1]);
      path.tip.fill(path.tip[POINTS - 1]);
      return path;
    }
    if (arc) {
      const path = sample(meets + from);
      const root = path.grip[POINTS >> 1].clone().add(spot.set(...arc.off));
      for (let i = 0; i < POINTS; i++) {
        const [up, left] = [arc.up, arc.left].map(([a, b]) => THREE.MathUtils.degToRad(lerp(a, b, i / (POINTS - 1))));
        path.grip[i] = root;
        path.tip[i] = new THREE.Vector3(Math.sin(left) * Math.cos(up), Math.sin(up), Math.cos(left) * Math.cos(up)).multiplyScalar(0.5).add(root);
      }
      return path;
    }
    // The air stays empty until the swing is well under way: the first part of the arc is left out.
    const whole = sample(meets + from);
    const rim = whole.tip.map(() => new THREE.Vector3());
    lay(whole, rim, USUAL, 0.12);
    const gone = rim.map(() => 0);
    for (let i = 1; i < POINTS; i++) gone[i] = gone[i - 1] + rim[i].distanceTo(rim[i - 1]);
    const first = gone.findIndex((g) => g >= gone[POINTS - 1] * SKIPS);
    return sample(lerp(whole.from, whole.to, first / (POINTS - 1)));
  });
  mixer.stopAllAction();
  mixer.uncacheRoot(body);
  return out;
}

/** Lays out where it will go, in the size of the body. `reach` is how far ahead the one stands who is hit, and `low` the ground. */
function lay(path: Path, rim: THREE.Vector3[], reach: number, low: number) {
  path.grip.forEach((grip, i) => {
    const out = rim[i].copy(path.tip[i]);
    way.copy(out).sub(grip);
    const long = way.length();
    way.divideScalar(long);
    // The more it points ahead, the farther it goes, so the bow of it bulges toward the enemy.
    const ahead = smoothstep(way.z, 0.12, 0.9);
    // Until it is as far from the middle of them as the enemy is.
    spot.set(out.x, out.y - MIDDLE, out.z);
    const [along, past] = [spot.dot(way), spot.lengthSq() - reach * reach];
    const wants = past < 0 ? Math.sqrt(along * along - past) - along : 0;
    let far = Math.max(long * 0.12, wants * ahead);
    if (way.y < 0) far = Math.min(far, Math.max(0, (low - out.y) / way.y));
    out.addScaledVector(way, far);
  });
}

function paintOf({ colors: [body, rim, dark], kind }: Edge) {
  return new THREE.ShaderMaterial({
    uniforms: { body: { value: new THREE.Color(body) }, rim: { value: new THREE.Color(rim) }, dark: { value: new THREE.Color(dark) }, kind: { value: kind }, time: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec3 trail; // along the cut, from the weapon to the rim, and how fresh
      varying vec3 vTrail;
      void main() { vTrail = trail; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 body, rim, dark; uniform float kind, time;
      varying vec3 vTrail;
      float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 43.0); }
      float noise(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float along = vTrail.x, out_ = vTrail.y, fresh = vTrail.z;
        // Threads that run along the cut, as if drawn out by it.
        float threads = noise(vec2(along * 5.0 - time * 3.0, out_ * 16.0)) * 0.6 + noise(vec2(along * 9.0, out_ * 34.0)) * 0.4;
        // It wears away from the weapon outward and leaves the rim for last.
        float inner = smoothstep(0.0, 0.7, out_ - (1.0 - fresh) * 0.75);
        float seen = inner * smoothstep(0.0, 0.35, fresh) * mix(0.35, 1.0, threads) * smoothstep(1.0, 0.985, out_);
        float edge = smoothstep(0.86, 0.96, out_);
        seen = max(seen, edge * smoothstep(0.0, 0.3, fresh) * smoothstep(1.0, 0.985, out_));
        // Both ends run out in a point.
        seen *= smoothstep(0.0, 0.12, along) * smoothstep(1.0, 0.93, along);
        vec3 c = mix(dark, body, smoothstep(0.1, 0.75, out_ * 0.6 + threads * 0.5));
        if (kind == 1.0) {
          // Clouds and stars.
          float cloud = noise(vec2(along * 7.0, out_ * 5.0) + 3.0);
          c = mix(vec3(0.05, 0.03, 0.4), vec3(0.2, 0.3, 1.0), smoothstep(0.2, 0.55, cloud));
          c = mix(c, vec3(0.7, 0.16, 0.95), smoothstep(0.45, 0.7, noise(vec2(along * 6.0 + 9.0, out_ * 4.0))));
          c = mix(c, vec3(1.0, 0.33, 0.75), smoothstep(0.55, 0.8, threads));
          vec2 grid = vec2(along * 26.0, out_ * 12.0);
          c += vec3(1.0, 0.95, 0.85) * step(0.84, hash(floor(grid) + 5.0)) * smoothstep(0.4, 0.0, length(fract(grid) - 0.5)) * 1.8;
        }
        if (kind == 2.0) c = mix(c, vec3(1.0, 0.96, 0.8), smoothstep(0.5, 0.85, noise(vec2(along * 30.0, 2.0))) * 0.8);
        c = mix(c, rim, edge);
        gl_FragColor = vec4(c, clamp(seen, 0.0, 1.0));
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false,
  });
}

/** One trail in the air. */
class Trail {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private born = new Float32Array(POINTS).fill(-9);
  readonly inner = Array.from({ length: POINTS }, () => new THREE.Vector3());
  readonly outer = Array.from({ length: POINTS }, () => new THREE.Vector3());
  private rim = 1;
  private done = 0;

  constructor(paint: THREE.ShaderMaterial) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(POINTS * 6), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('trail', new THREE.BufferAttribute(new Float32Array(POINTS * 6), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(Array.from({ length: POINTS - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat());
    this.mesh = new THREE.Mesh(geo, paint);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.raycast = () => {};
    this.mesh.userData.own = true;
  }

  begin() { this.done = 0; this.born.fill(-9); }

  /** `half` is which of the four halves of a lance of light it is. They stand crosswise, so it shows from everywhere. */
  aim(path: Path, reach: number, low: number, half: number) {
    this.rim = path.stab ? 0.98 : 1;
    if (!path.stab) {
      lay(path, this.outer, reach, low);
      this.inner.forEach((p, i) => { if (path.thick === null) p.lerpVectors(path.grip[i], path.tip[i], ROOT); else p.lerpVectors(this.outer[i], path.grip[i], path.thick); });
      return;
    }
    // From a little behind the tip to the middle of the enemy.
    const tip = path.tip[0];
    const ends = new THREE.Vector3(tip.x * 0.3, lerp(tip.y, MIDDLE * 0.7, 0.4), reach);
    const starts = tip.clone().addScaledVector(way.subVectors(ends, tip).normalize(), -path.back);
    const side = new THREE.Vector3(half & 1 ? 1 : -1, half & 2 ? 1 : -1, 0).normalize();
    for (let i = 0; i < POINTS; i++) {
      const k = i / (POINTS - 1);
      this.outer[i].lerpVectors(starts, ends, k);
      this.inner[i].copy(this.outer[i]).addScaledVector(side, WIDE * Math.min(1, k * 2.5) ** 0.8 * (1 - k) ** 0.7);
    }
  }

  /** Up to which point the weapon has come. Returns the points that are new. */
  reach(share: number, now: number, dt: number): number {
    const upTo = Math.min(POINTS, Math.floor(share * (POINTS - 1)) + 1);
    const first = this.done;
    for (let i = first; i < upTo; i++) this.born[i] = now - dt * (1 - (i - first + 1) / (upTo - first));
    this.done = Math.max(first, upTo);
    return this.done - first;
  }

  get last() { return this.done; }

  draw(now: number) {
    const { position, trail } = this.mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    let lives = false;
    for (let i = 0; i < POINTS; i++) {
      const fresh = clamp(1 - (now - this.born[i]) / FADES, 0, 1);
      lives ||= fresh > 0;
      const from = this.inner[i];
      position.setXYZ(i * 2, from.x, from.y, from.z);
      position.setXYZ(i * 2 + 1, this.outer[i].x, this.outer[i].y, this.outer[i].z);
      trail.setXYZ(i * 2, i / (POINTS - 1), 0, fresh);
      trail.setXYZ(i * 2 + 1, i / (POINTS - 1), this.rim, fresh);
    }
    position.needsUpdate = trail.needsUpdate = true;
    this.mesh.visible = lives;
  }
}

export class Energy {
  private trails: Trail[];
  private specks = new Swarm(120);
  private paint: THREE.ShaderMaterial;
  private paths: Path[] | null = null;
  private time = 0;
  private aimed = false;
  private raves = false;
  private now = 0;
  /** From them to the body of whoever they strike, on the board. */
  reach = 4.8;

  private constructor(private id: string, private edge: Edge, private body: THREE.Object3D, private copy: () => THREE.Object3D, private clips: (name: string) => THREE.AnimationClip[]) {
    this.paint = paintOf(edge);
    const most = Math.max(...Object.values(edge.cuts).map((cuts) => cuts.reduce((n, c) => n + (c.stab ? 4 : 1), 0)));
    this.trails = Array.from({ length: most }, () => new Trail(this.paint));
    body.add(...this.trails.map((t) => t.mesh), this.specks.mesh);
  }

  static of(id: string, body: THREE.Object3D, copy: () => THREE.Object3D, clips: (name: string) => THREE.AnimationClip[]) {
    return id in EDGES ? new Energy(id, EDGES[id], body, copy, clips) : null;
  }

  /** They have gone wild, or come back to themselves. */
  set wild(on: boolean) {
    const { wild } = this.edge;
    if (!wild || on === this.raves) return;
    this.raves = on;
    const { body, rim, dark } = this.paint.uniforms;
    [body, rim, dark].forEach((u, i) => u.value.set((on ? wild : this.edge).colors[i]));
  }

  /** An attack begins, whose blow lands `meets` seconds into the move. */
  begin(clip: string, meets: number) {
    const cuts = this.edge.cuts[clip];
    if (!cuts) { this.paths = null; return; }
    const key = `${this.id} ${clip}`;
    if (!paths.has(key)) paths.set(key, follow(this.copy(), this.clips(clip), this.edge, cuts, meets).flatMap((p) => (p.stab ? [p, p, p, p] : [p])));
    this.paths = paths.get(key)!;
    this.time = -1;
    this.aimed = false;
  }

  /** Call each frame after the moves, with the move they are in and how far into it they are. `null` when it is no attack any more. */
  move(dt: number, time: number | null) {
    this.now += dt;
    this.paint.uniforms.time.value = this.now;
    if (this.paths && !this.aimed) {
      // Up to the first cut, because someone who has just come into the picture doesn't have their size on the board yet.
      this.aimed = time !== null && time >= Math.min(...this.paths.map((p) => p.from));
      const unit = this.body.getWorldScale(spot).x;
      this.trails.forEach((t, i) => { t.begin(); if (this.paths![i]) t.aim(this.paths![i], this.reach / unit, 0.5 / unit, i % 4); });
    }
    if (this.paths) {
      this.paths.forEach((path, n) => {
        const t = this.trails[n];
        if (time !== null && time >= path.from && time >= this.time) {
          const fresh = t.reach(clamp((time - path.from) / (path.to - path.from), 0, 1), this.now, dt);
          for (let k = 0; k < fresh; k += 2 * Math.max(2, this.paths!.length)) this.shed(t, t.last - 1 - k);
        }
        t.draw(this.now);
      });
      if (time !== null) this.time = time;
    }
    this.specks.move(dt);
  }

  /** Sparks fly on from the rim, the way it was going. */
  private shed(t: Trail, i: number) {
    if (i < 3) return;
    const unit = this.body.getWorldScale(spot).x;
    const from = this.body.localToWorld(t.outer[i].clone());
    const on = from.clone().sub(this.body.localToWorld(t.outer[i - 3].clone())).normalize().multiplyScalar(unit * (0.5 + 0.8 * Math.random()));
    const drop = unit * 0.35 * Math.random();
    this.specks.send((k, out) => { const o = 1 - (1 - k) ** 2; out.set(from.x + on.x * o, Math.max(0.2, from.y + on.y * o - drop * k * k), from.z + on.z * o); }, 0.2 + 0.25 * Math.random(), unit * (0.035 + 0.05 * Math.random()), pick(this.raves ? this.edge.wild!.specks : this.edge.specks));
  }

  calm() { this.paths = null; for (const t of this.trails) t.mesh.visible = false; this.specks.clear(); }

  dispose() { for (const t of this.trails) t.mesh.geometry.dispose(); this.paint.dispose(); this.specks.dispose(); }
}

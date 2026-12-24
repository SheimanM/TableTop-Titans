// Lyris: real arrows, a bow that fills with cold light, the wind behind her steps and the ring of frost around her when she kneels.
import * as THREE from 'three';
import { cutOut } from './brawler';
import { glaze, tiles, type Glaze } from './glaze';
import { leaf } from './ruin';
import { Motes, PLUME } from './seraph';
import { hues, pick, Swarm } from './swarm';

const { clamp, smoothstep, lerp } = THREE.MathUtils;
/** Seconds: when Q's light starts at the grip, when it reaches the tips, and when the arrow leaves. They fit Frost in lyris.py and the windup in wardens.ts. */
const [KINDLES, BLAZES, LOOSED] = [0.05, 0.34, 0.4];
/** R: when the bow stands in the ground, when the arrow leaves, and when the last of the ring is gone. */
const [PLANTED, FREED, THAWS] = [0.22, 0.7, 1.5];
/** How far out the ring is, in her own size. */
const RING = 0.95;
/** Seconds that the wind follows a step. */
const GUST = 0.2;
/** R: when the frost starts at the burrs, when it is at the tips, and when it draws back and is gone. */
const [CREEPS, CAPPED, THINS, BARE] = [0.1, 0.66, 1.05, 1.7];
/** The colors of the antlers on the chart, and how high above the ground they begin. */
const HORN = [25, 26, 33];
const LEAVES = hues(0x6f8a2c, 0x4f6d22, 0xa8842c, 0x8a5a24);
const PLUMES = hues(0xeae4d6, 0x9c8f7a, 0x5a4a3c);
const ICE = hues(0xffffff, 0xd8f4ff, 0x9adcff, 0x5ab4ff, 0x3a86e8);
const WIND = hues(0xb8f5c4, 0x8ae0a0, 0xd8ffe0);
const spot = new THREE.Vector3();
const size = new THREE.Vector3();
const round = () => Math.random() * Math.PI * 2;

// ---------------------------------------------------------------- the bow

/** Light on the bones, from the grip up to `reach` (1 is the tips), brightest where it is just arriving. */
const cold = () => new THREE.ShaderMaterial({
  uniforms: { reach: { value: 0 }, shown: { value: 0 }, age: { value: 0 } },
  vertexShader: 'attribute float far; varying float f; varying vec3 n; varying vec3 v; void main() { f = far; vec4 p = modelViewMatrix * vec4(position + normal * 0.005, 1.0); n = normalMatrix * normal; v = -p.xyz; gl_Position = projectionMatrix * p; }',
  fragmentShader: `uniform float reach, shown, age; varying float f; varying vec3 n; varying vec3 v;
    void main() {
      float lit = smoothstep(0.0, 0.1, reach - f);
      float front = exp(-pow((reach - f - 0.05) * 9.0, 2.0));
      float rim = 1.0 - abs(dot(normalize(n), normalize(v)));
      float beat = 0.85 + 0.15 * sin(age * 26.0 - f * 14.0);
      gl_FragColor = vec4(mix(vec3(0.16, 0.5, 1.0), vec3(0.85, 0.97, 1.0), clamp(rim * 0.7 + front, 0.0, 1.0)), clamp(lit * (0.62 + 0.35 * rim) * beat + front, 0.0, 1.0) * shown);
      #include <colorspace_fragment>
    }`,
  transparent: true, depthWrite: false, toneMapped: false,
});
/** The part of her that hangs on one bone, with how far each spot is from `start`, as a share of the whole length. */
function part(skin: THREE.SkinnedMesh, name: string, start: number, whole: number): THREE.BufferGeometry {
  const { shape } = cutOut(skin, name);
  if (!shape.attributes.far) {
    shape.computeBoundingBox();
    const box = shape.boundingBox!.getSize(new THREE.Vector3());
    const axis = box.x > box.y && box.x > box.z ? 0 : box.y > box.z ? 1 : 2;
    const p = shape.attributes.position;
    shape.setAttribute('far', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => (start + Math.abs(p.getComponent(i, axis))) / whole), 1));
  }
  return shape;
}

// ---------------------------------------------------------------- arrows in flight

/** One arrow, pointing along +z with its middle at 0. `paint` is null for a plain one. */
const quill = (() => {
  let known: THREE.BufferGeometry | null = null;
  return () => {
    if (known) return known;
    const [at, tint]: number[][] = [[], []];
    const add = (g: THREE.BufferGeometry, color: number) => {
      const c = new THREE.Color(color);
      const p = g.toNonIndexed().attributes.position;
      for (let i = 0; i < p.count; i++) { at.push(p.getX(i), p.getY(i), p.getZ(i)); tint.push(c.r, c.g, c.b); }
    };
    add(new THREE.CylinderGeometry(0.045, 0.045, 3, 6).rotateX(Math.PI / 2), 0x5a4030);
    add(new THREE.ConeGeometry(0.15, 0.55, 4).scale(1, 1, 0.4).rotateX(Math.PI / 2).translate(0, 0, 1.75), 0xc4ccd6);
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.14, 6).rotateX(Math.PI / 2).translate(0, 0, 1.45), 0xd8cdb4);
    for (let i = 0; i < 3; i++) {
      // Both sides, so that a feather never vanishes.
      for (const flip of [1, -1]) {
        const fin = new THREE.BufferGeometry();
        const q = [[0.03, -0.8], [0.2, -1.1], [0.2, -1.5], [0.03, -1.4]].map(([out, z]) => [0.012 * flip, out, z]);
        const order = flip > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        fin.setAttribute('position', new THREE.Float32BufferAttribute(order.flatMap((k) => q[k]), 3));
        add(fin.rotateZ((i * Math.PI * 2) / 3), i ? 0x2c2a30 : 0xf2efe6);
      }
    }
    known = new THREE.BufferGeometry();
    known.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    known.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
    known.computeVertexNormals();
    return known;
  };
})();
const PLAIN = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: true });
const FROSTED = new THREE.MeshBasicMaterial({ color: 0x86d4ff, toneMapped: false });
const VEIL = new THREE.MeshBasicMaterial({ color: 0x4aa8ff, transparent: true, opacity: 0.38, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
/** Everything in it is shared: take it out of the scene, but don't throw it away. */
export function arrow(frozen = false, scale = 1): THREE.Group {
  const root = new THREE.Group();
  const add = (paint: THREE.Material, wide: number, long: number) => {
    const m = new THREE.Mesh(quill(), paint);
    m.scale.set(wide, wide, long);
    m.userData.kept = m.userData.own = true;
    m.raycast = () => {};
    root.add(m);
  };
  add(frozen ? FROSTED : PLAIN, scale * 1.25, scale);
  if (frozen) { add(VEIL, scale * 2.4, scale * 1.06); add(VEIL, scale * 3.8, scale * 1.12); }
  return root;
}

/** An arrow made of nothing but specks of ice, `wide` across its head, pointing along +z. It gathers out of a single arrow while it flies. */
export function iceArrow(wide: number) {
  const long = wide * 2.9;
  const many = 460;
  const mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0).scale(1, 1, 1.7), new THREE.MeshBasicMaterial({ toneMapped: false }), many);
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  const specks = Array.from({ length: many }, (_, i) => {
    const u = Math.random();
    const place = new THREE.Vector3();
    let bright = 0;
    if (i % 20 < 9) {
      // The head: two edges that meet in the point, with a thinner filling, and barbs that reach back.
      const side = Math.random() < 0.5 ? 1 : -1;
      const edge = i % 3 > 0;
      const across = edge ? u : u * Math.random();
      place.set(side * across * wide * 0.5, (Math.random() - 0.5) * 0.3 * wide * (1 - across), long * 0.5 - across * long * 0.3 - (edge ? 0 : Math.random() * long * 0.08));
      bright = edge ? 1 : 0.4;
    } else if (i % 20 < 15) {
      const a = round();
      const r = wide * 0.07 * Math.sqrt(Math.random());
      place.set(Math.cos(a) * r, Math.sin(a) * r, lerp(-0.42, 0.34, u) * long);
      bright = 0.6;
    } else {
      // Three slanting feathers.
      const a = ((i % 3) * Math.PI * 2) / 3 + Math.PI / 2;
      const r = wide * (0.05 + 0.24 * u);
      place.set(Math.cos(a) * r, Math.sin(a) * r, long * (-0.3 - 0.13 * Math.random() - 0.1 * u));
      bright = 0.3;
    }
    mesh.setColorAt(i, ICE[clamp(Math.floor((1 - bright) * 4 + (Math.random() - 0.4) * 2), 0, 4)]);
    return { place, seed: Math.random() * 6.3, size: wide * (0.022 + 0.026 * Math.random()), wild: new THREE.Vector3().randomDirection() };
  });
  const [at, pose, turn, big] = [new THREE.Vector3(), new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3()];
  return {
    mesh,
    show(age: number) {
      const k = smoothstep(age, 0.02, 0.24);
      specks.forEach((s, i) => {
        const beat = Math.sin(age * 19 + s.seed);
        at.copy(s.place).multiplyScalar(0.22 + 0.78 * k).addScaledVector(s.wild, wide * (0.018 * beat + 0.16 * k * (1 - k)));
        mesh.setMatrixAt(i, pose.compose(at, turn, big.setScalar(s.size * k * (1 + 0.3 * beat))));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------- her

export class Ranger {
  private specks = new Swarm(700);
  /** Long thin streaks. */
  private lines = new Swarm(40, true, new THREE.OctahedronGeometry(1, 0).scale(1, 38, 1), 0.6);
  private bow = cold();
  private tip = cold();
  private spell: string | null = null;
  private since = 99;
  private age = 0;
  private way = new THREE.Vector3();

  private frost: Glaze;
  private litter: { leaves: Motes; plumes: Motes };

  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh) {
    const wrap = (name: string, paint: THREE.Material, start: number, whole: number) => {
      const m = new THREE.Mesh(part(skin, name, start, whole), paint);
      m.userData.own = true;
      m.raycast = () => {};
      body.getObjectByName(name)!.add(m);
    };
    // The limbs bend 0.16 away from the grip, and the tips are almost 1 away.
    wrap('bow', this.bow, 0, 1);
    wrap('bowu', this.bow, 0.16, 1);
    wrap('bowd', this.bow, 0.16, 1);
    wrap('arrow', this.tip, 0, 0.86);
    body.add(this.specks.mesh, this.lines.mesh);
    this.frost = this.coat();
    const paint = () => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, flatShading: true, roughness: 0.8 });
    this.litter = { leaves: new Motes(leaf(), paint(), 40, true, [0.9, 1.1]), plumes: new Motes(PLUME(), paint(), 30, true) };
    for (const m of Object.values(this.litter)) { m.mesh.castShadow = true; m.mesh.visible = false; body.add(m.mesh); }
    this.move(0, false);
  }

  /** The move for a step towards `to`, by where that is from the way she faces. */
  step(to: THREE.Vector3 | null): 'Step_F' | 'Step_B' | 'Step_L' | 'Step_R' {
    this.body.getWorldDirection(size);
    if (!to) return 'Step_F';
    this.way.copy(to).sub(this.body.getWorldPosition(spot)).setY(0).normalize();
    const ahead = this.way.dot(size.setY(0).normalize());
    const left = this.way.x * size.z - this.way.z * size.x;
    return Math.abs(ahead) >= Math.abs(left) ? (ahead > 0 ? 'Step_F' : 'Step_B') : left > 0 ? 'Step_L' : 'Step_R';
  }

  cast(slot: string, to: THREE.Vector3 | null = null) {
    this.spell = slot;
    this.since = 0;
    this.step(to); // remembers the way
    if (!to) this.body.getWorldDirection(this.way);
  }

  calm() { this.spell = null; this.since = 99; this.specks.clear(); this.lines.clear(); this.litter.leaves.move(99); this.litter.plumes.move(99); }

  /** Where an arrow leaves the bow. */
  nock(out = new THREE.Vector3()) { return this.body.getObjectByName('bow')!.getWorldPosition(out); }

  move(dt: number, down: boolean, moving = false, slide = 0) {
    this.since += dt;
    this.age += dt;
    const t = this.since;
    const unit = this.body.getWorldScale(size).x;
    this.body.updateWorldMatrix(true, true);
    const glow = !down && this.spell === 'q' ? Math.min(1, Math.max(0, 1 - (t - LOOSED) / 0.28)) : 0;
    this.bow.uniforms.reach.value = 1.15 * smoothstep(t, KINDLES, BLAZES);
    this.bow.uniforms.shown.value = t > KINDLES ? glow : 0;
    // The arrow freezes last, from its tail to its head.
    const leaves = this.spell === 'r' ? FREED : LOOSED;
    this.tip.uniforms.reach.value = 1.2 * smoothstep(t, leaves - 0.26, leaves - 0.04);
    this.tip.uniforms.shown.value = !down && (this.spell === 'q' || this.spell === 'r') && t < leaves + 0.05 ? 1 : 0;
    for (const m of [this.bow, this.tip]) m.uniforms.age.value = this.age;
    this.body.traverse((o) => { if (o instanceof THREE.Mesh && (o.material === this.bow || o.material === this.tip)) o.visible = o.material.uniforms.shown.value > 0; });
    if (!down) this.work(dt, t, unit);
    this.frost.lit.value = !down && this.spell === 'r' ? smoothstep(t, CREEPS, CAPPED) * (1 - smoothstep(t, THINS, BARE)) : 0;
    this.frost.mesh.visible = this.frost.lit.value > 0;
    this.shed(dt, moving && !down, unit, slide);
    this.specks.move(dt);
    this.lines.move(dt);
  }

  private work(dt: number, t: number, unit: number) {
    // Q: cold falls off the bones that already glow.
    if (this.spell === 'q' && t > KINDLES && t < LOOSED + 0.1) for (let n = this.specks.take('cold', 90, dt); n > 0; n--) {
      const up = Math.random() < 0.5;
      const limb = this.body.getObjectByName(up ? 'bowu' : 'bowd')!;
      const from = limb.localToWorld(new THREE.Vector3(0, 0, 0)).sub(this.nock()).multiplyScalar(Math.random() * 5.6 * smoothstep(t, KINDLES, BLAZES)).add(this.nock());
      const [dx, dz, fall] = [(Math.random() - 0.5) * 0.25 * unit, (Math.random() - 0.5) * 0.25 * unit, (0.12 + 0.22 * Math.random()) * unit];
      this.specks.send((k, out) => out.set(from.x + dx * k, from.y - fall * k * k, from.z + dz * k), 0.35 + 0.3 * Math.random(), (0.01 + 0.013 * Math.random()) * unit, pick(ICE));
    }
    // E: the wind stays behind where she came from.
    if (this.spell === 'e' && t < GUST) for (let n = this.lines.take('wind', 130, dt); n > 0; n--) {
      this.body.getWorldPosition(spot);
      const [side, high, back, drift] = [(Math.random() - 0.5) * 0.62 * unit, (0.12 + 1.45 * Math.random()) * unit, (0.1 + 0.35 * Math.random()) * unit, (0.15 + 0.2 * Math.random()) * unit];
      const { x: wx, z: wz } = this.way;
      const [x, y, z] = [spot.x - wx * back + wz * side, spot.y + high, spot.z - wz * back - wx * side];
      this.lines.send((k, out) => out.set(x - wx * drift * k, y, z - wz * drift * k), 0.28 + 0.16 * Math.random(), (0.0085 + 0.007 * Math.random()) * unit, pick(WIND));
    }
    // R: a ring of frost runs round her from where the bow stands, with six points like a snowflake.
    if (this.spell === 'r' && t >= PLANTED && t < THAWS - 0.5) {
      this.body.getWorldPosition(spot);
      const [x, y, z] = [spot.x, spot.y, spot.z];
      const open = smoothstep(t, PLANTED, PLANTED + 0.26);
      for (let n = this.specks.take('frost', 900, dt); n > 0; n--) {
        const kind = Math.random();
        const small = (0.018 + 0.022 * Math.random()) * unit;
        if (kind < 0.55) {
          const [a, r, turn] = [round(), RING * unit * open * (0.97 + 0.07 * Math.random()), 0.7 + 0.5 * Math.random()];
          const lift = Math.random() < 0.25 ? 0.35 * Math.random() * unit : 0.03 * unit;
          this.specks.send((k, out) => out.set(x + Math.cos(a + turn * k) * r, y + 0.03 * unit + lift * k, z + Math.sin(a + turn * k) * r), 0.45 + 0.25 * Math.random(), small, pick(ICE));
        } else if (kind < 0.9) {
          const spoke = (Math.floor(Math.random() * 6) * Math.PI) / 3 + this.facing();
          const u = 0.15 + 0.8 * Math.random();
          // Each ray of the snowflake has two pairs of branches.
          const branch = Math.random() < 0.45 ? (Math.random() < 0.5 ? 1 : -1) * 0.2 * Math.random() : 0;
          const base = branch ? (Math.random() < 0.5 ? 0.45 : 0.7) + Math.abs(branch) * 0.8 : u;
          const [sx, sz] = [(Math.cos(spoke) * base - Math.sin(spoke) * branch) * RING * unit * open, (Math.sin(spoke) * base + Math.cos(spoke) * branch) * RING * unit * open];
          this.specks.send((_, out) => out.set(x + sx, y + 0.03 * unit, z + sz), 0.4 + 0.25 * Math.random(), small * 0.85, pick(ICE));
        } else {
          const [a, r, high] = [round(), RING * unit * Math.sqrt(Math.random()) * open, (0.5 + 0.7 * Math.random()) * unit];
          this.specks.send((k, out) => out.set(x + Math.cos(a + k) * r, y + high * k, z + Math.sin(a + k) * r), 0.7 + 0.3 * Math.random(), small * 0.8, pick(ICE));
        }
      }
    }
  }

  /** The coat of frost over the antlers, from the skull to the tips. */
  private coat(): Glaze {
    const top = tiles(this.skin, (q) => q.bone === 'head').reduce((high, q) => Math.max(high, q.mid.y), 0);
    // The antlers are all of the bone colors above the crown of the skull.
    const low = top - 0.5;
    return glaze(this.skin, (q) => q.bone === 'head' && q.mid.y > low && HORN.includes(q.color), `
      float up = clamp((home.y - ${low.toFixed(4)}) / ${(top - low).toFixed(4)}, 0.0, 1.0);
      float edge = lit * 1.35 - up - 0.28 * noiseG(home * 26.0);
      float front = exp(-pow((edge - 0.05) * 11.0, 2.0));
      tint = mix(vec3(0.46, 0.78, 1.0), vec3(0.95, 0.99, 1.0), clamp(0.55 * noiseG(home * 90.0) + 0.55 * rim + front, 0.0, 1.0));
      shown = smoothstep(0.0, 0.05, edge) * (0.8 + 0.2 * rim);`, 0.0065);
  }

  /** What comes loose from their hair and their dress as they walk. `slide` is how fast the ground passes under someone who walks in place. */
  private shed(dt: number, moving: boolean, unit: number, slide: number) {
    const { leaves, plumes } = this.litter;
    if (moving) for (let n = leaves.take('trail', 9, dt); n > 0; n--) {
      this.body.getWorldPosition(spot);
      this.body.getWorldDirection(size).setY(0).normalize();
      const [side, high, back] = [(Math.random() - 0.5) * 0.5 * unit, (0.5 + 0.85 * Math.random()) * unit, (0.16 + 0.12 * Math.random()) * unit];
      const from = new THREE.Vector3(spot.x - size.x * back + size.z * side, spot.y + high, spot.z - size.z * back - size.x * side);
      const life = 1.5 + 0.8 * Math.random();
      // Down just as it fades.
      const way = new THREE.Vector3((Math.random() - 0.5) * 0.14 * unit, -(high - 0.03 * unit) / life, (Math.random() - 0.5) * 0.14 * unit + slide);
      if (Math.random() < 0.4) plumes.toss(from, way, life, (0.24 + 0.09 * Math.random()) * unit, PLUMES, 0.07 * unit);
      else leaves.toss(from, way, life, (0.15 + 0.07 * Math.random()) * unit, LEAVES, 0.07 * unit);
    }
    leaves.move(dt);
    plumes.move(dt);
  }

  private facing() { this.body.getWorldDirection(size); return Math.atan2(size.z, size.x); }

  dispose() { this.specks.dispose(); this.lines.dispose(); this.bow.dispose(); this.tip.dispose(); this.frost.dispose(); this.litter.leaves.dispose(); this.litter.plumes.dispose(); }
}

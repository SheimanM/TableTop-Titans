// Grusk: axes that can leave the hand, blades that drip, skin that reddens, and slashes that follow the blades along the ground.
import * as THREE from 'three';
import { alsoPainted } from './handpaint';
import { light } from './orb';
import { grow, sendFirst } from './swarm';

/** Each of these can go on its own. His restless stand and his fall are `stand` and `falls` in LOOKS. */
export const SCARS = {
  /** The war paint glows as his health drops. */ paint: true,
  /** He breathes harder as his health drops. */ breath: true,
};

const jitter = (n: number) => (Math.random() - 0.5) * 2 * n;
const spot = new THREE.Vector3();

// ---------------------------------------------------------------- blood

interface Drop { at: THREE.Vector3; go: THREE.Vector3; size: number; age: number; landed: boolean; turn: number; tint: Tint }
/** The color of a drop in the air, of the stain it makes and of the stain once it has dried. */
export interface Tint { wet: number; lands: number; dries: number }
const RED: Tint = { wet: 0xc41018, lands: 0x8c0a10, dries: 0x4a0a0c };
const MOST = 900;
/** Seconds that a stain stays on the ground. */
const DRIES = 3.5;
const FALLS = 32;

/** Every loose drop on the board and the stains they leave, drawn together in one go. */
export class Blood {
  private drops: Drop[] = [];
  private mesh: THREE.InstancedMesh;
  private pose = new THREE.Matrix4();
  private turn = new THREE.Quaternion();
  private size = new THREE.Vector3();
  private color = new THREE.Color();

  constructor(scene: THREE.Object3D, private ground = 0.13, private unit = 1) {
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), MOST);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, this.color); // makes room for the colors before the first frame
    this.mesh.raycast = () => {};
    scene.add(this.mesh);
  }

  clear() { this.drops = []; this.mesh.count = 0; }

  drip(at: THREE.Vector3, vx: number, vy: number, vz: number, size: number, tint = RED) {
    if (this.drops.length >= MOST) this.drops.shift();
    this.drops.push({ at: at.clone(), go: new THREE.Vector3(vx, vy, vz), size: size * (0.7 + Math.random() * 0.6), age: 0, landed: false, turn: Math.random() * Math.PI, tint });
  }

  move(dt: number) {
    grow(this.drops, dt, () => DRIES);
    this.mesh.count = this.drops.length;
    this.mesh.visible = this.drops.length > 0;
    if (!this.drops.length) return;
    this.drops.forEach((d, i) => {
      if (!d.landed) {
        d.go.y -= FALLS * this.unit * dt;
        d.at.addScaledVector(d.go, dt);
        if (d.at.y <= this.ground) {
          d.landed = true;
          d.age = 0;
          d.at.y = this.ground + Math.random() * 0.02 * this.unit;
        }
      }
      const t = d.age / DRIES;
      // A stain spreads as it lands and shrinks away as it dries.
      const s = d.landed ? d.size * (1.2 + Math.min(1, d.age * 8) * 0.9) * Math.min(1, (1 - t) * 2.5) : d.size;
      this.turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, d.turn);
      if (d.landed) this.size.set(s * 1.35, 0.012 * this.unit, s);
      else this.size.set(s * 0.75, s * 1.5, s * 0.75);
      this.mesh.setMatrixAt(i, this.pose.compose(d.at, this.turn, this.size));
      this.mesh.setColorAt(i, d.landed ? this.color.setHex(d.tint.lands).lerp(DRY.setHex(d.tint.dries), t) : this.color.setHex(d.tint.wet));
    });
    sendFirst(this.mesh.instanceMatrix, this.drops.length * 16);
    sendFirst(this.mesh.instanceColor!, this.drops.length * 3);
  }
}
const DRY = new THREE.Color();

// ---------------------------------------------------------------- skin

/** Columns of the wardens' color chart: orc (and orcD after it), iron and blade in PAL, wkit.py. All are in its top row. */
const [SKIN, IRON, BLADE] = [4, 13, 15];
/** War paint on his face and chest: crimson in PAL, which nothing else on him uses. */
const PAINT = 70;
interface Dyes { rage: { value: number }; blood: { value: number }; glow: { value: number } }
/** A copy of the wardens' paint whose green skin can redden and whose blades can be bloodied. */
function dyed(base: THREE.Material): { paint: THREE.Material; dyes: Dyes } {
  const paint = base.clone();
  const dyes: Dyes = { rage: { value: 0 }, blood: { value: 0 }, glow: { value: 0 } };
  paint.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    Object.assign(shader.uniforms, dyes);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float rage;\nuniform float blood;\nuniform float glow;\nvarying float vWet;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float column = floor(vMapUv.x * 32.0);
        if (vMapUv.y < 0.25) {
          float light = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          if (column == ${SKIN}.0 || column == ${SKIN + 1}.0) diffuseColor.rgb = mix(diffuseColor.rgb, light * vec3(1.75, 0.2, 0.13), rage);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.008, 0.014), blood * smoothstep(0.25, 0.6, vWet));
        float warpaint = glow * step(vWet, -0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.03, 0.01), min(1.0, warpaint));`)
      .replace('#include <lights_physical_fragment>', 'totalEmissiveRadiance += vec3(1.9, 0.13, 0.02) * warpaint;\n#include <lights_physical_fragment>');
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float wet;\nvarying float vWet;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWet = wet;');
  };
  paint.customProgramCacheKey = () => `${base.customProgramCacheKey()} dyed`;
  return { paint, dyes };
}

// ---------------------------------------------------------------- axes

interface Axe { shape: THREE.BufferGeometry; edge: THREE.Vector3[]; head: THREE.Vector3 }
const axes = new WeakMap<THREE.BufferGeometry, Record<string, Axe>>();
/** The part of a model that hangs on one bone, as a shape of its own with its middle where the hand holds it. */
export function cutOut(skin: THREE.SkinnedMesh, name: string): Axe {
  const known = axes.get(skin.geometry) ?? {};
  axes.set(skin.geometry, known);
  if (known[name]) return known[name];
  const { position, normal, uv, skinIndex, skinWeight } = skin.geometry.attributes;
  const bone = skin.skeleton.bones.findIndex((b) => b.name === name);
  const place = skin.skeleton.boneInverses[bone].clone().multiply(skin.bindMatrix);
  const turn = new THREE.Matrix3().getNormalMatrix(place);
  const on = (v: number) => [0, 1, 2, 3].some((k) => skinIndex.getComponent(v, k) === bone && skinWeight.getComponent(v, k) > 0.5);
  const [at, out, map, wet, from]: number[][] = [[], [], [], [], []];
  // How bloody each spot can get: the blades all over, the iron behind them in patches.
  const all = (skin.geometry.attributes.wet ?? new THREE.BufferAttribute(new Float32Array(position.count), 1)) as THREE.BufferAttribute;
  skin.geometry.setAttribute('wet', all);
  const edge: THREE.Vector3[] = [];
  const index = skin.geometry.index;
  const count = index?.count ?? position.count;
  for (let i = 0; i < count; i += 3) {
    const tri = [0, 1, 2].map((k) => index ? index.getX(i + k) : i + k);
    if (!tri.every(on)) continue;
    for (const v of tri) {
      const p = new THREE.Vector3().fromBufferAttribute(position, v).applyMatrix4(place);
      at.push(p.x, p.y, p.z);
      const n = new THREE.Vector3().fromBufferAttribute(normal, v).applyMatrix3(turn).normalize();
      out.push(n.x, n.y, n.z);
      map.push(uv.getX(v), uv.getY(v));
      from.push(v);
      const column = uv.getY(v) < 0.25 ? Math.floor(uv.getX(v) * 32) : -1;
      if (column === BLADE) edge.push(p);
      all.setX(v, column === BLADE ? 1 : column === IRON ? 0.2 + 0.6 * Math.abs(Math.sin(p.x * 91 + p.y * 57 + p.z * 73)) : 0);
      wet.push(all.getX(v));
    }
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  shape.setAttribute('normal', new THREE.Float32BufferAttribute(out, 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(map, 2));
  alsoPainted(skin.geometry, shape, from);
  shape.setAttribute('wet', new THREE.Float32BufferAttribute(wet, 1));
  const head = edge.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(edge.length || 1);
  return (known[name] = { shape, edge, head });
}

/** Marks the war paint for the paint above, and returns the middle of each stroke as its bone sees it. */
const strokes = new WeakMap<THREE.BufferGeometry, Array<{ bone: number; at: THREE.Vector3 }>>();
function warpaint(skin: THREE.SkinnedMesh) {
  const known = strokes.get(skin.geometry);
  if (known) return known;
  const { position, uv, skinIndex, wet } = skin.geometry.attributes;
  const bones = skin.skeleton.bones;
  const on = ['chest', 'head'].map((n) => bones.findIndex((b) => b.name === n));
  const sums = new Map<string, { bone: number; at: THREE.Vector3; n: number }>();
  for (let i = 0; i < position.count; i++) {
    const bone = skinIndex.getX(i);
    if (Math.floor(uv.getX(i) * 32) + 32 * Math.floor(uv.getY(i) * 4) !== PAINT || !on.includes(bone)) continue;
    spot.fromBufferAttribute(position, i).applyMatrix4(skin.bindMatrix).applyMatrix4(skin.skeleton.boneInverses[bone]);
    (wet as THREE.BufferAttribute).setX(i, -1);
    const key = `${bone} ${spot.x > 0}`;
    const sum = sums.get(key) ?? { bone, at: new THREE.Vector3(), n: 0 };
    sum.at.add(spot);
    sum.n++;
    sums.set(key, sum);
  }
  const found = [...sums.values()].map(({ bone, at, n }) => ({ bone, at: at.divideScalar(n) }));
  strokes.set(skin.geometry, found);
  return found;
}

/** Turns a bone a little further than its move does. A move that holds still doesn't set its bones again, so this remembers what it had set. */
class Nudge {
  private set = new THREE.Quaternion();
  private was = new THREE.Quaternion(9, 9, 9, 9);
  constructor(private bone: THREE.Object3D) {}
  turn(x: number) {
    if (!this.bone.quaternion.equals(this.was)) this.set.copy(this.bone.quaternion);
    this.bone.quaternion.copy(this.set).multiply(nudged.setFromAxisAngle(SIDE, x));
    this.was.copy(this.bone.quaternion);
  }
}
const nudged = new THREE.Quaternion();
const SIDE = new THREE.Vector3(1, 0, 0);

const HANDS = ['axer', 'axel'] as const;
export class Brawler {
  private bones: THREE.Object3D[];
  private cuts: Axe[];
  private dyes: Dyes;
  readonly paint: THREE.Material;
  private owed = 0;
  /** What he is heading for: 1 while the effect lasts. */
  raging = false;
  bleeding = false;
  /** How much of the right axe there is, 0 to 1. */
  axe = 1;
  private shown = 1;
  /** Whether he is in the middle of his spin, which flings more blood about. */
  whirls = false;
  /** How badly he is hurt, 0 to 1. */
  hurt = 0;
  private worn = 0;
  private lungs = 0;
  private glows: Array<THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>;
  private chest: Record<'spine' | 'chest' | 'head' | 'jaw' | 'upperarml' | 'upperarmr', Nudge>;
  /** The axe last thrown, and the seconds it can still drip. */
  private gone: { axe: THREE.Mesh; left: number } | null = null;

  constructor(body: THREE.Object3D, skin: THREE.SkinnedMesh, base: THREE.Material) {
    this.bones = HANDS.map((n) => body.getObjectByName(n)!);
    this.cuts = HANDS.map((n) => cutOut(skin, n));
    ({ paint: this.paint, dyes: this.dyes } = dyed(base));
    skin.material = this.paint;
    this.glows = warpaint(skin).map(({ bone, at }) => {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), light(0xff4a1c, 0, 0.62));
      m.position.copy(at).z += 0.02;
      m.visible = false;
      m.userData.own = true;
      m.raycast = () => {};
      skin.skeleton.bones[bone].add(m);
      return m;
    });
    const nudge = (n: string) => new Nudge(body.getObjectByName(n)!);
    this.chest = { spine: nudge('spine'), chest: nudge('chest'), head: nudge('head'), jaw: nudge('jaw'), upperarml: nudge('upperarml'), upperarmr: nudge('upperarmr') };
  }

  /** How much bigger than usual he stands. */
  get size() { return 1 + 0.1 * THREE.MathUtils.smoothstep(this.dyes.rage.value, 0, 1); }

  /** Call each frame after the moves. */
  move(dt: number, down = false) {
    this.breathe(dt, down);
    const towards = (d: { value: number }, on: boolean, up: number, down: number) => { d.value = THREE.MathUtils.clamp(d.value + (on ? dt / up : -dt / down), 0, 1); };
    towards(this.dyes.rage, this.raging, 0.55, 0.8);
    towards(this.dyes.blood, this.bleeding, 0.3, 0.6);
    // It is gone at once, and grows back smoothly between game steps.
    this.shown = this.axe < this.shown ? this.axe : Math.min(this.axe, this.shown + dt * 4);
    this.bones[0].scale.setScalar(Math.max(0.001, this.shown));
  }

  /** The worse he is hurt, the harder and faster he breathes, and the brighter the war paint. */
  private breathe(dt: number, down: boolean) {
    const to = down ? 0 : this.hurt;
    this.worn += THREE.MathUtils.clamp(to - this.worn, -dt * (down ? 4 : 1.5), dt * 1.5);
    const w = this.worn;
    this.lungs = (this.lungs + dt * (0.5 + 0.75 * w)) % 1;
    // Quick in, slow out.
    const full = this.lungs < 0.4 ? THREE.MathUtils.smoothstep(this.lungs, 0, 0.4) : 1 - THREE.MathUtils.smoothstep(this.lungs, 0.4, 1);
    this.dyes.glow.value = SCARS.paint ? w * (0.72 + 0.5 * full) : 0;
    for (const m of this.glows) {
      m.visible = SCARS.paint && w > 0.02;
      m.scale.set(1.25, 0.9, 0.5).multiplyScalar(0.075 + 0.03 * w * full);
      m.material.uniforms.shown.value = w * (0.42 + 0.38 * full);
    }
    if (!SCARS.breath || w === 0) return;
    const { spine, chest, head, jaw, upperarml, upperarmr } = this.chest;
    spine.turn(w * 0.14);
    chest.turn(w * (0.12 - 0.24 * full));
    head.turn(w * (0.13 * full - 0.2));
    jaw.turn(w * 0.2 * (1 - full));
    // The shoulders come up with it.
    upperarml.turn(-w * 0.1 * full);
    upperarmr.turn(-w * 0.1 * full);
  }

  calm() {
    this.worn = 0;
    this.raging = this.bleeding = false;
    this.dyes.rage.value = this.dyes.blood.value = 0;
  }

  /** The middle of both blades on the board, right hand first. */
  heads(): [THREE.Vector3, THREE.Vector3] {
    return this.bones.map((b, i) => b.localToWorld(this.cuts[i].head.clone())) as [THREE.Vector3, THREE.Vector3];
  }

  /** The right axe, to be thrown. Its shape and paint belong to him, so don't dispose of them. */
  loose(): THREE.Mesh {
    const m = new THREE.Mesh(this.cuts[0].shape, this.paint);
    m.scale.copy(this.bones[0].parent!.getWorldScale(spot));
    m.castShadow = true;
    m.userData.kept = true;
    this.gone = { axe: m, left: 0.6 };
    return m;
  }

  /** Blood off both blades. `unit` is the size of things: 1 in the game. */
  drip(dt: number, blood: Blood, moving: boolean, unit = 1) {
    if (this.gone && (this.gone.left -= dt) <= 0) this.gone = null;
    if (!this.bleeding || this.dyes.blood.value < 0.9) return;
    this.owed += dt * (this.gone ? 120 : moving || this.whirls ? 95 : 40);
    for (; this.owed >= 1; this.owed--) {
      const i = Math.random() < 0.5 && (this.gone || this.shown > 0.5) ? 0 : 1;
      const { edge } = this.cuts[i];
      blood.drip((i === 0 && this.gone ? this.gone.axe : this.bones[i]).localToWorld(spot.copy(edge[Math.floor(Math.random() * edge.length)])), jitter(0.5) * unit, -Math.random() * unit, jitter(0.5) * unit, 0.1 * unit);
    }
  }

  /** Blood that flies off where the blades meet. */
  splash(blood: Blood, unit = 1) {
    const [a, b] = this.heads();
    for (let i = 0; i < 60; i++) {
      const [way, v] = [Math.random() * Math.PI * 2, 2 + Math.random() * 7];
      blood.drip(spot.lerpVectors(a, b, Math.random()), Math.cos(way) * v * unit, (2 + Math.random() * 8) * unit, Math.sin(way) * v * unit, 0.11 * unit);
    }
  }

  dispose() { this.paint.dispose(); for (const m of this.glows) { m.geometry.dispose(); m.material.dispose(); } }
}

// ---------------------------------------------------------------- slashes

/** A flat sickle of light round the middle. Its sharp end lies along +x and it thins out behind, `long` radians on. */
export function slash(radius: number, wide: number, long: number, color: number): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const [at, tint, index]: number[][] = [[], [], []];
  const [c, steps] = [new THREE.Color(color), 40];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // Quick to its full width behind the point, then a long taper.
    const w = wide * Math.min(1, t * 7) ** 0.6 * (1 - t) ** 0.5;
    const see = (1 - t) ** 0.55;
    for (const [r, a] of [[radius, see], [radius - w * 0.4, see], [radius - w, 0.25 * see]]) {
      at.push(Math.cos(t * long) * r, 0, Math.sin(t * long) * r);
      tint.push(c.r, c.g, c.b, a);
    }
    if (i) for (const k of [0, 1]) { const [p, q] = [(i - 1) * 3 + k, i * 3 + k]; index.push(p, q, p + 1, q, q + 1, p + 1); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(tint, 4));
  geo.setIndex(index);
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, forceSinglePass: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
}

/** Slashes on the ground under both axes while he spins. Put `root` at his feet. */
export class Slashes {
  readonly root = new THREE.Group();
  private arms: Array<{ turn: THREE.Group; paint: THREE.MeshBasicMaterial[]; last: number | null }> = [];
  private way = 1;

  constructor(radius: number) {
    // The right axe cuts round the rim, the left one further in.
    for (const [far, wide, long] of [[0.98, 0.3, 3.4], [0.66, 0.24, 2.7]]) {
      const turn = new THREE.Group();
      const cuts = [slash(radius * far, radius * wide, long, 0x4a4650), slash(radius * (far - 0.025), radius * wide * 0.55, long * 0.85, 0xffffff), slash(radius * (far - wide * 0.78), radius * 0.035, long * 0.7, 0xffffff)];
      cuts.forEach((m, i) => { m.position.y = i * 0.01; m.rotation.y = -i * 0.06; });
      turn.add(...cuts);
      this.root.add(turn);
      this.arms.push({ turn, paint: cuts.map((m) => m.material), last: null });
    }
  }

  /** `shown` is how bright they are. */
  move(by: Brawler | null, shown: number) {
    const heads = by?.heads();
    const { x, z } = this.root.getWorldPosition(spot);
    this.arms.forEach((arm, i) => {
      if (heads) {
        const angle = Math.atan2(heads[i].z - z, heads[i].x - x);
        const step = arm.last === null ? 0 : Math.atan2(Math.sin(angle - arm.last), Math.cos(angle - arm.last));
        if (Math.abs(step) > 0.02) this.way = Math.sign(step);
        arm.last = angle;
        // The tail lies behind the blade, whichever way he turns.
        arm.turn.rotation.y = -angle;
        arm.turn.scale.z = -this.way;
      }
      for (const p of arm.paint) p.opacity = shown;
    });
  }
}

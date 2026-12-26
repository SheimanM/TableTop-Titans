// Caelia: wings that never stop beating, a lance that can glow and leave the hand, the swirl of light a new one comes out of, the motes that fall from the wings, and the halo they lend to friends.
import * as THREE from 'three';
import { cutOut } from './brawler';
import { grow, lifeOf, sendFirst } from './swarm';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const RAD = Math.PI / 180;
/** The angelic details, each of which can go on its own. Gold in the marble, the hems, the feather tips and the eyes are in the model: see caelia.py. */
export const GRACES = {
  /** Rays that turn around the halo, brighter during a spell. */ rays: true,
  /** The gold on the feathers shines during W and R. */ wings: true,
  /** The eyes shine brightest when she looks up during W. */ eyes: true,
  /** Light on the ground beneath her. */ pool: true,
  /** Now and then a feather drifts down. */ feathers: true,
  /** She breaks into light and feathers when she falls. The move for it is `falls` in LOOKS. */ parting: true,
};
const shine = (color: number, opacity: number, back = true) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, forceSinglePass: true, opacity, depthWrite: false, side: back ? THREE.DoubleSide : THREE.FrontSide, toneMapped: false });

// ---------------------------------------------------------------- wings

/** Degrees: how far the wing is lifted at the shoulder, at the elbow and at the wrist, and how far each of those is swept back. */
type Pose = [lift: number, elbow: number, wrist: number, sweep: number, bend: number, curl: number];
const PARTS = ['winga', 'wingb', 'wingc'] as const;
interface Joint { bone: THREE.Object3D; part: number; side: number; rest: THREE.Quaternion; /** The way it faces in the model when nothing moves. */ world: THREE.Quaternion }

/** The wings beat from back to front, so they never pass through each other. Each joint follows the one before it, so the tips trail behind. */
const beat = (phase: number, much: number): Pose => [15 + 4 * much * Math.cos(phase), -8, -15 + 5 * much * Math.cos(phase - 0.9), 23 + 22 * much * Math.sin(phase), 4 + 9 * much * Math.sin(phase - 0.75), 4 + 15 * much * Math.sin(phase - 1.4)];
/** The swoop: up with the wings drawn back, one great beat, then down like a falcon. Seconds into it, and the pose. */
const SWOOP: Array<[number, Pose]> = [
  [0, [15, -8, -15, 28, 4, 4]], [0.12, [8, -6, -8, 2, -4, -10]], [0.33, [32, 2, 0, 56, 8, 8]], [0.5, [6, -8, -14, -14, -8, -16]], [0.62, [12, 8, -24, 52, 6, 10]], [0.78, [22, 6, -16, 50, 8, 12]], [0.95, [30, 2, -4, 12, -4, -8]], [1.25, [15, -8, -15, 28, 4, 4]],
];
const FOLDED: Pose = [10, -34, -44, 54, 8, 6];
/** Wide open and raised, as the light takes her. */
const OPEN: Pose = [36, 6, -6, 2, 0, 0];
/** On their back, with the wings open on the ground. */
const SPREAD: Pose = [18, -4, -10, -17, 0, 0];
/** Seconds that one beat takes, standing and flying. */
const [SLOW, QUICK] = [2.3, 1.45];

function along(keys: Array<[number, Pose]>, t: number): Pose {
  const i = keys.findIndex(([at]) => at > t);
  if (i <= 0) return keys[i < 0 ? keys.length - 1 : 0][1];
  const [[a, p], [b, q]] = [keys[i - 1], keys[i]];
  const k = smoothstep(t, a, b);
  return p.map((v, n) => lerp(v, q[n], k)) as Pose;
}

// ---------------------------------------------------------------- the lance

/** Seconds into the throw: when it leaves the hand, when a new one can be seen in the swirl, and when that is all the way out. */
const [LEAVES, COMES, OUT] = [0.45, 0.84, 1.12];
/** The swirl: when it gathers and scatters, and where it is above the reaching hand. */
const [OPENS, SHUTS] = [0.5, 1.2];
/** Seconds that motes fall from the wings during R: as long as it protects. */
const SHEDS = 3;
const SWIRL = new THREE.Vector3(-0.4, 2.05, 0.12);

interface Heat { heat: { value: number }; cut: { value: number }; /** How long the part is that is still forming. */ melt: { value: number } }
/** A copy of the wardens' paint that can glow orange all over. It forms out of light just below `cut`, and nothing above that is drawn. */
function heated(base: THREE.Material): { paint: THREE.Material; heat: Heat } {
  const paint = base.clone();
  const heat: Heat = { heat: { value: 0 }, cut: { value: 1e6 }, melt: { value: 1 } };
  paint.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    Object.assign(shader.uniforms, heat);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vHigh;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvHigh = (modelMatrix * vec4(transformed, 1.0)).y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float heat;\nuniform float cut;\nuniform float melt;\nvarying float vHigh;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nfloat formed = (cut - vHigh) / melt;\nif (formed < 1.0 && formed < fract(sin(dot(floor(gl_FragCoord.xy / 2.0), vec2(12.9898, 78.233))) * 43758.5453)) discard;\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.24, 0.01), heat * 0.9);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(1.05, 0.27, 0.01), heat) + vec3(1.0, 0.8, 0.4) * (1.0 - smoothstep(0.0, 1.6, formed));');
  };
  paint.customProgramCacheKey = () => `${base.customProgramCacheKey()} heated`;
  return { paint, heat };
}

interface Glow { gild: { value: number }; eyes: { value: number }; dawn: { value: number }; gone: { value: number }; melt: { value: number } }
/** A copy of the wardens' paint for the statue: its gold and its eyes can shine, `dawn` lights all of it, and what is below `gone` has turned to light. */
export function hallowed(base: THREE.Material): { paint: THREE.Material; glow: Glow } {
  const paint = base.clone();
  const glow: Glow = { gild: { value: 0 }, eyes: { value: 0 }, dawn: { value: 0 }, gone: { value: -1e6 }, melt: { value: 1 } };
  paint.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    Object.assign(shader.uniforms, glow);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vHigh;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvHigh = (modelMatrix * vec4(transformed, 1.0)).y;');
    // The places of three colors in the color chart: the soft gold, the cloth white where it begins, and the eyes.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float gild;\nuniform float eyes;\nuniform float dawn;\nuniform float gone;\nuniform float melt;\nvarying float vHigh;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float left = (vHigh - gone) / melt;
        if (left < 1.0 && left < fract(sin(dot(floor(gl_FragCoord.xy / 2.0), vec2(12.9898, 78.233))) * 43758.5453)) discard;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec2 chart = floor(vMapUv * vec2(32.0, 4.0));
        float gilt = chart == vec2(31.0, 3.0) ? 1.0 : chart == vec2(22.0, 1.0) ? 0.22 : 0.0;
        totalEmissiveRadiance += vec3(1.0, 0.68, 0.26) * gilt * gild;
        if (chart == vec2(9.0, 3.0)) totalEmissiveRadiance += vec3(1.0, 0.8, 0.4) * eyes;
        totalEmissiveRadiance += vec3(1.0, 0.88, 0.62) * (dawn + 1.0 - smoothstep(0.0, 1.8, left));`)
      // Nobody of her side may be left to see the place, and then the board there is gray. Her light still shows.
      .replace('texture2D(seenMap, vBoard).r', 'max(texture2D(seenMap, vBoard).r, min(1.0, dawn * 3.0))');
  };
  paint.customProgramCacheKey = () => `${base.customProgramCacheKey()} hallowed`;
  return { paint, glow };
}

const FORWARD = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);
const spot = new THREE.Vector3();
const turned = new THREE.Quaternion();
const swept = new THREE.Quaternion();
const back = new THREE.Quaternion();
const at = new THREE.Vector3();
const pose = new THREE.Matrix4();
const place = new THREE.Matrix4();
const size = new THREE.Vector3();
const middle = new THREE.Vector3();

export class Seraph {
  private joints: Joint[] = [];
  private lance: THREE.Mesh;
  private bone: THREE.Object3D;
  private hips: THREE.Object3D;
  private stands: number;
  private motes = new Motes();
  /** The lance in flight. */
  private thrown: THREE.Object3D | null = null;
  /** The blaze around a glowing lance. */
  private aura: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private feathers = new Motes(PLUME(), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, flatShading: true, emissive: 0x4a463c }), 60, true);
  private flesh: ReturnType<typeof hallowed>;
  private crown: ReturnType<typeof sunburst>;
  private pool: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** 0 to 1: how much of a spell's light is on her halo, her wings and her eyes. */
  private flare = 0;
  private gilded = 0;
  private gaze = 0;
  private paint: ReturnType<typeof heated>;
  private hot: ReturnType<typeof heated>;
  /** From the grip to the point, and to the other end. */
  private tip = new THREE.Vector3();
  private butt = new THREE.Vector3();
  private phase = Math.random() * Math.PI * 2;
  private pose: Pose = beat(this.phase, 1);
  private spell: string | null = null;
  private since = 0;
  /** Seconds since they fell. */
  private fallen = 0;

  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh, private base: THREE.Material) {
    // The model is as it was built until its first move, so this is how the wings are attached.
    body.updateMatrixWorld(true);
    const home = body.getWorldQuaternion(new THREE.Quaternion()).invert();
    PARTS.forEach((name, part) => ['l', 'r'].forEach((s) => {
      const bone = body.getObjectByName(name + s)!;
      this.joints.push({ bone, part, side: s === 'l' ? 1 : -1, rest: bone.quaternion.clone(), world: bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(home) });
    }));
    this.bone = body.getObjectByName('lance')!;
    this.hips = body.getObjectByName('hips')!;
    this.stands = this.hips.position.y;
    const { shape } = cutOut(skin, 'lance');
    const all = shape.attributes.position;
    for (let i = 0; i < all.count; i++) if (spot.fromBufferAttribute(all, i).lengthSq() > this.tip.lengthSq()) this.tip.copy(spot);
    for (let i = 0; i < all.count; i++) if (spot.fromBufferAttribute(all, i).dot(this.tip) < this.butt.dot(this.tip)) this.butt.copy(spot);
    this.paint = heated(base);
    this.hot = heated(base);
    this.hot.heat.heat.value = 1;
    this.lance = new THREE.Mesh(shape, this.paint.paint);
    this.lance.castShadow = this.lance.receiveShadow = true;
    this.lance.raycast = () => {};
    this.lance.frustumCulled = false;
    this.lance.userData.own = true; // the viewer gives everything else new paint
    this.aura = this.blaze();
    this.lance.add(this.aura);
    this.bone.parent!.add(this.lance);
    this.flesh = hallowed(base);
    this.crown = sunburst(skin);
    body.getObjectByName('head')!.add(this.crown.root);
    this.pool = poolOfLight();
    body.add(this.motes.mesh, this.feathers.mesh, this.pool);
    this.move(0, false, false);
  }

  /** A soft shape around the whole lance. */
  private blaze() {
    const long = this.tip.distanceTo(this.butt);
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8).scale(0.085, long * 0.56, 0.085), shine(0xff6200, 0.4, false));
    m.position.lerpVectors(this.tip, this.butt, 0.5);
    m.quaternion.setFromUnitVectors(UP, spot.copy(this.tip).normalize());
    m.raycast = () => {};
    m.userData.own = true;
    return m;
  }

  /** How far above their usual place they fly, in the model's own size. */
  get lift() { return Math.max(0, this.hips.position.y - this.stands - 0.3); }

  cast(slot: string) { this.spell = slot; this.since = 0; }

  calm() { this.spell = null; }

  /** Call each frame after the moves. */
  move(dt: number, moving: boolean, down: boolean) {
    this.since += dt;
    this.fallen = down ? this.fallen + dt : 0;
    const [q, e] = [this.spell === 'q' && !down, this.spell === 'e' && !down];
    this.phase += (dt * Math.PI * 2) / (moving ? QUICK : SLOW);
    const swoops = e && this.since < 1.25;
    // Out of the swoop the slow beat goes on from the middle, on its way back.
    if (swoops) this.phase = 0;
    const next = down ? (GRACES.parting ? OPEN : this.fallen < 0.25 ? FOLDED : SPREAD) : swoops ? along(SWOOP, this.since) : beat(this.phase, moving ? 1.1 : 1);
    const k = dt ? 1 - Math.exp(-dt * (swoops ? 40 : down ? 9 : 12)) : 1;
    this.pose = this.pose.map((v, i) => lerp(v, next[i], k)) as Pose;
    for (const { bone, part, side, rest, world } of this.joints) {
      turned.setFromAxisAngle(FORWARD, this.pose[part] * RAD * side);
      turned.premultiply(swept.setFromAxisAngle(UP, this.pose[3 + part] * RAD * side));
      bone.quaternion.copy(rest).multiply(back.copy(world).invert()).multiply(turned).multiply(world);
    }

    // The bone still moves the lance about, but what is seen of it is a piece of its own.
    this.lance.position.copy(this.bone.position);
    this.lance.quaternion.copy(this.bone.quaternion);
    this.bone.scale.setScalar(0.001);
    if (down) this.drop(smoothstep(this.fallen, 0.2, 0.75));
    const t = this.since;
    this.lance.visible = !q || t < LEAVES || t > COMES;
    const warm = !q ? 0 : t < LEAVES ? smoothstep(t, 0.04, 0.3) : 1 - smoothstep(t, OUT, OUT + 0.7);
    this.paint.heat.heat.value = warm;
    this.aura.visible = warm > 0.01;
    this.aura.material.opacity = 0.42 * warm * (0.85 + 0.15 * Math.sin(t * 40));
    const inside = q && t > LEAVES && t < SHUTS;
    // The whole model may be drawn at any size, so everything about the motes is measured in this.
    const unit = this.body.getWorldScale(size).x;
    this.body.localToWorld(middle.copy(SWIRL));
    this.paint.heat.cut.value = inside ? middle.y : 1e6;
    this.paint.heat.melt.value = 0.45 * unit;
    if (inside) this.aura.visible = false; // it would show through the swirl
    this.shed(dt, t, unit, q, warm, down);
    this.shine(dt, t, unit, moving, down);
    this.motes.move(dt);
    this.feathers.move(dt);
  }

  /** Everything about her that gives light. */
  private shine(dt: number, t: number, unit: number, moving: boolean, down: boolean) {
    // The studio gives everyone plain paint now and then.
    if (this.skin.material === this.base) this.skin.material = this.flesh.paint;
    const ease = (from: number, to: number, speed: number) => (dt ? lerp(from, to, 1 - Math.exp(-dt * speed)) : to);
    const spell = down ? null : this.spell;
    this.flare = ease(this.flare, spell && t < 1.3 ? 1 : 0, spell && t < 1.3 ? 9 : 3);
    this.gilded = ease(this.gilded, (spell === 'w' && t < 1.5) || (spell === 'r' && t < SHEDS) ? 1 : 0, 4);
    this.gaze = ease(this.gaze, spell === 'w' && t < 1.2 ? 1 : 0, 6);
    const { gild, eyes, dawn, gone, melt } = this.flesh.glow;
    gild.value = GRACES.wings ? this.gilded * (0.62 + 0.1 * Math.sin(t * 5)) : 0;
    eyes.value = GRACES.eyes ? 0.1 + 0.9 * this.gaze : 0;

    // The parting: she lights up, then turns to light from her feet to her halo.
    const parts = down && GRACES.parting;
    const share = parts ? smoothstep(this.fallen, 0.3, 1.2) : 0;
    this.body.getWorldPosition(middle);
    dawn.value = parts ? 0.36 * smoothstep(this.fallen, 0, 0.35) : 0;
    melt.value = 0.4 * unit;
    const front = middle.y + lerp(-0.45, 2.75, share) * unit;
    gone.value = share > 0 ? front : -1e6;
    this.skin.castShadow = this.lance.castShadow = share < 0.5;
    // The lance on the ground goes with her.
    if (parts) this.paint.heat.cut.value = this.fallen > 0.75 ? middle.y + lerp(0.6, -0.1, smoothstep(this.fallen, 0.75, 1.15)) * unit : 1e6;
    if (share > 0 && share < 1) {
      const high = (front - middle.y) / unit;
      const wide = high > 1.15 && high < 2.3 ? 1.1 : 0.26;
      for (let n = this.motes.take('parting', 340, dt); n > 0; n--) {
        at.set(middle.x + (Math.random() - 0.5) * 2 * wide * unit, front + 0.2 * unit * Math.random(), middle.z + (Math.random() - 0.5) * 0.5 * unit);
        this.motes.toss(at, spot.randomDirection().multiplyScalar(0.2 * unit).setY((0.4 + 0.7 * Math.random()) * unit), 0.35 + 0.35 * Math.random(), (0.012 + 0.02 * Math.random()) * unit, HEAVEN, 0.04 * unit);
      }
      if (high > 0.9 && high < 2.2) for (let n = this.feathers.take('parting', 75, dt); n > 0; n--) {
        at.set(middle.x + (Math.random() - 0.5) * 2.2 * unit, front + 0.1 * unit, middle.z + (Math.random() - 0.6) * 0.4 * unit);
        this.feathers.toss(at, spot.randomDirection().multiplyScalar(0.35 * unit).setY((0.1 - 0.5 * Math.random()) * unit), 0.7 + 0.35 * Math.random(), (0.1 + 0.06 * Math.random()) * unit, PLUMAGE, 0.08 * unit);
      }
    }

    // Now and then a single feather comes loose.
    if (GRACES.feathers && !down) for (let n = this.feathers.take('loose', moving ? 0.6 : 0.22, dt); n > 0; n--) {
      this.body.getObjectByName(`wing${Math.random() < 0.5 ? 'b' : 'c'}${Math.random() < 0.5 ? 'l' : 'r'}`)!.getWorldPosition(at);
      at.y -= (0.2 + 0.4 * Math.random()) * unit;
      this.feathers.toss(at, spot.set(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(0.12 * unit).setY(-0.4 * unit), 3 + Math.random(), (0.13 + 0.05 * Math.random()) * unit, PLUMAGE, 0.13 * unit);
    }

    const fades = 1 - smoothstep(share, 0.75, 1);
    this.crown.show(dt, GRACES.rays ? fades : 0, parts ? 1 : this.flare);
    this.pool.visible = GRACES.pool && fades > 0.01;
    this.pool.material.opacity = (0.72 + 0.05 * Math.sin(this.phase * 0.5) + 0.26 * Math.max(this.flare, dawn.value * 2)) * fades * (1 - 0.4 * clamp(this.lift, 0, 1));
    this.pool.scale.setScalar(1 + 0.15 * this.flare);
  }

  private shed(dt: number, t: number, unit: number, q: boolean, warm: number, down: boolean) {
    // Q: embers around the point, in the hand and in flight.
    if (this.thrown && !this.thrown.parent) this.thrown = null;
    const ember = (from: THREE.Object3D, much: number) => {
      for (let n = this.motes.take('embers', much, dt); n > 0; n--) {
        from.localToWorld(at.copy(this.tip).multiplyScalar(0.66 + 0.36 * Math.random()));
        this.motes.toss(at.addScaledVector(spot.randomDirection(), 0.07 * unit), spot.randomDirection().multiplyScalar(0.28 * unit).setY((0.15 + 0.35 * Math.random()) * unit), 0.35 + 0.35 * Math.random(), (0.011 + 0.017 * Math.random()) * unit, EMBERS);
      }
    };
    if (this.thrown) ember(this.thrown, 330);
    else if (q && this.lance.visible && warm > 0.05) { this.lance.updateWorldMatrix(true, false); ember(this.lance, 190 * warm); }

    // The swirl: motes stream in from all around, faster and faster, to where the new lance forms.
    if (q && t > OPENS && t < SHUTS) for (let n = this.motes.take('swirl', 330, dt); n > 0; n--) {
      // Three arms that turn, so it reads as a swirl.
      const [a, out] = [(Math.floor(Math.random() * 3) / 3) * Math.PI * 2 + t * 6 + 0.5 * Math.random(), 0.38 + 0.2 * Math.random()];
      this.motes.spin({ x: middle.x, y: middle.y, z: middle.z, angle: a, out: out * unit, high: (Math.random() - 0.4) * 0.6 * unit }, 0.3 + 0.25 * Math.random(), (0.01 + 0.017 * Math.random()) * unit, HEAVEN);
    }
    if (q && t > SHUTS && t - dt <= SHUTS) for (let n = 0; n < 26; n++) {
      spot.randomDirection().multiplyScalar(0.7 * unit);
      this.motes.toss(at.copy(middle), spot.setY(spot.y * 0.4 + 0.1 * unit), 0.5 + 0.4 * Math.random(), (0.01 + 0.015 * Math.random()) * unit, HEAVEN);
    }

    // R: motes drift down out of the feathers for as long as the blessing lasts.
    if (this.spell === 'r' && !down && t < SHEDS) for (let n = this.motes.take('wings', 150 * (1 - smoothstep(t, SHEDS - 0.8, SHEDS)), dt); n > 0; n--) {
      const s = Math.random() < 0.5 ? 'l' : 'r';
      const [a, b] = Math.random() < 0.4 ? ['winga', 'wingb'] : ['wingb', 'wingc'];
      this.body.getObjectByName(a + s)!.getWorldPosition(at);
      this.body.getObjectByName(b + s)!.getWorldPosition(spot);
      // Past the wrist too, out to the tip of the wing.
      at.lerp(spot, Math.random() * (b === 'wingc' ? 1.9 : 1));
      at.y -= Math.random() * 0.45 * unit;
      this.motes.toss(at.addScaledVector(spot.randomDirection(), 0.05 * unit), spot.randomDirection().multiplyScalar(0.1 * unit).setY(-(0.3 + 0.3 * Math.random()) * unit), 1.3 + 0.9 * Math.random(), (0.011 + 0.016 * Math.random()) * unit, GOLDEN, 0.1 * unit);
    }
  }

  /** The lance slips out of the hand and comes to lie beside them. */
  private drop(share: number) {
    const hand = this.bone.parent!;
    this.body.updateMatrixWorld(true);
    // Everything here is in the model's own space, where the ground is at 0.
    pose.copy(this.body.matrixWorld).invert().multiply(hand.matrixWorld).multiply(place.compose(this.lance.position, this.lance.quaternion, spot.setScalar(1)));
    pose.decompose(at, turned, spot);
    const way = this.tip.clone().normalize().applyQuaternion(turned);
    const flat = way.clone().setY(0);
    if (flat.lengthSq() < 0.01) flat.set(0.5, 0, 1);
    turned.premultiply(swept.identity().slerp(back.setFromUnitVectors(way, flat.normalize()), share));
    at.y = lerp(at.y, 0.05, share);
    pose.compose(at, turned, spot).premultiply(place.copy(hand.matrixWorld).invert().multiply(this.body.matrixWorld));
    pose.decompose(this.lance.position, this.lance.quaternion, spot);
  }

  /** The glowing lance itself, to be thrown, with its point along +z. Its shape and paint belong to them, so don't dispose of them. */
  loose(): THREE.Object3D {
    const m = new THREE.Mesh(this.lance.geometry, this.hot.paint);
    m.quaternion.setFromUnitVectors(spot.copy(this.tip).normalize(), FORWARD);
    const aura = this.blaze();
    aura.material.opacity = 0.4;
    m.add(aura);
    m.scale.copy(this.bone.parent!.getWorldScale(spot));
    m.castShadow = true;
    m.userData.kept = true;
    this.thrown = m;
    return m;
  }

  dispose() {
    this.paint.paint.dispose();
    this.hot.paint.dispose();
    this.aura.geometry.dispose();
    this.aura.material.dispose();
    this.motes.dispose();
    this.feathers.dispose();
    this.flesh.paint.dispose();
    this.crown.dispose();
    this.pool.geometry.dispose();
    this.pool.material.dispose();
  }
}

// ---------------------------------------------------------------- light

/** Feathers are white, some with a breath of gold. */
const PLUMAGE = [0xffffff, 0xf6f3ea, 0xfff0cc].map((c) => new THREE.Color(c));
/** A feather one unit long, bent like a boat, with a gap in the vane. */
export function PLUME(): THREE.BufferGeometry {
  const rows = [[-0.62, 0.012], [-0.4, 0.03], [-0.3, 0.13], [0, 0.18], [0.25, 0.14], [0.38, 0.01]];
  const spots: number[] = [];
  const bend = (y: number) => 0.35 * y * y;
  rows.slice(1).forEach(([y1, w1], i) => {
    const [y0, w0] = rows[i];
    for (const side of [-1, 1]) {
      const [a, b, c, d] = [[0, y0, bend(y0)], [side * w0, y0, bend(y0) + w0 * 0.3], [side * w1, y1, bend(y1) + w1 * 0.3], [0, y1, bend(y1)]];
      spots.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
  });
  const shape = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
  shape.computeVertexNormals();
  return shape;
}

/** Fine rays around the halo, and a soft ring that shows when they flare up. The halo itself is part of the model, so this looks up where it is. */
function sunburst(skin: THREE.SkinnedMesh) {
  const { position, uv, skinIndex } = skin.geometry.attributes;
  const head = skin.skeleton.bones.findIndex((b) => b.name === 'head');
  const toHead = skin.skeleton.boneInverses[head].clone().multiply(skin.bindMatrix);
  const ring: THREE.Vector3[] = [];
  for (let i = 0; i < position.count; i++) if (skinIndex.getX(i) === head && Math.floor(uv.getX(i) * 32) === 30 && Math.floor(uv.getY(i) * 4) === 2) ring.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(toHead));
  const center = ring.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(Math.max(1, ring.length));
  const arm = (p: THREE.Vector3) => p.clone().sub(center);
  const radius = Math.max(...ring.map((p) => arm(p).length()));
  // Two arms at about a right angle give the plane of the ring.
  const one = arm(ring[0]);
  const two = arm(ring.reduce((best, p) => (Math.abs(arm(p).normalize().dot(one)) < Math.abs(arm(best).normalize().dot(one)) ? p : best)));
  const axis = one.clone().cross(two).normalize();

  const spots: number[] = [];
  const COUNT = 36;
  for (let i = 0; i < COUNT; i++) {
    const a = (i / COUNT) * Math.PI * 2;
    const long = radius * (i % 6 === 0 ? 0.95 : i % 2 === 0 ? 0.55 : 0.3);
    const [from, wide] = [radius * 1.12, radius * (i % 6 === 0 ? 0.075 : 0.05)];
    const to = (r: number, side: number) => [Math.cos(a) * r - Math.sin(a) * side, 0, Math.sin(a) * r + Math.cos(a) * side];
    const [p, l, r, q] = [to(from, 0), to(from + long * 0.2, -wide), to(from + long * 0.2, wide), to(from + long, 0)];
    spots.push(...p, ...l, ...r, ...l, ...q, ...r);
  }
  const [gold, soft] = [shine(0xffdf86, 0.8), shine(0xffe08a, 0)];
  const rays = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(spots, 3)), gold);
  const glow = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.95, radius * 0.17, 8, 36).rotateX(Math.PI / 2), soft);
  const root = new THREE.Group();
  root.position.copy(center);
  root.quaternion.setFromUnitVectors(UP, axis);
  root.add(rays, glow);
  root.traverse((o) => { o.raycast = () => {}; o.userData.own = true; });
  return {
    root,
    show(dt: number, share: number, flare: number) {
      root.visible = share > 0.01;
      rays.rotation.y += dt * (0.35 + 1.1 * flare);
      rays.scale.setScalar(1 + 0.22 * flare);
      gold.opacity = share * (0.8 + 0.2 * flare);
      soft.opacity = share * 0.45 * flare;
    },
    dispose() { for (const m of [rays, glow]) { m.geometry.dispose(); m.material.dispose(); } },
  };
}

/** Light on the ground that fades out towards its edge. */
function poolOfLight() {
  // Rings of points, each with its own share of the light.
  const [spots, tints, faces]: number[][] = [[], [], []];
  const [RINGS, ROUND] = [6, 40];
  for (let j = 0; j <= RINGS; j++) for (let i = 0; i < ROUND; i++) {
    const [a, r] = [(i / ROUND) * Math.PI * 2, (j / RINGS) * 0.95];
    spots.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    tints.push(1, lerp(0.95, 0.82, j / RINGS), lerp(0.72, 0.38, j / RINGS), 1 - smoothstep(j / RINGS, 0, 1));
    if (j < RINGS) { const [p, q] = [j * ROUND + i, j * ROUND + ((i + 1) % ROUND)]; faces.push(p, q, p + ROUND, q, q + ROUND, p + ROUND); }
  }
  const light = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(spots, 3)).setAttribute('color', new THREE.Float32BufferAttribute(tints, 4)).setIndex(faces);
  const paint = shine(0xffffff, 0.6);
  paint.vertexColors = true;
  const pool = new THREE.Mesh(light, paint);
  pool.position.y = 0.02;
  pool.raycast = () => {};
  pool.userData.own = true;
  return pool;
}

const EMBERS = [0xffb347, 0xff7a1a, 0xff5a00, 0xffd27a].map((c) => new THREE.Color(c));
/** Deeper gold, to stand out against the white feathers. */
const GOLDEN = [0xfff3c4, 0xffd45a, 0xffc23a, 0xffe08a].map((c) => new THREE.Color(c));
export const HEAVEN = [0xffffff, 0xfff3c4, 0xffdf7e, 0xffd45a].map((c) => new THREE.Color(c));
interface Mote {
  /** Where it is on the board, and how fast it goes. */
  at: THREE.Vector3; way: THREE.Vector3; age: number; life: number; size: number; color: THREE.Color;
  /** How far it sways from side to side as it falls. */
  sways: number; phase: number;
  /** For those that circle in to a middle instead. */
  round: { x: number; y: number; z: number; angle: number; out: number; high: number } | null;
}
/** Specks of light. They stay where they are on the board when the angel moves on. */
export class Motes {
  readonly mesh: THREE.InstancedMesh;
  private all: Mote[] = [];
  private owed: Record<string, number> = {};

  /** `rocks` is for things that swing to and fro as they fall, like feathers. */
  constructor(shape: THREE.BufferGeometry = new THREE.OctahedronGeometry(1, 0).scale(1, 1.5, 1), paint: THREE.Material = shine(0xffffff, 1, false), private most = 420, private rocks = false, /** How far those lean over, and how far they swing. */ private leans: [number, number] = [1.2, 0.75]) {
    this.mesh = new THREE.InstancedMesh(shape, paint, most);
    this.mesh.count = 0;
    this.mesh.setColorAt(0, HEAVEN[0]);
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

  toss(from: THREE.Vector3, way: THREE.Vector3, life: number, size: number, hues: THREE.Color[], sways = 0) {
    if (this.all.length < this.most) this.all.push({ at: from.clone(), way: way.clone(), age: 0, life, size, color: hues[Math.floor(Math.random() * hues.length)], sways, phase: Math.random() * 6.3, round: null });
  }

  spin(round: NonNullable<Mote['round']>, life: number, size: number, hues: THREE.Color[]) {
    if (this.all.length < this.most) this.all.push({ at: new THREE.Vector3(), way: new THREE.Vector3(), age: 0, life, size, color: hues[Math.floor(Math.random() * hues.length)], sways: 0, phase: 0, round });
  }

  /** What happens where one of them touches the ground, if anything. The ground is as high as whoever carries the mesh. */
  lands: ((at: THREE.Vector3) => void) | null = null;

  move(dt: number) {
    grow(this.all, dt, lifeOf);
    if (this.lands && this.all.length) {
      const floor = this.mesh.getWorldPosition(spot).y + 0.05;
      const down = this.all.filter((m) => m.at.y <= floor);
      if (down.length) { this.all = this.all.filter((m) => m.at.y > floor); for (const m of down) this.lands(m.at); }
    }
    this.mesh.count = this.all.length;
    this.mesh.visible = this.all.length > 0;
    if (!this.all.length) return;
    this.mesh.updateWorldMatrix(true, false);
    place.copy(this.mesh.matrixWorld).invert();
    this.all.forEach((m, i) => {
      const k = m.age / m.life;
      if (m.round) {
        const { x, y, z, angle, out, high } = m.round;
        const [a, r] = [angle + 7 * k * (0.6 + k), out * (1 - k * k) + 0.02 * out];
        m.at.set(x + Math.cos(a) * r, y + high * (1 - k), z + Math.sin(a) * r);
      } else m.at.addScaledVector(m.way, dt);
      spot.copy(m.at);
      if (m.sways) { spot.x += Math.sin(m.phase + m.age * 3) * m.sways; spot.z += Math.cos(m.phase * 2 + m.age * 2.4) * m.sways; }
      // Each one swells up, twinkles and shrinks away.
      const s = m.size * Math.min(1, k * 6) * Math.min(1, (1 - k) * (this.rocks ? 6 : 2.5)) * (this.rocks ? 1 : 0.85 + 0.15 * Math.sin(m.phase + m.age * 22));
      turned.setFromAxisAngle(UP, m.phase + m.age * (this.rocks ? 0.9 : 4));
      if (this.rocks) turned.multiply(swept.setFromAxisAngle(FORWARD, this.leans[0] + this.leans[1] * Math.sin(m.phase + m.age * 3)));
      pose.compose(spot, turned, size.setScalar(s)).premultiply(place);
      this.mesh.setMatrixAt(i, pose);
      this.mesh.setColorAt(i, m.color);
    });
    sendFirst(this.mesh.instanceMatrix, this.all.length * 16);
    sendFirst(this.mesh.instanceColor!, this.all.length * 3);
  }

  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); }
}

/** Seconds it takes a halo to rise and to fade. */
const [RISES, FADES] = [0.65, 0.6];
/** A halo that rises from someone's feet and stays above their head for `seconds`, then fades away. `unit` is the size of things: 1 in the game. */
const DULL = new THREE.Color(0x6e675a);
export function blessing(seconds: number, high: number, unit = 1) {
  const root = new THREE.Group();
  const [ring, soft] = [shine(0xffe27a, 1), shine(0xfff4c8, 0.35)];
  const halo = new THREE.Group();
  halo.add(new THREE.Mesh(new THREE.TorusGeometry(1.35 * unit, 0.13 * unit, 8, 36).rotateX(Math.PI / 2), ring), new THREE.Mesh(new THREE.TorusGeometry(1.35 * unit, 0.32 * unit, 8, 36).rotateX(Math.PI / 2), soft));
  root.add(halo);
  return {
    root, life: seconds + FADES,
    show(age: number) {
      const up = smoothstep(age, 0, RISES);
      const gone = clamp((age - seconds) / FADES, 0, 1);
      halo.position.y = lerp(0.3 * unit, high, up) + (0.12 * Math.sin(age * 2.4) * up + 0.9 * gone) * unit;
      // Wide while it passes the body, and small above the head.
      const wide = lerp(1.8, 1, smoothstep(age, RISES * 0.55, RISES * 1.1));
      halo.scale.set(wide, 1, wide);
      // It loses its shine little by little, until only a dull ring is left to fade.
      const dull = smoothstep(age, RISES * 0.6, seconds);
      ring.color.setHex(0xffe27a).lerp(DULL, dull);
      ring.opacity = (1 - 0.45 * dull) * (1 - gone);
      soft.opacity = (0.3 + 0.12 * Math.sin(age * 5)) * (1 - dull) ** 1.5 * (1 - gone);
    },
  };
}

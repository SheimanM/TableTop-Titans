// Morwen: eyes that light up with her orb, a gown that ends in dark smoke, and an orb that swallows her when she falls.
import * as THREE from 'three';
import { light } from './orb';
import { Motes } from './seraph';
import { grow, lifeOf, sendFirst } from './swarm';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
/** Each of these can go on its own. */
export const SHADES = {
  /** Her eyes glow during a spell. */ eyes: true,
  /** The end of her gown turns to smoke. Taken out for now. */ hem: false,
  /** Her orb pulls her in and collapses. The move for it is `falls` in LOOKS. */ swallowed: true,
};
/** Seconds into the fall: when the orb begins to pull, when all of her is inside, and when it bursts. */
const [PULLS, INSIDE, BURSTS] = [0.1, 0.55, 0.66];
/** Seconds that her eyes stay lit, for each spell. */
const LIT: Record<string, number> = { q: 0.6, w: 0.7, e: 1.1, r: 2.1 };
/** How high the smoke climbs up the gown, in the model's own size. */
const HEM = 0.46;

const VIOLET = [0xffffff, 0xe2c4ff, 0xb06cff, 0x7a35d8].map((c) => new THREE.Color(c));
const spot = new THREE.Vector3();
const at = new THREE.Vector3();
const pose = new THREE.Matrix4();
const still = new THREE.Quaternion();
const size = new THREE.Vector3();
const hue = new THREE.Color();
const away = new THREE.Matrix4();

// ---------------------------------------------------------------- smoke

interface Puff { at: THREE.Vector3; go: THREE.Vector3; age: number; life: number; size: number }
const PUFFS = 110;
/** Soft puffs, dark unless `color` says otherwise, thickest in their middle, that swell and thin out. */
export class Smoke {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private all: Puff[] = [];
  private owed = 0;

  constructor(color = new THREE.Color(0.05, 0.02, 0.09), private thick = 0.95) {
    const paint = new THREE.ShaderMaterial({
      uniforms: { color: { value: color } },
      vertexShader: 'varying vec3 n; varying vec3 v; varying float thick; void main() { vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.0); n = normalMatrix * mat3(instanceMatrix) * normal; v = -p.xyz; thick = instanceColor.r; gl_Position = projectionMatrix * p; }',
      fragmentShader: `uniform vec3 color; varying vec3 n; varying vec3 v; varying float thick;
        void main() {
          float facing = clamp(dot(normalize(n), normalize(v)), 0.0, 1.0);
          gl_FragColor = vec4(color, facing * facing * facing * thick);
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, toneMapped: false,
    });
    this.mesh = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>(new THREE.IcosahedronGeometry(1, 2), paint, PUFFS);
    this.mesh.setColorAt(0, hue);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => {};
    this.mesh.userData.own = true;
  }

  take(rate: number, dt: number) { this.owed += rate * dt; const n = Math.floor(this.owed); this.owed -= n; return n; }

  toss(from: THREE.Vector3, go: THREE.Vector3, life: number, wide: number) {
    if (this.all.length < PUFFS) this.all.push({ at: from.clone(), go: go.clone(), age: 0, life, size: wide });
  }

  /** Drawn away to a place, the faster the higher `share`. */
  draw(to: THREE.Vector3, share: number, dt: number) {
    for (const p of this.all) { p.at.lerp(to, 1 - Math.exp(-dt * 16 * share)); p.age += dt * 2 * share; }
  }

  move(dt: number) {
    grow(this.all, dt, lifeOf);
    this.mesh.count = this.all.length;
    this.mesh.visible = this.all.length > 0;
    if (!this.all.length) return;
    this.mesh.updateWorldMatrix(true, false);
    const home = away.copy(this.mesh.matrixWorld).invert();
    this.all.forEach((p, i) => {
      const k = p.age / p.life;
      p.at.addScaledVector(p.go, dt);
      this.mesh.setMatrixAt(i, pose.compose(p.at, still, size.setScalar(p.size * (0.5 + 0.7 * k))).premultiply(home));
      this.mesh.setColorAt(i, hue.setScalar(this.thick * Math.min(1, k * 5) * (1 - k)));
    });
    sendFirst(this.mesh.instanceMatrix, this.all.length * 16);
    sendFirst(this.mesh.instanceColor!, this.all.length * 3);
  }

  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); }
}

// ---------------------------------------------------------------- her

/** Marks her eyes, how high each spot of the gown is above its lowest tip, and what belongs to the orb. Returns the middle of each eye as the head bone sees it. */
const known = new WeakMap<THREE.BufferGeometry, THREE.Vector3[]>();
function study(skin: THREE.SkinnedMesh): THREE.Vector3[] {
  const geo = skin.geometry;
  const old = known.get(geo);
  if (old) return old;
  const { position, uv, skinIndex, skinWeight } = geo.attributes;
  const bones = skin.skeleton.bones;
  const head = bones.findIndex((b) => b.name === 'head');
  const toHead = skin.skeleton.boneInverses[head].clone().multiply(skin.bindMatrix);
  const column = (i: number) => Math.floor(uv.getX(i) * 32) + 32 * Math.floor(uv.getY(i) * 4);
  const [VOID, CLOTH, CLOTH_DARK] = [50, 48, 49]; // void, purple and purpleD in the color chart
  const strongest = (i: number) => {
    let best = 0;
    for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
    return skinIndex.getComponent(i, best);
  };
  const marks = new Float32Array(position.count * 3);
  const places = Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(toHead));
  const cloth = (i: number) => [CLOTH, CLOTH_DARK].includes(column(i));
  const lowest = Math.min(...places.filter((_, i) => cloth(i)).map((p) => p.y));
  const eyes: THREE.Vector3[][] = [[], []];
  places.forEach((p, i) => {
    const bone = strongest(i);
    // The buckle of the hat has the color of the eyes, but sits higher.
    const eye = bone === head && column(i) === VOID && p.y < 0.17;
    if (eye) eyes[p.x > 0 ? 0 : 1].push(p);
    marks[i * 3] = eye ? 1 : 0;
    marks[i * 3 + 1] = cloth(i) ? p.y - lowest : 9;
    marks[i * 3 + 2] = /^(orb|ring)/.test(bones[bone].name) ? 0 : 1;
  });
  geo.setAttribute('marks', new THREE.BufferAttribute(marks, 3));
  const middles = eyes.map((list) => list.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(Math.max(1, list.length)));
  known.set(geo, middles);
  return middles;
}

/** Her paint. `pull` is how far the orb has drawn her in, from 0 to 1, and `hub` where it is. */
function shaded(base: THREE.Material) {
  const paint = base.clone();
  paint.side = THREE.DoubleSide; // one can look into the gown where it has turned to smoke
  paint.shadowSide = THREE.BackSide; // as it was with one side, or she would cast specks on herself
  const glow = { beat: { value: 0 }, gaze: { value: 0 }, hem: { value: 0 }, pull: { value: 0 }, hub: { value: new THREE.Vector3() } };
  paint.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    Object.assign(shader.uniforms, glow);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 marks;\nuniform float pull;\nuniform vec3 hub;\nvarying vec3 vMarks;\nvarying vec3 vRest;\nvarying float vPull;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMarks = marks;')
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        vRest = transformed;
        // What is nearest goes first, and all of it turns on its way in, like water down a drain.
        vec3 arm = transformed - hub;
        vPull = marks.z * clamp(pull * 2.1 - length(arm) * 0.65, 0.0, 1.0);
        vPull *= vPull;
        float angle = vPull * 4.5;
        arm.xy = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * arm.xy;
        transformed = hub + arm * (1.0 - vPull);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float beat;\nuniform float gaze;\nuniform float hem;\nuniform float pull;\nvarying vec3 vMarks;\nvarying vec3 vRest;\nvarying float vPull;
        float hashH(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float noiseH(vec3 x) {
          vec3 i = floor(x), f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hashH(i), hashH(i + vec3(1, 0, 0)), f.x), mix(hashH(i + vec3(0, 1, 0)), hashH(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(hashH(i + vec3(0, 0, 1)), hashH(i + vec3(1, 0, 1)), f.x), mix(hashH(i + vec3(0, 1, 1)), hashH(i + vec3(1, 1, 1)), f.x), f.y), f.z);
        }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        // The lower the darker, and in the end only drifting shreds of it are left.
        float low = hem * (1.0 - smoothstep(0.0, ${HEM}, vMarks.y));
        if (!gl_FrontFacing && low < 0.02) discard;
        vec3 drift = vRest * vec3(17.0, 4.0, 17.0) + vec3(0.0, beat * 1.3, 0.0);
        if (low * 1.06 > 0.5 + 0.75 * (0.65 * noiseH(drift) + 0.35 * noiseH(drift * 2.3))) discard;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.005, 0.022), smoothstep(0.0, 0.62, low) * 0.94);
        if (!gl_FrontFacing) diffuseColor.rgb *= 0.25;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.01, 0.12), vPull);`)
      .replace('#include <lights_physical_fragment>', `
        totalEmissiveRadiance += vec3(1.0, 0.8, 1.0) * vMarks.x * gaze * 2.6 + vec3(0.45, 0.14, 1.0) * vPull * 0.9;
        #include <lights_physical_fragment>`)
      // With nobody of her side left to see it, the place goes gray. The orb still shows.
      .replace('texture2D(seenMap, vBoard).r', 'max(texture2D(seenMap, vBoard).r, min(1.0, pull * 6.0))');
  };
  paint.customProgramCacheKey = () => `${base.customProgramCacheKey()} shaded`;
  return { paint, glow };
}

export class Hollow {
  private flesh: ReturnType<typeof shaded>;
  private smoke = new Smoke();
  private sparks = new Motes();
  private eyes: Array<THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>;
  private flash = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), light(0xc690ff, 0.35, 1));
  private orb: THREE.Object3D;
  private feet: THREE.Object3D[];
  private left = 0;
  private gaze = 0;
  private beat = Math.random() * 10;
  private fallen = 0;
  private last = new THREE.Vector3();
  private speed = new THREE.Vector3();

  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh, private base: THREE.Material) {
    const middles = study(skin);
    this.flesh = shaded(base);
    this.orb = body.getObjectByName('orb')!;
    this.feet = ['footl', 'footr'].map((n) => body.getObjectByName(n)!);
    const head = body.getObjectByName('head')!;
    this.eyes = middles.map((p) => {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), light(0xc27cff, 0, 1));
      m.position.copy(p).add(spot.set(0, 0, 0.012));
      m.scale.set(0.04, 0.024, 0.02);
      head.add(m);
      return m;
    });
    body.add(this.flash, this.smoke.mesh, this.sparks.mesh);
    for (const m of [...this.eyes, this.flash]) { m.userData.own = true; m.raycast = () => {}; m.visible = false; }
    this.move(0, false);
  }

  cast(slot: string) { this.left = LIT[slot] ?? 0; }

  /** Whole again, and no spell under way. */
  calm() {
    this.left = 0;
    this.orb.scale.setScalar(1);
    this.skin.visible = this.skin.castShadow = true;
    this.flash.visible = false;
  }

  /** Call each frame after the moves. `moving` draws the smoke out behind her. */
  move(dt: number, down: boolean, moving = false) {
    // The studio gives everyone plain paint now and then.
    if (this.skin.material === this.base) this.skin.material = this.flesh.paint;
    this.beat += dt;
    this.left -= dt;
    this.fallen = down ? this.fallen + dt : 0;
    const g = this.flesh.glow;
    g.beat.value = this.beat;
    g.hem.value = SHADES.hem ? 1 : 0;
    // As quick to light up as the orb, and slower to go dark.
    const lit = this.left > 0 && !down && SHADES.eyes;
    this.gaze = clamp(this.gaze + (lit ? dt / 0.2 : -dt / 0.5), 0, 1);
    g.gaze.value = this.gaze;
    for (const m of this.eyes) {
      m.visible = this.gaze > 0;
      m.material.uniforms.shown.value = this.gaze * (0.8 + 0.1 * Math.sin(this.beat * 13));
    }
    const unit = this.body.getWorldScale(size).x;
    // How fast she goes, so that the smoke is carried along and doesn't lie behind her in dots.
    this.body.getWorldPosition(spot);
    if (dt > 0) this.speed.copy(spot).sub(this.last).divideScalar(dt);
    if (this.speed.length() > 12 * unit) this.speed.set(0, 0, 0);
    this.last.copy(spot);
    if (down && SHADES.swallowed) this.swallow(dt, unit);
    else {
      g.pull.value = 0;
      if (SHADES.hem && !down) for (let n = this.smoke.take(moving ? 90 : 44, dt); n > 0; n--) {
        this.feet[n % 2].getWorldPosition(at);
        const a = Math.random() * Math.PI * 2;
        at.x += Math.cos(a) * 0.13 * unit;
        at.z += Math.sin(a) * 0.13 * unit;
        at.y += (-0.06 + 0.2 * Math.random()) * unit;
        this.smoke.toss(at, spot.set(Math.cos(a) * 0.12 * unit, (0.02 + 0.08 * Math.random()) * unit, Math.sin(a) * 0.12 * unit).addScaledVector(this.speed, 0.45 + 0.4 * Math.random()),
          moving ? 0.45 + 0.45 * Math.random() : 0.8 + 0.5 * Math.random(), (0.12 + (moving ? 0.13 : 0.09) * Math.random()) * unit);
      }
    }
    this.smoke.move(dt);
    this.sparks.move(dt);
  }

  private swallow(dt: number, unit: number) {
    const t = this.fallen;
    const share = clamp((t - PULLS) / (INSIDE - PULLS), 0, 1);
    this.body.updateMatrixWorld(true);
    this.orb.getWorldPosition(at);
    const g = this.flesh.glow;
    g.pull.value = share ** 1.5;
    g.hub.value.copy(at).applyMatrix4(pose.copy(this.skin.matrixWorld).invert());
    this.skin.castShadow = share < 0.35;
    this.skin.visible = t < BURSTS;
    this.smoke.draw(at, share, dt);
    // It takes a gulp, then falls in on itself.
    const shut = smoothstep(t, INSIDE, BURSTS);
    this.orb.scale.setScalar(Math.max(0.001, (1 + 0.45 * share) * (1 - shut)));
    if (share > 0 && share < 1) for (let n = this.sparks.take('in', 150, dt); n > 0; n--) {
      const a = Math.random() * Math.PI * 2;
      this.sparks.spin({ x: at.x, y: at.y, z: at.z, angle: a, out: (0.45 + 0.35 * Math.random()) * unit, high: (Math.random() - 0.5) * 1.2 * unit }, 0.2 + 0.15 * Math.random(), (0.012 + 0.016 * Math.random()) * unit, VIOLET.slice(1));
    }
    const burst = t - BURSTS;
    if (burst >= 0 && burst - dt < 0) for (let n = 0; n < 46; n++) {
      spot.randomDirection().multiplyScalar((0.7 + 1.1 * Math.random()) * unit);
      this.sparks.toss(at, spot, 0.25 + 0.4 * Math.random(), (0.012 + 0.02 * Math.random()) * unit, VIOLET);
    }
    const k = clamp(burst / 0.28, 0, 1);
    this.flash.visible = burst >= 0 && k < 1;
    this.flash.position.copy(this.body.worldToLocal(at));
    this.flash.scale.setScalar(lerp(0.14, 0.46, 1 - (1 - k) ** 3));
    this.flash.material.uniforms.shown.value = (1 - k) ** 1.3;
  }

  dispose() {
    for (const m of [...this.eyes, this.flash]) { m.geometry.dispose(); m.material.dispose(); }
    this.flesh.paint.dispose();
    this.smoke.dispose();
    this.sparks.dispose();
  }
}

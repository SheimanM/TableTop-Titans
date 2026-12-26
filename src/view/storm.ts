// Zephon: lightning that never holds still, the bolt he pulls out of his own chest, the ball he turns into, forks that leap from his fingertips, a ring that closes round someone, and clouds that rain until they strike.
import * as THREE from 'three';
import type { Act } from './captain';
import { glaze, type Glaze } from './glaze';
import { hues, pick, sendFirst, Swarm } from './swarm';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const SPARKS = hues(0xffffff, 0xe4f6ff, 0xb4e4ff, 0x74c8ff, 0x4aa6ff);
/** Places in the color chart that are lightning rather than steel. */
const GLOWS = [73, 78];
/** Seconds of play into the throw at which the hand is in the chest, the bolt is all out, and it leaves. See MEETS in troops.ts. */
const [REACHES, DRAWN, LEAVES] = [0.17, 0.32, 0.5];
/** Seconds into Q at which the lightning leaves the fingertips, and into E at which nothing but the ball is left. They fit the moves in zephon.py. */
export const [FORKS, BALLS] = [0.12, 0.2];
/** How often lightning takes a new path. */
const BEAT = 1 / 18;

const spot = new THREE.Vector3();
const scale = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const near = (n: number) => (Math.random() - 0.5) * 2 * n;
const round = () => Math.random() * Math.PI * 2;
const sparks = (most: number, carried = true) => { const s = new Swarm(most, true, new THREE.OctahedronGeometry(1, 0).scale(0.55, 2.4, 0.55)); s.carried = carried; return s; };

// ---------------------------------------------------------------- lightning

const [CORE, GLOW] = [new THREE.Color(0xf6fcff), new THREE.Color(0x3fa2ff)];
/** How a bolt is three-sided. */
const [CORNERS, RISES] = [[0, 1, 2].map((k) => Math.cos(k * 2.0944)), [0, 1, 2].map((k) => Math.sin(k * 2.0944))];
/** The corners round the last place and the one before it: three close by, then three further out. */
let [here, last] = [new Float64Array(18), new Float64Array(18)];
/** Places along bolts, used over and over. A bolt takes some while it is being made, and its branches the ones after that. */
const spare: THREE.Vector3[] = [];
let taken = 0;
/** Many bolts in one drawing: white inside, blue around it. All of it changes 18 times a second, so it goes straight into the numbers for the card. */
class Arcs {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** The blue goes in from the front. The white has to come after all of it, so it waits here until the end. */
  private spots: Float32Array;
  private tints: Float32Array;
  private white = { spots: new Float32Array(900), tints: new Float32Array(1200) };
  private glows = 0;
  private cores = 0;
  private owed = 0;

  /** Makes everything thinner or thicker. */
  size = 1;

  /** With `world` all places are on the board, whatever carries the mesh. */
  constructor(most: number, world = false) {
    const geo = new THREE.BufferGeometry();
    [this.spots, this.tints] = [new Float32Array(most * 36 * 3), new Float32Array(most * 36 * 4)];
    geo.setAttribute('position', new THREE.BufferAttribute(this.spots, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.tints, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }));
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => {};
    this.mesh.userData.own = true;
    if (world) this.mesh.matrixWorldAutoUpdate = false;
  }

  /** True when it is time for new paths. */
  due(dt: number) {
    this.owed += dt;
    if (this.owed < BEAT) return false;
    this.owed %= BEAT;
    return true;
  }

  begin() { this.glows = this.cores = 0; }

  /** The three sides between the last two places. */
  private sides(spots: Float32Array, tints: Float32Array, n: number, from: number, tint: THREE.Color, alpha: number) {
    // What doesn't fit is left out.
    if ((n + 18) * 3 > spots.length) return n;
    let o = n * 3, q = n * 4;
    for (let k = 0; k < 3; k++) {
      const a = from + k * 3, b = from + ((k + 1) % 3) * 3;
      spots[o++] = last[a]; spots[o++] = last[a + 1]; spots[o++] = last[a + 2];
      spots[o++] = last[b]; spots[o++] = last[b + 1]; spots[o++] = last[b + 2];
      spots[o++] = here[b]; spots[o++] = here[b + 1]; spots[o++] = here[b + 2];
      spots[o++] = last[a]; spots[o++] = last[a + 1]; spots[o++] = last[a + 2];
      spots[o++] = here[b]; spots[o++] = here[b + 1]; spots[o++] = here[b + 2];
      spots[o++] = here[a]; spots[o++] = here[a + 1]; spots[o++] = here[a + 2];
    }
    for (let i = 0; i < 18; i++) { tints[q++] = tint.r; tints[q++] = tint.g; tints[q++] = tint.b; tints[q++] = alpha; }
    return n + 18;
  }

  /** A bolt along the first `count` of these places, which gets thinner to its end with `thins`. */
  path(line: THREE.Vector3[], wide: number, seen = 1, thins = 0.75, start = 0, count = line.length) {
    for (let i = 0; i < count; i++) {
      const p = line[start + i], to = line[start + Math.min(i + 1, count - 1)], from = line[start + Math.max(0, i - 1)];
      let sx = to.x - from.x, sy = to.y - from.y, sz = to.z - from.z;
      const long = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1;
      sx /= long; sy /= long; sz /= long;
      // Two ways across it.
      const up = Math.abs(sy) > 0.8;
      let ox = up ? 0 : sz, oy = up ? -sz : 0, oz = up ? sy : -sx;
      const flat = Math.sqrt(ox * ox + oy * oy + oz * oz) || 1;
      ox /= flat; oy /= flat; oz /= flat;
      const ux = sy * oz - sz * oy, uy = sz * ox - sx * oz, uz = sx * oy - sy * ox;
      const r = wide * this.size * (1 - thins * (i / (count - 1)));
      const spent = last;
      last = here;
      here = spent;
      for (let k = 0; k < 6; k++) {
        const big = k < 3 ? r : r * 2.7;
        const c = CORNERS[k % 3] * big, u = RISES[k % 3] * big;
        here[k * 3] = p.x + ox * c + ux * u; here[k * 3 + 1] = p.y + oy * c + uy * u; here[k * 3 + 2] = p.z + oz * c + uz * u;
      }
      if (!i) continue;
      if ((this.cores + 18) * 3 > this.white.spots.length && this.white.spots.length < this.spots.length) {
        const old = this.white;
        this.white = { spots: new Float32Array(old.spots.length * 2), tints: new Float32Array(old.tints.length * 2) };
        this.white.spots.set(old.spots);
        this.white.tints.set(old.tints);
      }
      this.cores = this.sides(this.white.spots, this.white.tints, this.cores, 0, CORE, seen);
      this.glows = this.sides(this.spots, this.tints, this.glows, 9, GLOW, seen * 0.42);
    }
  }

  /** From one place to another on a crooked path, with smaller bolts that branch off and end in the air. */
  bolt(from: THREE.Vector3, to: THREE.Vector3, { wide = 0.07, jag = 0.13, forks = 0, seen = 1, steps = 8, thins = 0.4 } = {}) {
    const far = from.distanceTo(to);
    const start = taken;
    taken += steps + 1;
    while (spare.length < taken + 1) spare.push(new THREE.Vector3());
    for (let i = 0; i <= steps; i++) {
      const k = i / steps;
      const loose = i && i < steps ? far * jag * (0.35 + 0.65 * Math.sin(k * Math.PI)) : 0;
      spare[start + i].lerpVectors(from, to, k).add(spot.set(near(loose), near(loose), near(loose)));
    }
    this.path(spare, wide, seen, thins, start, steps + 1);
    for (let f = 0; f < forks; f++) {
      const from1 = spare[start + 1 + Math.floor(Math.random() * (steps - 2))];
      const end = spare[taken++].copy(to).sub(from).multiplyScalar(0.12 + 0.2 * Math.random()).add(spot.set(near(far), near(far), near(far)).multiplyScalar(0.2)).add(from1);
      this.bolt(from1, end, { wide: wide * 0.55, jag: 0.2, steps: 4, seen: seen * 0.9, thins: 0.9, forks: forks > 3 && f < 2 ? 1 : 0 });
      taken--;
    }
    taken = start;
  }

  end() {
    const { geometry } = this.mesh;
    const room = this.spots.length / 3;
    const whites = Math.min(this.cores, room - this.glows);
    this.spots.set(this.white.spots.subarray(0, whites * 3), this.glows * 3);
    this.tints.set(this.white.tints.subarray(0, whites * 4), this.glows * 4);
    const n = this.glows + whites;
    if (n) {
      sendFirst(geometry.attributes.position as THREE.BufferAttribute, n * 3);
      sendFirst(geometry.attributes.color as THREE.BufferAttribute, n * 4);
    }
    geometry.setDrawRange(0, n);
    this.mesh.visible = n > 0;
  }

  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

/** The bolt that he throws: a zigzag that points along z, as long as 1. */
function spear() {
  const arcs = new Arcs(40);
  arcs.begin();
  arcs.path([[0, 0, 0.62], [0.015, 0.045, 0.34], [-0.02, -0.06, 0.27], [0.02, 0.06, 0], [-0.02, -0.055, -0.07], [0.01, 0.05, -0.33], [0, -0.03, -0.38], [0, 0.02, -0.62]].map(([x, y, z]) => new THREE.Vector3(x, y, z)), 0.046, 1, 0.1);
  for (const [z, x, y] of [[0.27, 0.12, -0.14], [0, -0.13, 0.13], [-0.3, 0.1, 0.14], [-0.1, 0.05, -0.17]]) arcs.path([new THREE.Vector3(0, 0, z), new THREE.Vector3(x * 0.4, y * 0.6, z - 0.03), new THREE.Vector3(x, y, z - 0.16)], 0.013, 1, 0.9);
  arcs.end();
  return arcs.mesh;
}
export type Spear = ReturnType<typeof spear>;
/** How it shakes on its way. */
export function buzz(mesh: THREE.Object3D, big: number) { mesh.scale.set(big * (0.7 + 0.7 * Math.random()) * (Math.random() < 0.5 ? -1 : 1), big * (0.7 + 0.7 * Math.random()), big); }

/** The model's paint, with lightning that jumps from one shape to the next and flickers. */
function stormy(base: THREE.Material) {
  const paint = base.clone() as THREE.MeshStandardMaterial;
  const time = { value: 0 };
  const wild = { value: 1 };
  const power = { value: 1 };
  paint.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    Object.assign(shader.uniforms, { beat: time, wild, power });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float beat, wild;
        varying float vZap;
        vec3 shakeS(vec3 p, float t) { return vec3(sin(p.y * 7.1 + p.z * 3.3 + t * 12.9), sin(p.x * 6.3 + p.y * 2.7 + t * 78.2), sin(p.y * 6.7 - p.x * 4.1 + t * 37.7)); }`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        float tileS = floor(uv.x * 32.0) + 32.0 * floor(uv.y * 4.0);
        vZap = (tileS == 73.0 || tileS == 78.0) ? 1.0 : 0.0;
        if (vZap > 0.5) {
          mat3 turnS = mat3(modelMatrix);
          vec3 onS = (modelMatrix * vec4(transformed, 1.0)).xyz;
          float t = floor(beat * 16.0);
          vec3 off = shakeS(onS, t) * 0.055 + shakeS(onS * 3.1, t + 5.0) * 0.045;
          transformed += (transpose(turnS) * off) / dot(turnS[0], turnS[0]) * wild;
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float beat, power;\nvarying float vZap;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vZap > 0.5) {
          vec3 hot = mix(vec3(0.05, 0.36, 1.0), vec3(0.82, 0.96, 1.0), smoothstep(0.3, 0.92, diffuseColor.r));
          totalEmissiveRadiance = hot * (0.8 + 0.25 * step(0.35, fract(sin(floor(beat * 14.0)) * 43758.5)));
          totalEmissiveRadiance *= power;
          diffuseColor.rgb = vec3(0.02, 0.05, 0.08);
        }`);
  };
  paint.customProgramCacheKey = () => `${base.customProgramCacheKey()} storm`;
  return { paint, time, power };
}

const NOISE = `float hashB(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noiseB(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hashB(i), hashB(i + vec3(1, 0, 0)), f.x), mix(hashB(i + vec3(0, 1, 0)), hashB(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hashB(i + vec3(0, 0, 1)), hashB(i + vec3(1, 0, 1)), f.x), mix(hashB(i + vec3(0, 1, 1)), hashB(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }`;
/** One skin of the ball: veins of white on blue, and see-through in the middle for the outer one. */
function plasma(shell: boolean, time: { value: number }) {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), new THREE.ShaderMaterial({
    uniforms: { time, seen: { value: 1 } },
    vertexShader: `uniform float time; varying vec3 vP; varying vec3 vN; varying vec3 vV; ${NOISE}
      void main() {
        vP = position;
        vec3 p = position * (0.9 + 0.24 * noiseB(position * 2.6 + vec3(0.0, time * 3.0, floor(time * 14.0) * 1.7)));
        vec4 at = modelViewMatrix * vec4(p, 1.0);
        vN = normalMatrix * position; vV = -at.xyz;
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: `uniform float time, seen; varying vec3 vP; varying vec3 vN; varying vec3 vV; ${NOISE}
      void main() {
        float rim = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        float n = noiseB(vP * 2.4 + vec3(time * 1.9, -time * 1.3, floor(time * 12.0) * 0.37));
        float vein = 1.0 - smoothstep(0.0, ${shell ? '0.07' : '0.13'}, abs(n - 0.5));
        ${shell ? `vec3 c = mix(vec3(0.16, 0.5, 1.0), vec3(0.93, 0.98, 1.0), vein);
        gl_FragColor = vec4(c, seen * clamp(0.16 + 0.5 * rim * rim + 0.85 * vein, 0.0, 1.0));`
      : `vec3 c = mix(mix(vec3(0.9, 0.97, 1.0), vec3(0.3, 0.68, 1.0), smoothstep(0.15, 0.95, rim)), vec3(1.0), vein * 0.8);
        gl_FragColor = vec4(c, seen);`}
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: !shell, toneMapped: false,
  }));
  m.raycast = () => {};
  m.userData.own = true;
  m.renderOrder = shell ? 2 : 0;
  return m;
}

// ---------------------------------------------------------------- the warden

export class Storm {
  readonly paint: THREE.Material;
  /** The ball holds for as long as this is set, and gives way while he strikes or casts. */
  rolling = false;
  private time: { value: number };
  /** How bright he burns: 1 is as usual. */
  readonly power: { value: number };
  private halo: Glaze | null = null;
  private arcs = new Arcs(330, true);
  /** The lightning he stands on. Nothing below his chest is a model. */
  private stream = new Arcs(560, true);
  private poured = new THREE.Vector3();
  private air = sparks(360, false);
  private bolt = spear();
  private ball = new THREE.Group();
  private skins: Array<ReturnType<typeof plasma>>;
  /** How much of him is a ball, 0 to 1. */
  private form = 0;
  private since: { slot: string; age: number } | null = null;
  private loosed = false;
  private last = new THREE.Vector3();
  private fallen = 0;

  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh, base: THREE.Material) {
    const { paint, time, power } = stormy(base);
    this.power = power;
    skin.material = this.paint = paint;
    this.time = time;
    this.skins = [plasma(false, time), plasma(true, time)];
    this.ball.add(...this.skins);
    this.ball.position.y = 1.02;
    this.ball.visible = this.bolt.visible = false;
    body.add(this.arcs.mesh, this.stream.mesh, this.air.mesh, this.bolt, this.ball);
  }

  private bone(name: string, out = new THREE.Vector3()) { return this.body.getObjectByName(name)!.getWorldPosition(out); }
  private get unit() { return this.body.getWorldScale(scale).x; }
  /** Where his fingers end. */
  tip(which: 'l' | 'r', out = new THREE.Vector3()) {
    this.body.updateWorldMatrix(true, true);
    const hand = this.bone(`handslot${which}`, out);
    const arm = this.bone(`lowerarm${which}`, new THREE.Vector3());
    return hand.add(arm.sub(hand).normalize().multiplyScalar(-0.1 * this.unit));
  }
  /** New paths for the stream: strands that wind round each other down to the ground, with sparks that jump between them and away from them. */
  private pour(unit: number, floor: number, thin: number) {
    const s = this.stream;
    const line = ['tail0', 'tail1', 'tail2', 'tail3', 'tail4'].map((n) => this.bone(n, new THREE.Vector3()));
    line[0].lerp(this.bone('chest'), 0.35);
    line[4].y = floor + 0.04 * unit;
    const run = new THREE.CatmullRomCurve3(line);
    const wide = (k: number) => (0.15 - 0.055 * smoothstep(k, 0, 0.45) + 0.05 * smoothstep(k, 0.72, 1)) * unit;
    const on = (k: number, a: number, r: number) => run.getPoint(k).add(new THREE.Vector3(Math.cos(a) * r, near(0.012 * unit), Math.sin(a) * r));
    s.begin();
    s.size = (unit / 3.8) * Math.min(1.5, 0.25 + 0.75 * this.power.value);
    const t = this.time.value;
    const many = thin < 1 ? 5 : 11;
    for (let i = 0; i < many; i++) {
      const [turn, big] = [i * 2.4 + t * (i % 2 ? 2.2 : -1.6), i < 4];
      const strand = Array.from({ length: 12 }, (_, j) => { const k = j / 11; return on(k, turn + k * (i % 2 ? 4.5 : -3.6) + near(0.55), wide(k) * (big ? 0.35 + 0.4 * Math.random() : 0.55 + 0.75 * Math.random())); });
      s.path(strand, big ? 0.066 : 0.04, 1, big ? 0.35 : 0.6);
      // Its foot runs on over the ground.
      const end = strand[11];
      const way = turn + near(0.8);
      const r = (0.2 + 0.26 * Math.random()) * unit;
      s.bolt(end, new THREE.Vector3(end.x + Math.cos(way) * r, floor + 0.03 * unit, end.z + Math.sin(way) * r), { wide: 0.055, steps: 5, forks: 1, thins: 0.9 });
    }
    for (let i = 0; i < (thin < 1 ? 3 : 9); i++) {
      const [k, a] = [0.08 + 0.85 * Math.random(), round()];
      const from = on(k, a, wide(k));
      const r = (0.1 + 0.2 * Math.random()) * unit;
      s.bolt(from, from.clone().add(new THREE.Vector3(Math.cos(a) * r, -r * (0.3 + 0.9 * Math.random()), Math.sin(a) * r)), { wide: 0.045, steps: 5, forks: 1, thins: 0.9, jag: 0.2 });
    }
    s.end();
    this.poured.copy(this.last);
  }

  middle(out = new THREE.Vector3()) { return this.ball.getWorldPosition(out); }
  get balled() { return this.form > 0.5; }

  /** The bolt leaves his hand: a copy of it, just as it lies there now. */
  loose(): Spear {
    this.place(1);
    this.bolt.updateWorldMatrix(true, false);
    const mesh = spear();
    this.bolt.getWorldPosition(mesh.position);
    this.bolt.getWorldQuaternion(mesh.quaternion);
    mesh.scale.setScalar(this.unit * 0.62);
    this.loosed = true;
    this.bolt.visible = false;
    return mesh;
  }

  /** The hand that throws this time. */
  private hand = 'handslotr';

  /** The bolt lies across his palm and points where he looks. */
  private place(grown: number) {
    this.body.updateWorldMatrix(true, true);
    this.body.worldToLocal(this.bone(this.hand, this.bolt.position));
    this.bolt.rotation.set(lerp(-0.9, 0.06, grown), 0, 0);
    buzz(this.bolt, 0.62);
    this.bolt.scale.z = 0.62 * (0.2 + 0.8 * grown);
  }

  cast(slot: string) { this.since = { slot, age: 0 }; }
  calm() {
    this.since = null;
    this.loosed = this.rolling = this.bolt.visible = this.ball.visible = false;
    this.form = this.fallen = 0;
    this.skin.visible = true;
    this.air.clear();
    this.arcs.begin();
    this.arcs.end();
  }

  /** Call each frame after the moves. `clip` is what the upper body does and `at` how far into it he is. */
  move(dt: number, down: boolean, clip: string, at: number) {
    this.time.value += dt;
    this.halo ??= glaze(this.skin, (t) => GLOWS.includes(t.color), `tint = mix(vec3(0.2, 0.6, 1.0), vec3(0.75, 0.93, 1.0), 0.4 * noiseG(home * 9.0 + floor(age * 13.0))); shown = lit * (0.26 + 0.44 * rim * noiseG(home * 6.0 + floor(age * 13.0) * 3.0));`, 0.021);
    this.body.updateWorldMatrix(true, true);
    const unit = this.unit;
    const foot = this.body.getWorldPosition(new THREE.Vector3());
    const floor = Math.min(0.2, foot.y);
    if (this.since && (this.since.age += dt) > 2) this.since = null;
    const { slot, age } = this.since ?? { slot: '', age: 9 };

    // ---- the ball
    const strikes = clip.startsWith('Hurl');
    if (strikes) this.hand = clip.endsWith('L') ? 'handslotl' : 'handslotr';
    const busy = strikes || (slot !== 'e' && slot !== '' && age < 1.3);
    const wants = this.rolling && !down && !busy && !(slot === 'e' && age < BALLS);
    const was = this.form;
    this.form = clamp(this.form + (wants ? dt / 0.1 : -dt / 0.14), 0, 1);
    if (was < 0.5 !== this.form < 0.5) this.burst(this.middle(), 46, 1.25 * unit, unit);
    this.ball.visible = this.form > 0;
    const pulse = 1 + 0.05 * Math.sin(this.time.value * 21) + near(0.025);
    this.skins[0].scale.setScalar(0.4 * this.form * pulse);
    this.skins[1].scale.setScalar(0.56 * this.form * (2 - pulse));
    this.ball.rotation.y += dt * 5;
    if (!down) this.skin.visible = !this.balled;
    this.halo.age.value = this.time.value;
    this.halo.lit.value = down ? 1 - smoothstep(this.fallen, 0.35, 0.5) : Math.min(1.8, this.power.value);
    this.halo.mesh.visible = this.skin.visible && this.halo.lit.value > 0;
    if (down) this.fallen += dt;

    // ---- the bolt out of his chest
    if (!strikes || down || at < REACHES) this.loosed = false;
    const grown = strikes && !down && !this.loosed && at < LEAVES + 0.12 ? smoothstep(at, REACHES, DRAWN) : 0;
    this.bolt.visible = grown > 0;
    if (grown > 0) this.place(grown);

    // ---- what crackles
    const go = foot.clone().sub(this.last);
    const pace = dt > 0 ? go.length() / dt : 0;
    this.last.copy(foot);
    const crackles = this.arcs.due(dt);
    const gone = this.balled || (down && this.fallen > 0.45);
    if (crackles && !gone) this.pour(unit, floor, down ? 0.5 : 1);
    this.stream.mesh.visible = !gone;
    // Between two paths it goes along with him.
    this.stream.mesh.matrixWorld.makeTranslation(this.last.x - this.poured.x, this.last.y - this.poured.y, this.last.z - this.poured.z);
    if (crackles) {
      const a = this.arcs;
      a.begin();
      const mid = this.middle();
      a.size = unit / 3.8;
      if (this.balled) {
        for (let i = 0; i < 11; i++) {
          // Along the skin of the ball, a little off it.
          const [u, turn, r] = [new THREE.Vector3().randomDirection(), new THREE.Vector3().randomDirection(), 0.6 * unit];
          a.path(Array.from({ length: 6 }, (_, k) => u.clone().applyAxisAngle(turn, k * 0.2).multiplyScalar(r * (0.92 + 0.22 * Math.random())).add(mid)), 0.05, 0.95, 0.8);
        }
        for (let i = 0; i < 4; i++) { const [q, r] = [round(), (0.25 + 0.6 * Math.random()) * unit]; a.bolt(mid.clone().add(spot.set(Math.cos(q), -0.8, Math.sin(q)).multiplyScalar(0.36 * unit)), new THREE.Vector3(mid.x + Math.cos(q) * r, floor, mid.z + Math.sin(q) * r), { wide: 0.06, forks: 2, steps: 6 }); }
      } else if (!down || this.fallen < 0.45) {
        // Out over the ground from the foot of him.
        const low = this.bone('tail4');
        for (let i = 0; i < (down ? 9 : 3); i++) { const [q, r] = [round(), (0.22 + 0.3 * Math.random()) * unit * (down ? 2 : 1)]; a.bolt(new THREE.Vector3(low.x, floor + 0.15, low.z), new THREE.Vector3(low.x + Math.cos(q) * r, floor + 0.05, low.z + Math.sin(q) * r), { wide: 0.045, steps: 5, forks: 1, thins: 0.9 }); }
        // From his arms and shoulders into the air.
        for (const name of ['l', 'r'] as const) if (Math.random() < 0.6 || down) { const p = this.tip(name); a.bolt(p, p.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(0.22 * unit)), { wide: 0.035, steps: 4, thins: 0.9, jag: 0.2 }); }
        if (grown > 0 && grown < 1) for (let i = 0; i < 3; i++) a.bolt(this.bone('chest').add(spot.set(0, 0.05 * unit, 0)), this.bone(this.hand), { wide: 0.06, forks: 1, steps: 6, jag: 0.22 });
        if (slot === 'w' && age > 0.18 && age < 0.95) this.crown(a, unit, 5);
        if (slot === 'r' && age > 0.24 && age < 1.1) this.crown(a, unit, 4, smoothstep(age, 0.24, 0.5));
      }
      a.end();
    }
    // Sparks: a tail behind the ball, a few around him otherwise.
    if (!down) for (let n = this.air.take('sparks', this.balled ? 170 : 16 * this.power.value ** 2, dt); n > 0; n--) {
      const p = this.middle().add(spot.randomDirection().multiplyScalar((this.balled ? 0.5 : 0.35) * unit));
      const v = new THREE.Vector3().randomDirection().multiplyScalar(0.3 * unit);
      if (pace > 1) v.addScaledVector(go.clone().normalize(), -0.25 * unit);
      this.air.send((k, out) => out.set(p.x + v.x * k, Math.max(floor, p.y + v.y * k - 0.35 * unit * k * k), p.z + v.z * k), 0.25 + 0.35 * Math.random(), (0.009 + 0.012 * Math.random()) * unit, pick(SPARKS));
    }
    // Everything rushes into his chest before the ball is there.
    if (slot === 'e' && age < BALLS) for (let n = this.air.take('in', 420, dt); n > 0; n--) {
      const u = new THREE.Vector3().randomDirection().multiplyScalar((0.7 + 0.5 * Math.random()) * unit);
      this.air.send((k, out) => this.middle(out).addScaledVector(u, (1 - k) ** 1.5), 0.2, 0.017 * unit, pick(SPARKS));
    }
    this.air.move(dt);
  }

  /** Lightning from hand to hand above his head, and on up into the sky. */
  private crown(a: Arcs, unit: number, many: number, sky = 0) {
    const [l, r] = [this.tip('l'), this.tip('r')];
    const top = l.clone().lerp(r, 0.5).add(spot.set(0, 0.25 * unit, 0));
    for (let i = 0; i < many; i++) a.bolt(i % 2 ? l : r, top, { wide: 0.06, forks: 1, steps: 5, jag: 0.2 });
    if (sky > 0) for (const p of [l, r]) a.bolt(p, p.clone().add(spot.set(near(0.35), 1.5 * sky, near(0.35)).multiplyScalar(unit)), { wide: 0.075, forks: 4, steps: 8 });
  }

  private burst(at: THREE.Vector3, many: number, far: number, unit: number) {
    for (let i = 0; i < many; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(far * (0.4 + 0.6 * Math.random()));
      this.air.send((k, out) => { const o = 1 - (1 - k) ** 2; out.set(at.x + v.x * o, Math.max(0.1, at.y + v.y * o - 0.4 * unit * k * k), at.z + v.z * o); }, 0.25 + 0.3 * Math.random(), (0.012 + 0.014 * Math.random()) * unit, pick(SPARKS));
    }
  }

  dispose() {
    this.arcs.dispose();
    this.stream.dispose();
    this.air.dispose();
    this.bolt.removeFromParent();
    this.bolt.geometry.dispose();
    this.bolt.material.dispose();
    this.ball.removeFromParent();
    for (const m of this.skins) { m.geometry.dispose(); m.material.dispose(); }
    this.halo?.dispose();
    this.paint.dispose();
  }
}

// ---------------------------------------------------------------- what he does to others. All of it is in places on the board.

type Place = () => THREE.Vector3 | null;

/** Sparks that spray off whatever lightning has just hit. */
function spray(air: Swarm, at: THREE.Vector3, many: number, far: number, wide = 1) {
  const { x, y, z } = at;
  for (let i = 0; i < many; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(far * (0.3 + 0.7 * Math.random()));
    v.y = Math.abs(v.y);
    air.send((k, out) => { const o = 1 - (1 - k) ** 2; out.set(x + v.x * o, Math.max(0.2, y + v.y * o - far * 0.7 * k * k), z + v.z * o); }, 0.25 + 0.35 * Math.random(), (0.07 + 0.08 * Math.random()) * wide, pick(SPARKS));
  }
}

/** Q: lightning from every place in `from` to whoever `to` follows, after `wait` seconds. */
export function forked(from: () => THREE.Vector3[], to: Place, wait = 0, big = 1): Act {
  const root = new THREE.Group();
  const [arcs, air] = [new Arcs(260), sparks(70)];
  root.add(arcs.mesh, air.mesh);
  const LASTS = 0.4;
  let hit = false;
  return { root, life: wait + LASTS + 0.35, move: (age, dt) => {
    const t = age - wait;
    if (t >= 0 && t < LASTS) {
      const end = to();
      if (end && !hit) { hit = true; spray(air, end, 34, 2.4 * big, big); arcs.due(1); }
      if (end && (arcs.due(dt) || t < 0.02)) {
        const seen = 1 - smoothstep(t, 0.2, LASTS);
        arcs.begin();
        for (const p of from()) {
          arcs.bolt(p, end, { wide: 0.13 * big * (0.5 + 0.5 * seen), forks: 6, steps: 10, seen, thins: 0.25 });
          arcs.bolt(p, end, { wide: 0.05 * big, forks: 2, steps: 9, seen: seen * 0.8, jag: 0.19 });
        }
        // It runs all over whoever it struck.
        for (let i = 0; i < 5; i++) { const [q, r] = [round(), 1.1 * big]; arcs.bolt(end.clone().add(spot.set(Math.cos(q) * r, near(1.2) * big, Math.sin(q) * r)), end.clone().add(spot.set(Math.cos(q + 1.6) * r, near(1.2) * big, Math.sin(q + 1.6) * r)), { wide: 0.05 * big, steps: 4, seen, jag: 0.2 }); }
        arcs.end();
      }
    } else if (t >= LASTS) arcs.mesh.visible = false;
    air.move(dt);
  } };
}

/** W: rings of lightning and sparks that close in round someone and hold them for `seconds`. */
export function thunderRing(at: Place, holds: () => boolean, seconds: number, wide = 2, high = 6): Act {
  const root = new THREE.Group();
  const [arcs, motes] = [new Arcs(300), sparks(420)];
  root.add(arcs.mesh, motes.mesh);
  const last = new THREE.Vector3();
  let [loose, met] = [0, false];
  return { root, life: seconds + 0.55, move: (age, dt) => {
    const p = at();
    if (p) root.position.copy(last.set(p.x, 0.2, p.z));
    if (age > seconds || !holds()) loose += dt;
    const open = 1 + 1.5 * (1 - smoothstep(age, 0, 0.24)) + loose * 3;
    const seen = smoothstep(age, 0, 0.05) * Math.max(0, 1 - loose * 4);
    if (!met && age > 0.22) { met = true; spray(motes, new THREE.Vector3(0, high * 0.45, 0), 40, wide * 1.6); }
    if (arcs.due(dt)) {
      arcs.begin();
      if (seen > 0) for (const [i, h] of [0.05, 0.42, 0.8].entries()) {
        const r = wide * open * [1.2, 1, 0.92][i];
        const N = 18;
        const [tilt, turn] = [i ? 0.16 : 0, age * 4 + i * 2];
        const ring = Array.from({ length: N + 1 }, (_, k) => {
          const q = ((k % N) / N) * Math.PI * 2;
          const off = r * (1 + near(0.08));
          return new THREE.Vector3(Math.cos(q) * off, high * h + Math.sin(q + turn) * r * tilt + near(0.12) + 0.1, Math.sin(q) * off);
        });
        arcs.path(ring, i === 1 ? 0.13 : 0.09, seen, 0);
        // Sparks jump off the ring, and from one ring to the next.
        for (let k = 0; k < 4; k++) { const from = pick(ring); arcs.bolt(from, from.clone().multiply(spot.set(1.25, 1, 1.25)).add(spot.set(near(0.4), 0.3 + near(0.6), near(0.4))), { wide: 0.045, steps: 4, seen, thins: 0.9 }); }
        if (i) for (let k = 0; k < 3; k++) { const q = round(); arcs.bolt(new THREE.Vector3(Math.cos(q) * r, high * h, Math.sin(q) * r), new THREE.Vector3(Math.cos(q + 0.4) * r, high * [0.05, 0.42][i - 1], Math.sin(q + 0.4) * r), { wide: 0.05, steps: 6, seen, forks: 1 }); }
      }
      arcs.end();
    }
    // The ring itself is a stream of sparks that race round.
    if (!loose) for (let n = motes.take('ring', 700, dt); n > 0; n--) {
      const [a, h, r, turns] = [round(), high * pick([0.06, 0.42, 0.8]) + near(0.35), wide * (0.94 + 0.2 * Math.random()), 1.8 + 1.4 * Math.random()];
      motes.send((k, out) => out.set(Math.cos(a - turns * k) * r * open, h + 0.3 * Math.sin(k * 5 + a), Math.sin(a - turns * k) * r * open), 0.28 + 0.2 * Math.random(), 0.075 + 0.07 * Math.random(), pick(SPARKS));
    }
    motes.move(dt);
  } };
}

/** Someone under a cloud: where they are (null once they are gone), and how big they are, 1 for a warden. */
export interface Doomed { at: () => { x: number; z: number } | null; big: number }
const PUFFS = 11;
const DROPS = 16;
const HAZE = hues(0x55637f, 0x6b7a98, 0x465370, 0x7d8cab);

/** R: a cloud gathers over each of them, rains, follows them and strikes after `wait` seconds. */
export function stormfront(all: Doomed[], wait: number): Act {
  const root = new THREE.Group();
  const puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 }), PUFFS * all.length);
  const rain = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0).scale(0.022, 0.5, 0.022), new THREE.MeshBasicMaterial({ color: 0x5aaef0, transparent: true, opacity: 0.8, toneMapped: false }), DROPS * all.length);
  const many = all.length;
  const [arcs, air] = [new Arcs(Math.min(1500, 150 * many)), sparks(Math.min(700, 60 * many))];
  for (const m of [puffs, rain]) { m.frustumCulled = false; m.raycast = () => {}; m.setColorAt(0, HAZE[0]); m.userData.own = true; }
  puffs.castShadow = true;
  root.add(puffs, rain, arcs.mesh, air.mesh);
  const clouds = all.map(({ big }, i) => ({
    big, at: new THREE.Vector3(), known: false, ends: Infinity, flash: 0, delay: 0.22 * ((i * 0.618) % 1) * (i ? 1 : 0),
    high: big < 1 ? 5.4 : 9.6,
    puffs: Array.from({ length: PUFFS }, (_, k) => {
      const [q, r] = [k * 2.4, k ? Math.sqrt(k / PUFFS) : 0];
      return { x: Math.cos(q) * r * 2.5, y: 0.55 * (1 - r) + near(0.18), z: Math.sin(q) * r * 1.8, r: (1.25 - 0.5 * r) * (0.85 + 0.3 * Math.random()), turn: round(), tint: pick(HAZE) };
    }),
    drops: Array.from({ length: DROPS }, () => ({ x: near(2.1), z: near(1.5), starts: Math.random() })),
  }));
  const [pose, turned, tint] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Color()];
  const [NONE, LIT] = [new THREE.Matrix4().makeScale(0, 0, 0), new THREE.Color(0xe8f6ff)];
  const STAYS = 0.42;
  let struck = false;
  return { root, life: wait + STAYS + 0.5, move: (age, dt) => {
    const strikes = !struck && age >= wait;
    if (strikes) struck = true;
    const redo = arcs.due(dt) || strikes;
    if (redo) arcs.begin();
    clouds.forEach((c, i) => {
      const p = all[i].at();
      if (p) { c.at.set(p.x, 0, p.z); c.known = true; } else if (!struck) c.ends = Math.min(c.ends, age);
      if (age >= wait + STAYS) c.ends = Math.min(c.ends, wait + STAYS);
      if (strikes && p) { c.flash = 1; spray(air, spot.set(c.at.x, 0.4, c.at.z).clone(), all.length > 14 ? 12 : 40, 3.4 * c.big, c.big < 1 ? 0.7 : 1); }
      const grown = c.known ? smoothstep(age, 0.08 + c.delay, 0.5 + c.delay) * (1 - smoothstep(age, c.ends, c.ends + 0.4)) : 0;
      // It lights up inside more and more often before it lets go.
      if (!struck && Math.random() < dt * lerp(0.5, 9, clamp(age / wait, 0, 1))) c.flash = 0.55;
      c.flash = Math.max(0, c.flash - dt * 4.5);
      c.puffs.forEach((f, k) => {
        const size = grown * f.r * c.big * (1 + 0.05 * Math.sin(age * 3 + f.turn));
        spot.set(c.at.x + f.x * c.big * grown, c.high + (f.y + 0.6 * (1 - grown)) * c.big, c.at.z + f.z * c.big * grown);
        puffs.setMatrixAt(i * PUFFS + k, size > 0.01 ? pose.compose(spot, turned.setFromAxisAngle(UP, f.turn + age * 0.4), scale.set(size, size * 0.68, size * 0.9)) : NONE);
        puffs.setColorAt(i * PUFFS + k, tint.copy(f.tint).lerp(LIT, c.flash * (k % 3 ? 0.55 : 1)));
      });
      c.drops.forEach((d, k) => {
        const f = (d.starts + age * 2.1) % 1;
        const falls = grown > 0.6 && age < c.ends;
        rain.setMatrixAt(i * DROPS + k, falls ? pose.compose(spot.set(c.at.x + d.x * c.big, lerp(c.high - 0.6 * c.big, 0.4, f), c.at.z + d.z * c.big), turned.identity(), scale.set(1, 0.7 + 0.5 * c.big, 1)) : NONE);
      });
      if (!redo || !c.known) return;
      const from = new THREE.Vector3(c.at.x, c.high - 0.3 * c.big, c.at.z);
      if (struck && c.ends > wait && age < wait + 0.36) {
        const seen = 1 - smoothstep(age, wait + 0.16, wait + 0.36);
        const to = new THREE.Vector3(c.at.x, 0.25, c.at.z);
        arcs.bolt(from, to, { wide: 0.2 * c.big, forks: many > 14 ? 1 : 5, steps: 9, seen, thins: 0.2, jag: 0.09 });
        if (many <= 14) arcs.bolt(from, to, { wide: 0.1 * c.big, forks: 2, steps: 9, seen, jag: 0.16 });
        for (let k = 0; k < (many > 14 ? 2 : 6); k++) { const [q, r] = [round(), (1.5 + 2 * Math.random()) * c.big]; arcs.bolt(to, new THREE.Vector3(to.x + Math.cos(q) * r, 0.25, to.z + Math.sin(q) * r), { wide: 0.07 * c.big, steps: 5, seen, thins: 0.9, forks: 1 }); }
      } else if (!struck && c.flash > 0.2 && grown > 0.5) arcs.bolt(from.clone().add(spot.set(near(1.6), 0, near(1)).multiplyScalar(c.big)), from.clone().add(spot.set(near(2.4), -1.3, near(1.6)).multiplyScalar(c.big)), { wide: 0.06 * c.big, steps: 5, forks: 1, thins: 0.9 });
    });
    if (redo) arcs.end();
    for (const m of [puffs, rain]) m.instanceMatrix.needsUpdate = true;
    puffs.instanceColor!.needsUpdate = true;
    air.move(dt);
  } };
}

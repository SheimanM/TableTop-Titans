// Fire: the flames that fly about, the shapes made of it, and the burning skin of whoever is made of it.

import * as THREE from 'three';
import { fogged } from './sight';
import { grow, lifeOf, sendFirst } from './swarm';

/** Shared by everything that flickers. */
const clock = { value: 0 };

export const NOISE = /* glsl */ `
  float hash3(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise3(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }`;

// ---------------------------------------------------------------- flying flames

const MOST = 1800;
/** What a flame looks like from its first moment to its last. */
const COLORS = {
  fire: [0xfff0b0, 0xffc23a, 0xff7a1a, 0xe0320c, 0x6a1408],
  dust: [0xd8c4a4, 0xc4ae8c, 0xa8937a, 0x8c7a66, 0x74665a],
  void: [0xf0dcff, 0xc68aff, 0x8a3fe0, 0x4a1f8a, 0x1c0a38],
  petal: [0xfff0f8, 0xffc4e2, 0xff90c8, 0xf068ac, 0xb04a84],
  /** Poison, light that has gone dark, and frost. */
  toxic: [0xf2ffc8, 0xb8ff70, 0x6ad84a, 0x2f8a3a, 0x12331c],
  murk: [0xa6ffc0, 0x2f8a55, 0x174a30, 0x0b2418, 0x050d09],
  frost: [0xffffff, 0xd4f4ff, 0x8ad8ff, 0x4a9ae8, 0x2a5aa8],
  smoke: [0xa89a8c, 0x7a6e66, 0x5a514c, 0x433c3a, 0x302b2a],
  volt: [0xffffff, 0xe4f6ff, 0x9ad8ff, 0x4aa6ff, 0x1c3f9a],
  sun: [0xffffe0, 0xfff0a0, 0xffd84a, 0xffb020, 0xc87a10],
};
const RAMPS = Object.fromEntries(Object.entries(COLORS).map(([k, list]) => [k, list.map((c) => new THREE.Color(c))])) as Record<keyof typeof COLORS, THREE.Color[]>;
interface Flame { at: THREE.Vector3; go: THREE.Vector3; age: number; life: number; size: number; ramp: THREE.Color[]; lift: number }
export type Ramp = keyof typeof COLORS;
interface Toss { size: number; life: number; ramp?: keyof typeof COLORS; /** How fast it speeds up on its way up. */ lift?: number }

const UP = new THREE.Vector3(0, 1, 0);
export const jitter = (n: number) => (Math.random() - 0.5) * 2 * n;

/** Every loose flame on the board, drawn together in one go. */
export class Fire {
  private flames: Flame[] = [];
  private mesh: THREE.InstancedMesh;
  private pose = new THREE.Matrix4();
  private turn = new THREE.Quaternion();
  private way = new THREE.Vector3();
  private size = new THREE.Vector3();
  private color = new THREE.Color();

  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0).scale(0.62, 1.25, 0.62), new THREE.MeshBasicMaterial({ toneMapped: false }), MOST);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, this.color); // makes room for the colors before the first frame
    this.mesh.raycast = () => {};
    scene.add(this.mesh);
  }

  clear() { this.flames = []; this.mesh.count = 0; }

  toss(x: number, y: number, z: number, vx: number, vy: number, vz: number, { size, life, ramp = 'fire', lift = 6 }: Toss) {
    if (this.flames.length >= MOST) return;
    this.flames.push({ at: new THREE.Vector3(x, y, z), go: new THREE.Vector3(vx, vy, vz), age: 0, life: life * (0.75 + Math.random() * 0.5), size: size * (0.7 + Math.random() * 0.6), ramp: RAMPS[ramp], lift });
  }

  /** Flames flying out in all directions. */
  burst(at: { x: number; z: number }, y: number, count: number, speed: number, look: Toss) {
    for (let i = 0; i < count; i++) {
      const [a, v] = [Math.random() * Math.PI * 2, speed * (0.3 + 0.7 * Math.random())];
      this.toss(at.x, y, at.z, Math.cos(a) * v, speed * Math.random() * 0.7, Math.sin(a) * v, look);
    }
  }

  move(dt: number) {
    clock.value += dt;
    grow(this.flames, dt, lifeOf);
    const n = this.flames.length;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (!n) return;
    const [m, c] = [this.mesh.instanceMatrix.array, this.mesh.instanceColor!.array];
    for (let i = 0; i < n; i++) {
      const f = this.flames[i];
      f.go.y += f.lift * dt;
      f.at.addScaledVector(f.go, dt);
      if (f.at.y < 0.2) f.at.y = 0.2;
      const t = f.age / f.life;
      const s = f.size * Math.min(1, 0.35 + t * 5) * (1 - t) ** 0.7;
      this.turn.setFromUnitVectors(UP, this.way.copy(f.go).normalize());
      this.pose.compose(f.at, this.turn, this.size.setScalar(s)).toArray(m, i * 16);
      const step = t * (f.ramp.length - 1);
      const k = Math.floor(step);
      this.color.copy(f.ramp[k]).lerp(f.ramp[Math.min(k + 1, f.ramp.length - 1)], step - k).toArray(c, i * 3);
    }
    sendFirst(this.mesh.instanceMatrix, n * 16);
    sendFirst(this.mesh.instanceColor!, n * 3);
  }
}

/** Turns "this many each second" into whole flames, however fast frames come. */
export class Drip {
  private owed = 0;
  take(perSecond: number, dt: number) {
    this.owed += perSecond * dt;
    const n = Math.floor(this.owed);
    this.owed -= n;
    return n;
  }
}

// ---------------------------------------------------------------- shapes

/** A sickle of fire, `width` across, its curved front facing +z. */
export function crescentModel(width: number): THREE.Mesh {
  const steps = 26;
  const reach = 1.5; // half the angle it spans
  const radius = width / 2 / Math.sin(reach);
  const [spots, colors, faces]: [number[], number[], number[]] = [[], [], []];
  const [front, top, back] = [new THREE.Color(0xfff3b8), new THREE.Color(0xffa62a), new THREE.Color(0xe5380e)];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps - 0.5) * 2 * reach;
    const thick = Math.cos((a / reach) * Math.PI / 2) ** 0.8;
    // Uneven behind, like the ragged edge of a flame.
    const ragged = i % 2 ? 1.15 : 0.8;
    const put = (r: number, y: number, c: THREE.Color) => { spots.push(Math.sin(a) * r, y, Math.cos(a) * r - radius * 0.6); colors.push(c.r, c.g, c.b); };
    put(radius, 0, front);
    put(radius - 0.55 * thick, 0.8 * thick, top);
    put(radius - 1.75 * thick * ragged, 0.1, back);
    put(radius - 0.55 * thick, -0.5 * thick, top);
    if (i === steps) continue;
    for (let k = 0; k < 4; k++) {
      const [p, q, n] = [i * 4 + k, i * 4 + ((k + 1) % 4), 4];
      faces.push(p, p + n, q, q, p + n, q + n);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(faces);
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide }));
}

/** Sunlight turning on the ground. `power` is how bright it is, `grown` how much of the circle it has filled. */
export function sunSwirl(radius: number) {
  const uniforms = { time: clock, power: { value: 0 }, grown: { value: 0 } };
  const paint = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      uniform float time, power, grown;
      void main() {
        float r = length(vAt) / max(grown, 0.05);
        if (r > 1.0) discard;
        float a = atan(vAt.y, vAt.x);
        // Two sets of arms, winding in at different speeds.
        float wide = 0.5 + 0.5 * sin(a * 4.0 + r * 8.0 - time * 7.0);
        float fine = 0.5 + 0.5 * sin(a * 9.0 + r * 15.0 - time * 11.0);
        float core = 1.0 - smoothstep(0.0, 0.38, r);
        float light = smoothstep(0.35, 0.95, wide) * 0.75 + smoothstep(0.6, 1.0, fine) * 0.35 + core;
        vec3 color = mix(vec3(1.0, 0.5, 0.06), vec3(1.0, 0.84, 0.3), clamp(light, 0.0, 1.0));
        color = mix(color, vec3(1.0, 0.98, 0.8), clamp(light - 0.75, 0.0, 1.0));
        gl_FragColor = vec4(color, (0.22 + 0.78 * clamp(light, 0.0, 1.0)) * (1.0 - smoothstep(0.86, 1.0, r)) * power);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2).rotateX(-Math.PI / 2), paint);
  mesh.position.y = 0.19;
  return { mesh, show(power: number, grown: number) { uniforms.power.value = power; uniforms.grown.value = grown; } };
}

// ---------------------------------------------------------------- burning bodies

/** The look of someone made of fire: whatever glows on them flickers, and the flicker climbs. */
export function livingFire(map: THREE.Texture, glow: THREE.Texture): THREE.Material {
  const m = fogged(new THREE.MeshStandardMaterial({ map, roughness: 0.62, emissiveMap: glow, emissive: 0xffffff }));
  const fog = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    fog.call(m, shader, renderer);
    shader.uniforms.time = clock;
    shader.vertexShader = shader.vertexShader.replace('varying vec2 vBoard;', 'varying vec2 vBoard;\nvarying vec3 vFlame;')
      .replace('vBoard = ', 'vFlame = (modelMatrix * onBoard).xyz;\n        vBoard = ');
    shader.fragmentShader = shader.fragmentShader.replace('varying vec2 vBoard;', `varying vec2 vBoard;\nvarying vec3 vFlame;\nuniform float time;\n${NOISE}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance *= 0.35 + 1.5 * noise3(vFlame * vec3(1.5, 0.9, 1.5) - vec3(0.0, time * 3.2, 0.0));`);
  };
  return m;
}

// Only the far side is drawn, so the flames stand around the body and don't hide it.
const BLAZE = new THREE.ShaderMaterial({
  uniforms: { time: clock }, transparent: true, depthWrite: false, side: THREE.BackSide, toneMapped: false,
  vertexShader: /* glsl */ `
    #include <common>
    #include <skinning_pars_vertex>
    varying vec3 vFlame;
    uniform float time;
    ${NOISE}
    void main() {
      #include <beginnormal_vertex>
      #include <skinbase_vertex>
      #include <skinnormal_vertex>
      #include <begin_vertex>
      #include <skinning_vertex>
      vec4 at = modelMatrix * vec4(transformed, 1.0);
      vec3 away = normalize(mat3(modelMatrix) * objectNormal);
      float lick = noise3(at.xyz * vec3(1.3, 0.7, 1.3) - vec3(0.0, time * 4.5, 0.0));
      at.xyz += away * (0.22 + 0.62 * lick) + vec3(0.0, 1.6 * lick * lick, 0.0);
      vFlame = at.xyz;
      gl_Position = projectionMatrix * viewMatrix * at;
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vFlame;
    uniform float time;
    ${NOISE}
    void main() {
      float n = noise3(vFlame * vec3(1.5, 0.75, 1.5) - vec3(0.0, time * 5.0, 0.0)) * 0.65 + noise3(vFlame * vec3(3.4, 1.7, 3.4) - vec3(0.0, time * 8.0, 0.0)) * 0.35;
      if (n < 0.36) discard;
      vec3 color = n > 0.66 ? vec3(1.0, 0.8, 0.32) : n > 0.53 ? vec3(1.0, 0.42, 0.06) : vec3(0.85, 0.12, 0.02);
      gl_FragColor = vec4(color, n > 0.53 ? 0.8 : 0.6);
      #include <colorspace_fragment>
    }`,
});

const shells = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
/** The same shape with rounded normals, so that it swells as one skin and not as separate facets. */
function rounded(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const old = shells.get(geo);
  if (old) return old;
  const out = geo.clone();
  const [at, facing] = [geo.getAttribute('position'), geo.getAttribute('normal')];
  const sums = new Map<string, THREE.Vector3>();
  const key = (i: number) => [at.getX(i), at.getY(i), at.getZ(i)].map((v) => v.toFixed(4)).join();
  for (let i = 0; i < at.count; i++) {
    const k = key(i);
    if (!sums.has(k)) sums.set(k, new THREE.Vector3());
    sums.get(k)!.add(new THREE.Vector3().fromBufferAttribute(facing, i));
  }
  const smooth = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) sums.get(key(i))!.clone().normalize().toArray(smooth, i * 3);
  out.setAttribute('normal', new THREE.BufferAttribute(smooth, 3));
  shells.set(geo, out);
  return out;
}

/** A second skin of flames around a body. It follows every move the body makes. */
export function blazeAround(body: THREE.SkinnedMesh): THREE.SkinnedMesh {
  const shell = new THREE.SkinnedMesh(rounded(body.geometry), BLAZE);
  shell.bind(body.skeleton, body.bindMatrix);
  shell.position.copy(body.position);
  shell.quaternion.copy(body.quaternion);
  shell.scale.copy(body.scale);
  shell.frustumCulled = false;
  shell.boundingSphere = body.boundingSphere; // or three.js goes through every point to find it
  shell.raycast = () => {};
  body.parent!.add(shell);
  return shell;
}

// Isolde: her ice that glints, the icicle round her staff, rime that creeps after her victims, the block that holds their legs, snow, and the armor of frost that takes the shape of whoever wears it.
import * as THREE from 'three';
import type { Act } from './captain';
import { hues, pick, Swarm } from './swarm';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const SNOW = hues(0xffffff, 0xf4fbff, 0xe2f5ff, 0xc8ecff);
const ICE = hues(0xffffff, 0xd6f3ff, 0xa6e0ff, 0x78c4fa, 0x5aa6f0);

const spot = new THREE.Vector3();
const way = new THREE.Vector3();
const scale = new THREE.Vector3();
const FORWARD = new THREE.Vector3(0, 0, 1);
const near = (n: number) => (Math.random() - 0.5) * 2 * n;
const round = () => Math.random() * Math.PI * 2;
/** Always the same numbers for the same `seed`, so that a shape looks alike each time. */
const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
/** A flake as flat as a coin. */
const flakes = (most: number, carried = true) => { const s = new Swarm(most, false, new THREE.OctahedronGeometry(1, 0).scale(1, 0.4, 1)); s.carried = carried; return s; };

// ---------------------------------------------------------------- what ice looks like

/** See-through ice with facets, white veins and glints. It fits skinned bodies too. What `grows` gives as higher than `front` isn't there yet, and `melt` eats holes into it. */
function icy() {
  return new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, front: { value: 2 }, melt: { value: 0 }, seen: { value: 1 }, unit: { value: 1 } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      attribute float grows; attribute vec3 stuck;
      varying vec3 vEye; varying vec3 vStuck; varying float vGrows;
      void main() {
        #include <beginnormal_vertex>
        #include <begin_vertex>
        #include <skinbase_vertex>
        #include <skinning_vertex>
        #include <project_vertex>
        vEye = -mvPosition.xyz; vStuck = stuck; vGrows = grows;
      }`,
    fragmentShader: /* glsl */ `
      uniform float time, front, melt, seen;
      varying vec3 vEye; varying vec3 vStuck; varying float vGrows;
      float hashI(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noiseI(vec3 x) {
        vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hashI(i), hashI(i + vec3(1, 0, 0)), f.x), mix(hashI(i + vec3(0, 1, 0)), hashI(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(hashI(i + vec3(0, 0, 1)), hashI(i + vec3(1, 0, 1)), f.x), mix(hashI(i + vec3(0, 1, 1)), hashI(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      void main() {
        float n = noiseI(vStuck * 2.3);
        float edge = front - vGrows + 0.16 * (n - 0.5);
        if (edge < 0.0 || n * 0.7 + noiseI(vStuck * 6.0) * 0.3 < melt) discard;
        vec3 facet = normalize(cross(dFdx(vEye), dFdy(vEye)));
        vec3 eye = normalize(vEye);
        if (dot(facet, eye) < 0.0) facet = -facet;
        vec3 sun = normalize((viewMatrix * vec4(-0.4, 0.8, 0.45, 0.0)).xyz);
        float light = 0.5 + 0.5 * dot(facet, sun);
        float rim = pow(1.0 - max(dot(facet, eye), 0.0), 2.0);
        vec3 c = mix(vec3(0.16, 0.42, 0.86), vec3(0.62, 0.88, 1.0), light * light);
        c = mix(c, vec3(0.95, 0.99, 1.0), 0.75 * rim + 0.5 * pow(max(dot(reflect(-sun, facet), eye), 0.0), 14.0));
        // Veins deep inside, and glints on top.
        float vein = 1.0 - smoothstep(0.0, 0.06, abs(noiseI(vStuck * 1.7 + 5.0) - 0.5));
        c = mix(c, vec3(0.93, 0.98, 1.0), 0.38 * vein);
        vec3 cell = floor(vStuck * 5.0);
        c += step(0.93, hashI(cell)) * smoothstep(0.5, 0.1, length(fract(vStuck * 5.0) - 0.5)) * max(0.0, sin(time * 5.0 + hashI(cell + 7.0) * 40.0)) * 0.9;
        // White where it is only just growing.
        c = mix(c, vec3(1.0), smoothstep(0.12, 0.0, edge) * step(front, 1.5));
        gl_FragColor = vec4(c, seen * clamp(0.62 + 0.38 * rim + 0.25 * vein + 0.12 * light, 0.0, 1.0));
        #include <colorspace_fragment>
      }`,
    transparent: true, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false,
  });
}

/** Triangles that are put together one by one. */
class Heap {
  at: number[] = [];
  tint: number[] = [];
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color?: THREE.Color, seen = 1) {
    for (const p of [a, b, c]) {
      this.at.push(p.x, p.y, p.z);
      if (color) this.tint.push(color.r, color.g, color.b, seen);
    }
  }
  /** A crystal that stands on `from` and points along `to`. With `color`, light and shade are painted on. */
  crystal(from: THREE.Vector3, to: THREE.Vector3, long: number, wide: number, sides = 5, color?: THREE.Color, spin = 0) {
    const along = to.clone().normalize();
    const u = new THREE.Vector3(Math.abs(along.y) > 0.9 ? 1 : 0, Math.abs(along.y) > 0.9 ? 0 : 1, 0).cross(along).normalize();
    const v = along.clone().cross(u);
    const ring = (h: number, r: number) => Array.from({ length: sides }, (_, i) => {
      const a = spin + (i / sides) * Math.PI * 2;
      return from.clone().addScaledVector(along, h * long).addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r);
    });
    const [low, high, tip] = [ring(0, wide * 0.75), ring(0.55, wide), from.clone().addScaledVector(along, long)];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const c = color && shaded(color, low[i], low[j], high[j]);
      this.tri(low[i], low[j], high[j], c);
      this.tri(low[i], high[j], high[i], c);
      this.tri(high[i], high[j], tip, color && shaded(color, high[i], high[j], tip));
    }
  }
  /** For paint that needs no light. */
  flat() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.tint, 4));
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, forceSinglePass: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  }
  /** Of see-through ice that grows from its foot to `high`. */
  ice(high: number, fine = 1) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(this.at.length), 3));
    geo.setAttribute('stuck', new THREE.Float32BufferAttribute(this.at.map((x) => x * fine), 3));
    geo.setAttribute('grows', new THREE.Float32BufferAttribute(this.at.filter((_, i) => i % 3 === 1).map((y) => y / high), 1));
    return new THREE.Mesh(geo, icy());
  }
}
const SUN = new THREE.Vector3(-0.4, 0.8, 0.45).normalize();
const [DEEP, BRIGHT] = [new THREE.Color(0x4f9bea), new THREE.Color(0xffffff)];
function shaded(color: THREE.Color, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) {
  const light = b.clone().sub(a).cross(c.clone().sub(a)).normalize().dot(SUN);
  return light > 0 ? color.clone().lerp(BRIGHT, light * 0.7) : color.clone().lerp(DEEP, -light * 0.7);
}

/** Frost on the ground: a pale sheet with ferns of ice on it, and small crystals that stand up. As wide as 1. `tall` is how high they are in that measure. */
function rimeMesh(seed: number, arms: number, tall: number) {
  const [heap, roll] = [new Heap(), dice(seed)];
  const o = (a: number, r: number, y: number) => new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
  const [sheet, fern] = [new THREE.Color(0xbfe6ff), new THREE.Color(0xffffff)];
  const N = 44;
  const rim = Array.from({ length: N }, (_, i) => 0.8 + 0.2 * roll() * (i % 2 ? 1 : 0.55));
  for (let i = 0; i < N; i++) {
    const [a, b] = [(i / N) * Math.PI * 2, ((i + 1) / N) * Math.PI * 2];
    const c = sheet.clone().lerp(DEEP, 0.28 * roll());
    heap.tri(o(0, 0, 0), o(a, rim[i] * 0.6, 0), o(b, rim[(i + 1) % N] * 0.6, 0), c, 0.72);
    heap.tri(o(a, rim[i] * 0.6, 0), o(a, rim[i], 0), o(b, rim[(i + 1) % N], 0), c, 0.5);
    heap.tri(o(a, rim[i] * 0.6, 0), o(b, rim[(i + 1) % N], 0), o(b, rim[(i + 1) % N] * 0.6, 0), c, 0.5);
  }
  /** A thin sliver from one place to another. */
  const sliver = (from: THREE.Vector3, to: THREE.Vector3, wide: number, seen: number) => {
    const side = to.clone().sub(from).cross(new THREE.Vector3(0, 1, 0)).normalize().multiplyScalar(wide);
    const mid = from.clone().lerp(to, 0.25);
    heap.tri(from, mid.clone().add(side), to, fern, seen);
    heap.tri(from, to, mid.clone().sub(side), fern, seen);
  };
  for (let i = 0; i < arms; i++) {
    const a = ((i + 0.3 * roll()) / arms) * Math.PI * 2;
    const far = 0.72 + 0.3 * roll();
    sliver(o(a, 0.02, 0.006), o(a, far, 0.006), 0.016, 0.95);
    for (let k = 1; k < 7; k++) {
      const r = (k / 7) * far;
      const long = 0.3 * (1 - k / 8) * (0.7 + 0.5 * roll()) * (k < 2 ? 0.5 : 1);
      for (const s of [-1, 1]) {
        const from = o(a, r, 0.008);
        sliver(from, from.clone().add(o(a + s * 0.95, long, 0)), 0.009, 0.85);
      }
    }
  }
  const stands = Math.round(arms * 3.5);
  for (let i = 0; i < stands; i++) {
    const [a, r] = [i * 2.4, 0.95 * Math.sqrt((i + 0.6) / stands)];
    const long = tall * (0.35 + 0.65 * roll()) * (0.55 + 0.45 * r);
    heap.crystal(o(a, r * (0.85 + 0.12 * roll()), -0.01), o(a, 0.25 + 0.5 * roll(), 1), long, long * 0.2, 4, new THREE.Color(0xa8dcff), roll() * 3);
  }
  return heap.flat();
}

// ---------------------------------------------------------------- Q: rime

let patch: THREE.BufferGeometry | null = null;
/** A small sheet of it for under someone's feet, 1 wide. The shape is everyone's, the paint its own. */
export function rimePatch() {
  const m = patch ? new THREE.Mesh(patch, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, forceSinglePass: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })) : rimeMesh(91, 8, 0.38);
  patch = m.geometry;
  m.userData.kept = 'shape';
  return m;
}

/** Rime bursts over the ground. With `follows` it creeps after someone, and it shrinks for as many `seconds` as they are slow. */
export function rime(radius: number, seconds: number, follows: (() => { x: number; z: number } | null) | null = null): Act {
  const root = new THREE.Group();
  const small = radius < 3;
  const sheet = rimeMesh(small ? 91 : 37, small ? 8 : 13, small ? 0.38 : 0.2);
  const dust = flakes(small ? 60 : 260);
  root.add(sheet, dust.mesh);
  sheet.position.y = 0.2;
  const [last, base] = [new THREE.Vector3(), new THREE.Vector3()];
  let [placed, burst] = [false, false];
  return { root, life: seconds + 0.35, move: (age, dt) => {
    const at = follows?.() ?? null;
    if (at) {
      last.set(at.x, 0, at.z);
      if (!placed) base.copy(last);
      placed = true;
    }
    if (placed) sheet.position.set(last.x, 0.2, last.z);
    const open = 1 - (1 - clamp(age / 0.22, 0, 1)) ** 3;
    const left = 1 - clamp((age - 0.22) / (seconds - 0.22), 0, 1);
    const wide = radius * open * (follows ? 0.16 + 0.84 * left : 1);
    const gone = 1 - smoothstep(age, seconds - (follows ? 0.05 : 0.5), seconds + 0.35);
    sheet.scale.set(wide, radius * Math.min(1, 0.4 + 0.6 * left) * open, wide);
    sheet.material.opacity = gone;
    if (!burst) {
      burst = true;
      for (let i = 0; i < (small ? 26 : 90); i++) {
        const [a, r, up] = [round(), radius * (0.3 + 0.8 * Math.random()), (small ? 1 : 1.6) + 1.8 * Math.random()];
        const [x, z] = [sheet.position.x, sheet.position.z];
        dust.send((k, out) => { const o = 1 - (1 - k) ** 2; out.set(x + Math.cos(a) * r * o, 0.25 + up * 4 * k * (1 - k), z + Math.sin(a) * r * o); }, 0.45 + 0.4 * Math.random(), 0.08 + 0.1 * Math.random(), pick(ICE));
      }
    }
    if (follows && gone > 0.5 && dt > 0) for (let n = dust.take('rises', 60, dt); n > 0; n--) {
      const [a, r, up] = [round(), wide * Math.sqrt(Math.random()), 0.7 + 1.3 * Math.random()];
      const [x, z] = [last.x + Math.cos(a) * r, last.z + Math.sin(a) * r];
      dust.send((k, out) => out.set(x + 0.3 * Math.sin(k * 5 + a), 0.2 + up * k, z + 0.3 * Math.cos(k * 5 + a)), 0.6 + 0.5 * Math.random(), 0.05 + 0.06 * Math.random(), pick(SNOW));
    }
    dust.move(dt);
  } };
}

// ---------------------------------------------------------------- W: the frost block

/** When the head of her staff bursts, and when the block pops up. */
export const [BURSTS, POPS] = [0.14, 0.2];

/** Ice bursts in a star from the head of the staff, and a block shoots up round someone's legs. It melts for as long as it `holds`. `wide` and `high` are how big the block is. */
export function icebound(from: () => THREE.Vector3 | null, to: () => { x: number; z: number } | null, seconds: number, wide: number, high: number, flat: () => boolean = () => true): Act {
  const root = new THREE.Group();
  const roll = dice(53);
  const heap = new Heap();
  const N = 9;
  const rings = [[0, 1.16], [0.3, 1.24], [0.66, 1.08], [0.93, 0.9]].map(([h, r]) => Array.from({ length: N }, (_, i) => {
    const a = ((i + 0.5 * roll()) / N) * Math.PI * 2;
    const out = wide * r * (0.88 + 0.24 * roll());
    return new THREE.Vector3(Math.cos(a) * out, high * h * (h ? 0.86 + 0.24 * roll() : 1), Math.sin(a) * out);
  }));
  for (let k = 1; k < rings.length; k++) for (let i = 0; i < N; i++) {
    const [a, b, c, d] = [rings[k - 1][i], rings[k - 1][(i + 1) % N], rings[k][(i + 1) % N], rings[k][i]];
    if (i % 2) { heap.tri(a, c, b); heap.tri(a, d, c); } else { heap.tri(a, d, b); heap.tri(b, d, c); }
  }
  const [top, crest] = [rings[rings.length - 1], new THREE.Vector3(0, high * 0.84, 0)];
  for (let i = 0; i < N; i++) heap.tri(top[i], crest, top[(i + 1) % N]);
  for (let i = 0; i < 13; i++) {
    const a = (i / 13) * Math.PI * 2 + 0.3 * roll();
    const long = high * (i % 3 ? 0.42 + 0.3 * roll() : 0.85 + 0.3 * roll());
    heap.crystal(new THREE.Vector3(Math.cos(a) * wide * 0.98, -0.1, Math.sin(a) * wide * 0.98), new THREE.Vector3(Math.cos(a) * 0.42, 1, Math.sin(a) * 0.42), long, long * 0.17, 5, undefined, roll() * 3);
  }
  const block = heap.ice(high * 1.15, 1.1);
  const pool = rimeMesh(17, 9, 0.12);
  pool.position.y = 0.19;
  const [star, drops] = [new Swarm(150, true, new THREE.OctahedronGeometry(1, 0).scale(0.35, 2.2, 0.35)), flakes(240)];
  star.carried = true;
  const held = new THREE.Group();
  held.add(block, pool);
  root.add(held, star.mesh, drops.mesh);
  const meets = POPS;
  let [placed, struck, shone] = [false, false, false];
  const { front, melt, seen, time } = block.material.uniforms;
  return { root, life: meets + seconds + 0.5, move: (age, dt) => {
    const at = to();
    if (at) { held.position.set(at.x, 0, at.z); placed = true; }
    held.visible = placed && age > meets && flat();
    const head = !shone && age >= BURSTS ? from() : null;
    if (head) {
      shone = true;
      // Rays to all sides, and a little dust that sinks between them.
      const c = head.clone();
      for (let i = 0; i < 64; i++) {
        const y = 1 - (2 * (i + 0.5)) / 64;
        const [a, flat, far] = [i * 2.4, Math.sqrt(1 - y * y), (i % 4 ? 1.2 : 2.3) * (0.8 + 0.4 * Math.random())];
        const go = new THREE.Vector3(Math.cos(a) * flat, y, Math.sin(a) * flat).multiplyScalar(far);
        star.send((k, out) => out.copy(c).addScaledVector(go, 0.12 + 0.88 * (1 - (1 - k) ** 3)), 0.26 + 0.16 * Math.random(), i % 4 ? 0.14 : 0.21, pick(ICE));
      }
      for (let i = 0; i < 36; i++) {
        const go = new THREE.Vector3(near(1.3), near(1.3), near(1.3));
        drops.send((k, out) => { out.copy(c).addScaledVector(go, 1 - (1 - k) ** 2); out.y -= 0.9 * k * k; }, 0.45 + 0.4 * Math.random(), 0.05 + 0.06 * Math.random(), pick(SNOW));
      }
    }
    const t = age - meets;
    const melts = clamp((t - 0.3) / (seconds - 0.2), 0, 1);
    // Up in a moment, a little too high, and back.
    front.value = 2;
    const pops = t < 0.09 ? 1.16 * (1 - (1 - clamp(t / 0.09, 0, 1)) ** 2) : 1 + 0.16 * (1 - smoothstep(t, 0.09, 0.2));
    // It sinks in and gets thinner, and a pool spreads around it.
    block.scale.set(1 - 0.22 * melts, Math.max(0.001, pops * (1 - 0.68 * melts)), 1 - 0.22 * melts);
    melt.value = 0.42 * smoothstep(melts, 0.55, 1);
    seen.value = 1 - smoothstep(t, seconds, seconds + 0.35);
    time.value = age;
    pool.scale.setScalar(wide * (1.25 + 0.85 * melts) * smoothstep(t, 0, 0.2));
    pool.material.opacity = 0.9 * (1 - smoothstep(t, seconds, seconds + 0.45));
    if (t > 0 && !struck) {
      struck = true;
      for (let i = 0; i < 60; i++) {
        const [a, r, up, x, z] = [round(), wide * (1 + 1.3 * Math.random()), high * (0.4 + 0.9 * Math.random()), held.position.x, held.position.z];
        drops.send((k, out) => { const o = 1 - (1 - k) ** 2; out.set(x + Math.cos(a) * r * o, 0.2 + up * 4 * k * (1 - k), z + Math.sin(a) * r * o); }, 0.4 + 0.3 * Math.random(), 0.08 + 0.1 * Math.random(), pick(ICE));
      }
    }
    if (t > 0.3 && t < seconds && held.visible && dt > 0) for (let n = drops.take('drops', 34, dt); n > 0; n--) {
      const [a, y] = [round(), high * (1 - 0.6 * melts) * (0.4 + 0.5 * Math.random())];
      const [x, z] = [held.position.x + Math.cos(a) * wide * 1.15, held.position.z + Math.sin(a) * wide * 1.15];
      drops.send((k, out) => out.set(x, Math.max(0.12, y * (1 - k * k)), z), 0.35 + 0.25 * Math.random(), 0.06 + 0.05 * Math.random(), pick(ICE));
    }
    star.move(dt);
    drops.move(dt);
  } };
}

// ---------------------------------------------------------------- R: snow

/** Snow falls onto a circle for as many `seconds`, and settles there. */
export function snowfall(radius: number, seconds: number): Act {
  const root = new THREE.Group();
  const FALLS = 1.1;
  const snow = flakes(1100);
  const wind = new Swarm(160, true, new THREE.OctahedronGeometry(1, 0).scale(0.3, 3.4, 0.3));
  wind.carried = true;
  const cover = rimeMesh(71, 17, 0.09);
  cover.position.y = 0.21;
  root.add(cover, snow.mesh, wind.mesh);
  return { root, life: seconds + 0.9, move: (age, dt) => {
    const lies = smoothstep(age, 0.5, 2.2);
    cover.scale.set(radius * (0.35 + 0.63 * lies), radius, radius * (0.35 + 0.63 * lies));
    cover.material.opacity = 0.95 * Math.min(1, age * 1.6) * (1 - smoothstep(age, seconds, seconds + 0.8));
    if (age < seconds - 0.3 && dt > 0) {
      for (let n = snow.take('snow', lerp(260, 640, smoothstep(age, 0, 0.7)), dt); n > 0; n--) {
        const [a, r, high, sway, phase] = [round(), radius * 0.97 * Math.sqrt(Math.random()), 9 + 5 * Math.random(), 0.4 + 0.7 * Math.random(), round()];
        // They swirl a little on their way, and lie still at the end.
        snow.send((k, out) => {
          const f = Math.min(1, k / 0.85);
          const turn = a + 0.55 * f;
          out.set(Math.cos(turn) * r + Math.sin(phase + f * 6) * sway * (1 - f), 0.24 + high * (1 - f), Math.sin(turn) * r + Math.cos(phase + f * 5) * sway * (1 - f));
        }, FALLS * (0.85 + 0.6 * Math.random()), 0.1 + 0.15 * Math.random(), pick(SNOW));
      }
      for (let n = wind.take('wind', 60, dt); n > 0; n--) {
        const [a, r, y, turn] = [round(), radius * (0.45 + 0.5 * Math.random()), 0.6 + 6 * Math.random(), 0.9 + 0.7 * Math.random()];
        wind.send((k, out) => out.set(Math.cos(a + turn * k) * r, y - 1.2 * k + 0.4, Math.sin(a + turn * k) * r), 0.5 + 0.4 * Math.random(), 0.08 + 0.06 * Math.random(), pick(ICE));
      }
    }
    snow.move(dt);
    wind.move(dt);
  } };
}

// ---------------------------------------------------------------- the attack: an icicle

/** An icicle that lies along z, with a rough foot of smaller ones. About as long as 1 and a half. */
export function icicle() {
  const [heap, roll] = [new Heap(), dice(29)];
  const pale = new THREE.Color(0xb4e4ff);
  heap.crystal(new THREE.Vector3(0, 0, -0.4), FORWARD, 1.95, 0.13, 6, pale);
  heap.crystal(new THREE.Vector3(0, 0, 0.1), new THREE.Vector3(0, 0, -1), 0.95, 0.12, 6, pale);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    heap.crystal(new THREE.Vector3(Math.cos(a) * 0.07, Math.sin(a) * 0.07, -0.42 + 0.09 * i), new THREE.Vector3(Math.cos(a) * 0.3, Math.sin(a) * 0.3, 1), 0.5 + 0.35 * roll(), 0.055, 5, new THREE.Color(i % 3 ? 0x8fd2ff : 0xe6f8ff), roll() * 3);
  }
  const mesh = heap.flat();
  mesh.material.depthWrite = true;
  mesh.material.opacity = 0.96;
  return mesh;
}

/** The icicle bursts where it hits. */
export function splinters(at: THREE.Vector3, facing: THREE.Vector3): Act {
  const root = new THREE.Group();
  const bits = new Swarm(80, true, new THREE.OctahedronGeometry(1, 0).scale(0.5, 1.9, 0.5));
  bits.carried = true;
  root.add(bits.mesh);
  for (let i = 0; i < 46; i++) {
    const go = new THREE.Vector3(near(1.6), near(1.3) + 0.5, near(1.6)).addScaledVector(facing, 1.1 * Math.random());
    bits.send((k, out) => { out.copy(at).addScaledVector(go, 1 - (1 - k) ** 2); out.y = Math.max(0.15, out.y - 2.2 * k * k); }, 0.3 + 0.3 * Math.random(), 0.08 + 0.13 * Math.random(), pick(ICE));
  }
  return { root, life: 0.7, move: (_, dt) => bits.move(dt) };
}

// ---------------------------------------------------------------- the queen herself

/** The places of the colors of her ice in the wardens' chart, by the order of PAL in wkit.py: ice and rime, then frost and its darker kind, and the white of her hair. */
const [CLEAR, RIMED, FROSTED, FROSTED_DEEP, SNOWY] = [73, 68, 74, 75, 30];
/** The wardens' paint for her alone: her ice shines at its edges, is deep blue inside, and glints. */
function glacial(base: THREE.Material) {
  const paint = base.clone();
  const time = { value: 0 };
  paint.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    shader.uniforms.time = time;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vStuck;\nvarying vec3 vBroad;').replace('#include <begin_vertex>', `#include <begin_vertex>
        vStuck = position;
        // As if her body were one smooth cone, and each sleeve, which is modeled stretched out to the side, a smooth roll.
        vBroad = abs(position.x) > 0.24 && position.y > 1.25 ? normalize(vec3(0.0, position.y - 1.58, position.z) + 0.0001) : normalize(vec3(position.x, 0.22, position.z));
        #ifdef USE_SKINNING
          vBroad = (skinMatrix * vec4(vBroad, 0.0)).xyz;
        #endif
        vBroad = normalMatrix * vBroad;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float time;\nvarying vec3 vStuck;\nvarying vec3 vBroad;\nfloat hashG(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }')
      .replace('#include <lights_physical_fragment>', `
        float place = floor(vMapUv.x * 32.0) + 32.0 * floor(vMapUv.y * 4.0);
        bool clearIce = place == ${CLEAR}.0 || place == ${RIMED}.0;
        // From far off each splinter of her coat is smaller than a pixel, and thousands of them, each with a light of its own, flickered at every step.
        // So the further away she is, the more they are lit as the one big shape that they make together, and in one color.
        bool frosty = clearIce || place == ${SNOWY}.0 || place == ${FROSTED}.0 || place == ${FROSTED_DEEP}.0;
        float far = frosty ? smoothstep(12.0, 26.0, vViewPosition.z) : 0.0;
        vec3 even = place == ${SNOWY}.0 ? vec3(0.84, 0.92, 0.98) : place == ${CLEAR}.0 ? vec3(0.36, 0.69, 1.0) : place == ${RIMED}.0 ? vec3(0.36, 0.65, 0.97) : vec3(0.6, 0.81, 0.98);
        if (far > 0.0) {
          normal = normalize(mix(normal, normalize(vBroad), 0.88 * far));
        }
        if (place == ${SNOWY}.0) { diffuseColor.rgb *= vec3(0.88, 0.96, 1.08); totalEmissiveRadiance += vec3(0.05, 0.1, 0.16); }
        if (clearIce || place == ${FROSTED}.0 || place == ${FROSTED_DEEP}.0) {
          vec3 eye = normalize(vViewPosition);
          float rim = pow(1.0 - abs(dot(normal, eye)), 2.0);
          vec3 cell = floor(vStuck * 55.0);
          float glint = step(clearIce ? 0.9 : 0.965, hashG(cell)) * max(0.0, sin(time * 3.5 + hashG(cell + 3.0) * 50.0));
          glint *= glint * (1.0 - far);
          if (clearIce) {
            // The same ice as that of her spells: deep blue away from the sun, white at the edges.
            vec3 sun = normalize((viewMatrix * vec4(-0.4, 0.8, 0.45, 0.0)).xyz);
            float light = 0.5 + 0.5 * dot(normal, sun);
            vec3 c = mix(vec3(0.13, 0.4, 0.86), diffuseColor.rgb * vec3(0.8, 0.98, 1.08), light * light);
            c = mix(c, vec3(0.93, 0.99, 1.0), 0.75 * rim + 0.6 * pow(max(dot(reflect(-sun, normal), eye), 0.0), 12.0));
            totalEmissiveRadiance = c * 0.62 + vec3(0.9, 0.97, 1.0) * glint * 0.8;
            diffuseColor.rgb = c * 0.22;
            roughnessFactor = 0.2;
          } else {
            diffuseColor.rgb *= vec3(0.86, 0.95, 1.08);
            totalEmissiveRadiance += vec3(0.8, 0.93, 1.0) * (rim * 0.18 + glint * 0.5) + vec3(0.02, 0.05, 0.09);
          }
        }
        if (far > 0.0) {
          vec3 sun = normalize((viewMatrix * vec4(-0.4, 0.8, 0.45, 0.0)).xyz);
          vec3 own = even * (0.76 + 0.24 * dot(normal, sun));
          totalEmissiveRadiance = mix(totalEmissiveRadiance, own * 0.46, 0.85 * far);
          diffuseColor.rgb = mix(diffuseColor.rgb, own * 0.26, 0.85 * far);
        }
        #include <lights_physical_fragment>`);
  };
  paint.customProgramCacheKey = () => `${base.customProgramCacheKey()} glacial`;
  return { paint, time };
}

/** The attack in isolde.py: from when to when the icicle grows round the head of the staff, and when it leaves. */
const [GROWS, READY] = [0.2, 0.46];

export class Queen {
  readonly paint: THREE.Material;
  private time: { value: number };
  private air = flakes(420, false);
  private spike = icicle();
  private staff: THREE.Object3D;
  /** Which way the staff points from the fist, and how far its foot and its head are from there. */
  private up = new THREE.Vector3();
  private foot = 0;
  private head = 0;
  private since: { slot: string; age: number } | null = null;
  private loosed = false;

  constructor(private body: THREE.Object3D, skin: THREE.SkinnedMesh, base: THREE.Material) {
    const { paint, time } = glacial(base);
    skin.material = this.paint = paint;
    // The shadows of her own splinters on each other flickered as well.
    skin.receiveShadow = false;
    this.time = time;
    this.staff = body.getObjectByName('handslotr')!;
    this.measure(skin);
    this.spike.quaternion.setFromUnitVectors(FORWARD, this.up);
    this.spike.position.copy(this.up).multiplyScalar(this.head * 0.74);
    this.spike.visible = false;
    this.spike.raycast = () => {};
    this.staff.add(this.spike);
    body.add(this.air.mesh);
  }

  private measure(skin: THREE.SkinnedMesh) {
    const { position, skinIndex, uv } = skin.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const bone = skin.skeleton.bones.findIndex((b) => b.name === 'handslotr');
    const place = skin.skeleton.boneInverses[bone].clone().multiply(skin.bindMatrix);
    const all: THREE.Vector3[] = [];
    for (let i = 0; i < position.count; i++) {
      if (skinIndex.getX(i) !== bone) continue;
      const p = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(place);
      all.push(p);
      // The ice is at its head.
      if (Math.floor(uv.getX(i) * 32) + 32 * Math.floor(uv.getY(i) * 4) === CLEAR) this.up.add(p);
    }
    this.up.normalize();
    // Exactly along the shaft, which is one of the axes of the hand.
    const [x, y, z] = this.up.toArray().map(Math.abs);
    this.up.set(x > y && x > z ? Math.sign(this.up.x) : 0, y >= x && y > z ? Math.sign(this.up.y) : 0, z >= x && z >= y ? Math.sign(this.up.z) : 0);
    for (const p of all) { const d = p.dot(this.up); this.foot = Math.min(this.foot, d); this.head = Math.max(this.head, d); }
  }

  /** Where the point of the staff is on the board. */
  tip(out = new THREE.Vector3()) { this.staff.updateWorldMatrix(true, false); return this.staff.localToWorld(out.copy(this.up).multiplyScalar(this.head * 0.92)); }
  /** Where the staff meets the ground. */
  heel(out = new THREE.Vector3()) { this.staff.updateWorldMatrix(true, false); return this.staff.localToWorld(out.copy(this.up).multiplyScalar(this.foot)); }
  hand(side: 'l' | 'r', out = new THREE.Vector3()) { return this.body.getObjectByName(`handslot${side}`)!.getWorldPosition(out); }

  /** The icicle leaves the staff: a copy of it, just as it hangs there now. */
  loose() {
    this.spike.updateWorldMatrix(true, false);
    const mesh = icicle();
    this.spike.getWorldPosition(mesh.position);
    this.spike.getWorldQuaternion(mesh.quaternion);
    mesh.scale.setScalar(this.staff.getWorldScale(scale).x * 0.6);
    this.loosed = true;
    this.spike.visible = false;
    return mesh;
  }

  cast(slot: string) { this.since = { slot, age: 0 }; }
  calm() { this.since = null; this.loosed = false; this.spike.visible = false; this.air.clear(); }

  /** Call each frame after the moves. `clip` is what the upper body does and `at` how far into it she is. */
  move(dt: number, down: boolean, clip: string, at: number) {
    this.time.value += dt;
    this.body.updateWorldMatrix(true, true);
    const unit = this.body.getWorldScale(scale).x;
    const strikes = clip.startsWith('Icicle') && !down;
    if (!strikes || at < GROWS) this.loosed = false;
    const grown = strikes && !this.loosed ? smoothstep(at, GROWS, READY) : 0;
    this.spike.visible = grown > 0 && at < READY + 0.3;
    this.spike.scale.set(0.6 * (0.35 + 0.65 * grown), 0.6 * (0.35 + 0.65 * grown), 0.6 * grown);
    if (grown > 0 && grown < 1) for (let n = this.air.take('gather', 300, dt); n > 0; n--) {
      // They whirl in round the head of the staff and freeze to it.
      const [a, r, h, turn] = [round(), 0.25 + 0.3 * Math.random(), this.head * (0.55 + 0.6 * Math.random()), 3 + 2 * Math.random()];
      this.air.send((k, out) => this.staff.localToWorld(out.copy(this.up).multiplyScalar(h - 0.25 * (1 - k)).add(way.set(this.up.y || this.up.z ? 1 : 0, 0, 0).applyAxisAngle(this.up, a + turn * k).multiplyScalar(r * (1 - k)))), 0.16 + 0.14 * Math.random(), (0.012 + 0.012 * Math.random()) * unit, pick(ICE));
    }
    // Her coat sheds its ice all the time.
    if (!down) for (let n = this.air.take('coat', 34, dt); n > 0; n--) {
      const p = this.body.getObjectByName(pick(SHEDS))!.getWorldPosition(new THREE.Vector3());
      const [a, r, fall] = [round(), (0.1 + 0.16 * Math.random()) * unit, (0.1 + 0.3 * Math.random()) * unit];
      p.y += near(0.14) * unit;
      this.air.send((k, out) => out.set(p.x + Math.cos(a + k * 1.5) * r * (1 + 0.5 * k), Math.max(0.1, p.y - fall * k), p.z + Math.sin(a + k * 1.5) * r * (1 + 0.5 * k)), 0.8 + 0.9 * Math.random(), (0.006 + 0.008 * Math.random()) * unit, pick(SNOW));
    }
    if (this.since) {
      this.since.age += dt;
      const { slot, age } = this.since;
      if (slot === 'r' && age > 0.12 && age < 0.95) for (const side of ['l', 'r'] as const) for (let n = this.air.take(side, 130, dt); n > 0; n--) {
        // Snow whirls out of both hands into the sky.
        const p = this.hand(side, new THREE.Vector3());
        const [a, r, up] = [round(), (0.08 + 0.22 * Math.random()) * unit, (0.7 + 0.9 * Math.random()) * unit];
        this.air.send((k, out) => out.set(p.x + Math.cos(a + 5 * k) * r * k, p.y + up * k, p.z + Math.sin(a + 5 * k) * r * k), 0.4 + 0.35 * Math.random(), (0.01 + 0.014 * Math.random()) * unit, pick(SNOW));
      }
      if (slot === 'e' && age < 0.7) for (let n = this.air.take('palm', 110, dt); n > 0; n--) {
        const [a, r] = [round(), (0.12 + 0.2 * Math.random()) * unit];
        this.air.send((k, out) => { this.hand('l', out); out.x += Math.cos(a + 4 * k) * r * (1 - k); out.z += Math.sin(a + 4 * k) * r * (1 - k); out.y += 0.12 * unit * (1 - k); }, 0.3 + 0.25 * Math.random(), (0.01 + 0.01 * Math.random()) * unit, pick(ICE));
      }
      if (age > 1.5) this.since = null;
    }
    this.air.move(dt);
  }

  dispose() { this.air.dispose(); this.spike.removeFromParent(); this.spike.geometry.dispose(); this.spike.material.dispose(); this.paint.dispose(); }
}
const SHEDS = ['coat', 'coat', 'coat2', 'coat2', 'chest', 'upperarml', 'upperarmr', 'lowerarml', 'hips'];

// ---------------------------------------------------------------- E: armor of frost

type Dir = [number, number, number];
/** Ice that stands out: from which bone, which way (x to their left, y up, z ahead, with the arms held out sideways), how many, how long and how wide, and only on these colors if given. */
interface Spikes { on: string[]; to: Dir; n: number; long: number; wide: number; from?: number[] }
/** What becomes ice: colors of the chart (see PAL in wkit.py), only on these bones if given, and how thick. */
interface Mold { wear: Array<{ colors: number[]; on?: RegExp; thick?: number }>; spikes: Spikes[] }

/** One for each warden whose looks are final. Everyone else gets the usual bubble. */
const MOLDS: Record<string, Mold> = {
  // The stone shoulder and the bracers, a kilt with icicles, and horns of ice.
  torrgar: { wear: [{ colors: [112], thick: 0.02 }, { colors: [16, 17, 13, 12, 27, 28, 18, 19, 40], thick: 0.022 }, { colors: [99, 100], thick: 0.012 }],
    spikes: [{ on: ['upperarml'], to: [0.3, 1, 0], n: 7, long: 0.34, wide: 0.05 }, { on: ['upperarmr'], to: [-0.2, 1, 0], n: 3, long: 0.18, wide: 0.036 }, { on: ['lowerarml', 'lowerarmr'], to: [0, 0.6, 1], n: 5, long: 0.13, wide: 0.026, from: [16, 17, 18, 19] }, { on: ['hips'], to: [0, -1, 0.15], n: 14, long: 0.15, wide: 0.02, from: [99, 100, 26] }] },
  // Iced bone and iron on one shoulder, his fur frozen stiff, tusks and axes with a skin of ice.
  grusk: { wear: [{ colors: [26, 33, 13, 11, 15], thick: 0.02 }, { colors: [19, 20, 18, 22], thick: 0.012 }, { colors: [9, 10, 7], thick: 0.018 }],
    spikes: [{ on: ['upperarml'], to: [0.35, 1, 0], n: 8, long: 0.24, wide: 0.034, from: [26, 13, 19] }, { on: ['chest'], to: [0, 0.7, -0.6], n: 7, long: 0.17, wide: 0.026, from: [9, 10, 7] }, { on: ['axer', 'axel'], to: [0, 0, 1], n: 4, long: 0.12, wide: 0.02 }, { on: ['jaw'], to: [0, 1, 0.4], n: 4, long: 0.1, wide: 0.018, from: [33, 26] }, { on: ['hips'], to: [0, -1, 0], n: 8, long: 0.12, wide: 0.018, from: [9, 10] }] },
  // Her basalt cools down under ice, and the flames on her head freeze as they burn.
  ignara: { wear: [{ colors: [106, 107], thick: 0.014 }, { colors: [102, 103, 104, 105], on: /head/, thick: 0.02 }],
    spikes: [{ on: ['head'], to: [0, 1, -0.35], n: 11, long: 0.26, wide: 0.034, from: [102, 103, 104] }, { on: ['upperarml'], to: [0.4, 1, 0], n: 4, long: 0.18, wide: 0.032 }, { on: ['upperarmr'], to: [-0.4, 1, 0], n: 4, long: 0.18, wide: 0.032 }, { on: ['chest'], to: [0, 0.4, 1], n: 5, long: 0.1, wide: 0.03, from: [106, 107] }] },
  // A frozen hat with icicles along its brim, a stiff collar and shoulders, and a robe hung with ice.
  morwen: { wear: [{ colors: [49, 48, 96, 95], on: /head/, thick: 0.014 }, { colors: [100, 99, 96, 98], thick: 0.014 }, { colors: [48], on: /upperarm|lowerarm|chest/, thick: 0.016 }],
    spikes: [{ on: ['head'], to: [0, -1, 0], n: 16, long: 0.17, wide: 0.018, from: [49, 48] }, { on: ['chest'], to: [0, 1, -0.4], n: 7, long: 0.22, wide: 0.026 }, { on: ['upperarml'], to: [0.5, 1, 0], n: 4, long: 0.17, wide: 0.028 }, { on: ['upperarmr'], to: [-0.5, 1, 0], n: 4, long: 0.17, wide: 0.028 }, { on: ['hips'], to: [0, -1, 0.2], n: 12, long: 0.15, wide: 0.02 }] },
  // Bark under ice that sprouts like leaves, and flowers full of hoarfrost.
  ellewyn: { wear: [{ colors: [115, 116], thick: 0.016 }, { colors: [123, 124], on: /head/, thick: 0.012 }, { colors: [84, 85], thick: 0.01 }],
    spikes: [{ on: ['head'], to: [0, 1, -0.1], n: 12, long: 0.16, wide: 0.034, from: [123, 124, 84, 85] }, { on: ['lowerarml'], to: [0.5, 1, -0.4], n: 6, long: 0.16, wide: 0.03, from: [115, 116] }, { on: ['lowerarmr'], to: [-0.5, 1, -0.4], n: 6, long: 0.16, wide: 0.03, from: [115, 116] }, { on: ['hips'], to: [0, -0.8, 0.5], n: 9, long: 0.18, wide: 0.036, from: [115, 116] }, { on: ['chest'], to: [0, 1, 0.2], n: 6, long: 0.12, wide: 0.026, from: [115, 116] }] },
  // The folds of her dress and the gold on her, and feathers of ice along both wings.
  caelia: { wear: [{ colors: [30], on: /chest|spine|wing/, thick: 0.012 }, { colors: [127, 98, 16], thick: 0.014 }],
    spikes: [{ on: ['wingcl', 'wingbl', 'wingal'], to: [0.5, 1, 0], n: 7, long: 0.2, wide: 0.03 }, { on: ['wingcr', 'wingbr', 'wingar'], to: [-0.5, 1, 0], n: 7, long: 0.2, wide: 0.03 }, { on: ['chest'], to: [0, 0.3, 1], n: 6, long: 0.08, wide: 0.03, from: [30, 127] }, { on: ['lance'], to: [0, 0.4, 1], n: 6, long: 0.1, wide: 0.018 }] },
  // A torn robe frozen hard, ribs of ice on his chest, and icicles from what is left of his wings.
  sythar: { wear: [{ colors: [95, 71, 96], thick: 0.014 }, { colors: [80, 28], on: /chest|spine|arm/, thick: 0.014 }, { colors: [13, 16, 82], thick: 0.012 }],
    spikes: [{ on: ['wingal', 'wingbl', 'wingcl'], to: [0.2, -1, 0], n: 8, long: 0.24, wide: 0.024 }, { on: ['wingar', 'wingbr', 'wingcr'], to: [-0.2, -1, 0], n: 8, long: 0.24, wide: 0.024 }, { on: ['chest'], to: [0, 0.8, 0.5], n: 8, long: 0.14, wide: 0.024 }, { on: ['hips'], to: [0, -1, 0.2], n: 10, long: 0.16, wide: 0.02 }] },
  // The deer skull and its antlers, hung with icicles, the mantle, and leather bracers.
  lyris: { wear: [{ colors: [26, 33], on: /head/, thick: 0.014 }, { colors: [25, 27, 28, 10], on: /chest|upperarm/, thick: 0.014 }, { colors: [18, 19, 86, 87, 82, 21], thick: 0.012 }],
    spikes: [{ on: ['head'], to: [0, -1, 0], n: 14, long: 0.13, wide: 0.014, from: [26, 33] }, { on: ['head'], to: [0, 1, 0], n: 8, long: 0.13, wide: 0.018, from: [26, 33] }, { on: ['upperarml'], to: [0.5, 1, 0], n: 4, long: 0.16, wide: 0.028 }, { on: ['upperarmr'], to: [-0.5, 1, 0], n: 4, long: 0.16, wide: 0.028 }, { on: ['lowerarml', 'lowerarmr'], to: [0, 1, 0.3], n: 4, long: 0.1, wide: 0.02, from: [18, 19] }] },
  // Goggles, brass and buckles in ice, a frozen duffle bag, and a row of spikes over his head.
  pim: { wear: [{ colors: [61, 11, 13, 16, 17, 82], thick: 0.014 }, { colors: [20, 19, 80, 21], on: /chest|spine|duffle|hips|head/, thick: 0.012 }, { colors: [22, 63], thick: 0.012 }],
    spikes: [{ on: ['head'], to: [0, 1, 0.3], n: 6, long: 0.12, wide: 0.022, from: [19, 16, 61] }, { on: ['duffle'], to: [0, 1, -0.6], n: 8, long: 0.15, wide: 0.026 }, { on: ['upperarml'], to: [0.4, 1, 0], n: 3, long: 0.11, wide: 0.022 }, { on: ['upperarmr'], to: [-0.4, 1, 0], n: 3, long: 0.11, wide: 0.022 }] },
  // Plate over plate: all of his golden armor again in ice, a crown on each shoulder and a rim of points round the shield.
  edric: { wear: [{ colors: [16, 127, 17, 97], thick: 0.014 }, { colors: [54], on: /head|shield|arm|leg|chest|foot/, thick: 0.012 }, { colors: [12], thick: 0.012 }],
    spikes: [{ on: ['upperarml'], to: [0.6, 1, 0], n: 7, long: 0.2, wide: 0.032, from: [16, 127] }, { on: ['upperarmr'], to: [-0.6, 1, 0], n: 7, long: 0.2, wide: 0.032, from: [16, 127] }, { on: ['shield'], to: [0, 0.4, 1], n: 11, long: 0.13, wide: 0.028 }, { on: ['head'], to: [0, 1, 0], n: 5, long: 0.14, wide: 0.024, from: [16, 127] }, { on: ['maul'], to: [0, 1, 0], n: 5, long: 0.12, wide: 0.024 }] },
  // The iron shoulder and shackle, rope and leather, and an icicle beard round the mouth in his belly.
  hookmaw: { wear: [{ colors: [13, 14, 12, 11, 18, 19, 38], thick: 0.02 }, { colors: [26, 33], thick: 0.014 }, { colors: [24, 22], thick: 0.012 }],
    spikes: [{ on: ['upperarmr'], to: [-0.4, 1, 0], n: 8, long: 0.28, wide: 0.042, from: [13, 12, 14, 26] }, { on: ['lowerarml'], to: [0.2, 1, 0.3], n: 7, long: 0.16, wide: 0.028, from: [13, 18] }, { on: ['lipl', 'lipr'], to: [0, -0.5, 1], n: 7, long: 0.13, wide: 0.02 }, { on: ['hips'], to: [0, -1, 0.3], n: 10, long: 0.17, wide: 0.022, from: [38, 24, 19, 71] }, { on: ['chest'], to: [0, 1, -0.7], n: 6, long: 0.18, wide: 0.034 }] },
};
/** Everyone whose own armor turns to frost. */
export const MOLDED = Object.keys(MOLDS);
/** Whether frost takes the shape of this warden's own armor. */
export const molds = (warden: string) => warden in MOLDS;

const cast = new WeakMap<THREE.BufferGeometry['attributes'], THREE.BufferGeometry>();
/** The armor of a warden once more, a little bigger and rough, with crystals on it. It bends with the same bones. */
function mold(skin: THREE.SkinnedMesh, { wear, spikes }: Mold): THREE.BufferGeometry {
  const known = cast.get(skin.geometry.attributes);
  if (known) return known;
  const { position, normal, uv, skinIndex, skinWeight } = skin.geometry.attributes as Record<string, THREE.BufferAttribute>;
  const { index } = skin.geometry;
  const { bones, boneInverses } = skin.skeleton;
  /** The shape is stored in a measure of its own. */
  const unit = 1 / boneInverses[0].clone().multiply(skin.bindMatrix).getMaxScaleOnAxis();
  const count: number = skin.geometry.userData.shown ?? index?.count ?? position.count;
  const point = (v: number) => new THREE.Vector3().fromBufferAttribute(position, v);
  let [low, high] = [Infinity, -Infinity];
  interface Face { v: number[]; mid: THREE.Vector3; out: THREE.Vector3; color: number; bone: string; thick: number }
  const faces: Face[] = [];
  for (let i = 0; i < count; i += 3) {
    const v = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k));
    let most = 0;
    for (let k = 1; k < 4; k++) if (skinWeight.getComponent(v[0], k) > skinWeight.getComponent(v[0], most)) most = k;
    const bone = bones[skinIndex.getComponent(v[0], most)].name;
    const color = Math.floor(uv.getX(v[0]) * 32) + 32 * Math.floor(uv.getY(v[0]) * 4);
    const [a, b, c] = v.map(point);
    low = Math.min(low, a.y);
    high = Math.max(high, a.y);
    const thick = wear.find((w) => w.colors.includes(color) && (!w.on || w.on.test(bone)))?.thick ?? 0;
    faces.push({ v, color, bone, thick, mid: a.clone().add(b).add(c).divideScalar(3), out: b.clone().sub(a).cross(c.clone().sub(a)) });
  }
  // Corners in the same place move together, or the ice would gape at every edge.
  const places = new Map<string, { out: THREE.Vector3; rough: number }>();
  const key = (v: number) => `${Math.round(position.getX(v) * 4000)} ${Math.round(position.getY(v) * 4000)} ${Math.round(position.getZ(v) * 4000)}`;
  for (const f of faces) if (f.thick) for (const v of f.v) {
    const k = key(v);
    if (!places.has(k)) places.set(k, { out: new THREE.Vector3(), rough: Math.abs(Math.sin(position.getX(v) * 917 + position.getY(v) * 511 + position.getZ(v) * 733)) });
    places.get(k)!.out.add(spot.fromBufferAttribute(normal, v));
  }
  const [at, on, much]: number[][] = [[], [], []];
  const corner = (p: THREE.Vector3, v: number) => {
    at.push(p.x, p.y, p.z);
    for (let k = 0; k < 4; k++) { on.push(skinIndex.getComponent(v, k)); much.push(skinWeight.getComponent(v, k)); }
  };
  for (const f of faces) if (f.thick) for (const v of f.v) {
    const { out, rough } = places.get(key(v))!;
    corner(point(v).addScaledVector(spot.copy(out).normalize(), f.thick * (0.55 + 0.9 * rough) * unit), v);
  }
  const roll = dice(4711);
  for (const s of spikes) for (const bone of s.on) {
    const to = new THREE.Vector3(...s.to).normalize();
    const fit = faces.filter((f) => f.bone === bone && (!s.from || s.from.includes(f.color)) && spot.copy(f.out).normalize().dot(to) > 0.25);
    const chosen: Face[] = [];
    for (let n = 0; n < s.n && fit.length; n++) {
      // Each as far from the others as can be, but it prefers what sticks out that way.
      const best = fit.reduce<{ f: Face; far: number } | null>((b, f) => {
        const far = (chosen.length ? Math.min(...chosen.map((c) => c.mid.distanceTo(f.mid))) : unit) + 0.35 * f.mid.dot(to);
        return !b || far > b.far ? { f, far } : b;
      }, null)!.f;
      if (chosen.includes(best)) break;
      chosen.push(best);
      const heap = new Heap();
      const long = s.long * (0.55 + 0.6 * roll()) * unit;
      const go = to.clone().addScaledVector(best.out.clone().normalize(), 0.45).add(new THREE.Vector3(roll() - 0.5, roll() - 0.5, roll() - 0.5).multiplyScalar(0.35)).normalize();
      heap.crystal(best.mid.clone().addScaledVector(go, -0.12 * long), go, long, s.wide * unit * (0.8 + 0.4 * roll()), 5, undefined, roll() * 3);
      for (let i = 0; i < heap.at.length; i += 3) corner(spot.fromArray(heap.at, i), best.v[0]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(at.length), 3));
  geo.setAttribute('stuck', new THREE.Float32BufferAttribute(at.map((x) => (x / unit) * 3.8), 3));
  geo.setAttribute('grows', new THREE.Float32BufferAttribute(at.filter((_, i) => i % 3 === 1).map((y) => (y - low) / (high - low)), 1));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(on, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(much, 4));
  geo.boundingSphere = new THREE.Sphere();
  cast.set(skin.geometry.attributes, geo);
  return geo;
}

/** Seconds until the armor has closed, and how long it takes to break. */
const [CLOSES, BREAKS] = [0.6, 0.4];
/** Armor of frost climbs up someone from their feet, stays while `holds` says so and then cracks. `size` is how big they are, for what flies off. */
export function frostArmor(warden: string, skin: THREE.SkinnedMesh, seconds: number, shows: () => boolean, holds: () => boolean, size = 3.8, wait = 0.3): Act {
  const root = new THREE.Group();
  const shell = new THREE.SkinnedMesh(mold(skin, MOLDS[warden]), icy());
  shell.bindMode = THREE.DetachedBindMode; // it hangs somewhere else than the bones, and they know where they are on the board
  shell.bind(skin.skeleton, skin.bindMatrix);
  shell.bindMatrixInverse.identity();
  shell.matrixAutoUpdate = false;
  shell.frustumCulled = false;
  shell.raycast = () => {};
  const bits = flakes(320, false);
  root.add(shell, bits.mesh);
  const { front, melt, seen, time } = shell.material.uniforms;
  const { position } = shell.geometry.attributes;
  const some = (out: THREE.Vector3) => shell.getVertexPosition(Math.floor(Math.random() * position.count), out);
  let broke: number | null = null;
  return { root, life: wait + seconds + BREAKS, move: (age, dt) => {
    if (broke === null && age > wait + 0.1 && (age > seconds || !holds())) {
      broke = age;
      // It bursts into splinters.
      if (shows()) for (let i = 0; i < 130; i++) {
        const p = some(new THREE.Vector3());
        const go = new THREE.Vector3(near(0.4), 0.25 * Math.random(), near(0.4)).multiplyScalar(size);
        bits.send((k, out) => { out.copy(p).addScaledVector(go, k); out.y = Math.max(0.1, out.y - 0.8 * size * k * k); }, 0.35 + 0.4 * Math.random(), (0.012 + 0.022 * Math.random()) * size, pick(ICE));
      }
    }
    const t = age - wait;
    shell.visible = t > 0 && shows();
    front.value = t < CLOSES ? lerp(-0.1, 1.15, t / CLOSES) : 2;
    const gone = broke === null ? 0 : (age - broke) / BREAKS;
    melt.value = gone * 0.9;
    seen.value = 1 - smoothstep(gone, 0.4, 1);
    time.value = age;
    if (shell.visible && broke === null && dt > 0) for (let n = bits.take('cold', t < CLOSES ? 150 : 26, dt); n > 0; n--) {
      const p = some(new THREE.Vector3());
      if (t < CLOSES) p.y = Math.min(p.y, size * 2.1 * (t / CLOSES));
      const [dx, dz, fall] = [near(0.12) * size, near(0.12) * size, (t < CLOSES ? -0.2 : 0.22) * size];
      bits.send((k, out) => out.set(p.x + dx * k, Math.max(0.1, p.y - fall * k), p.z + dz * k), 0.5 + 0.5 * Math.random(), (0.007 + 0.01 * Math.random()) * size, pick(SNOW));
    }
    bits.move(dt);
  } };
}

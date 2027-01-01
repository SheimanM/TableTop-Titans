// Where a blow that takes a moment is about to land: a mark on the ground in the style of the ability, filling up from the one who strikes until it does.

import * as THREE from 'three';
import type { Ability } from '../sim/wardens';
import { NOISE } from './fire';

type Shape = { kind: 'round'; radius: number } | { kind: 'strip'; long: number; wide: number } | { kind: 'wedge'; radius: number; arc: number };
/** How the ground looks: it cracks, burns, crackles, is swept by streaks, or freezes over. */
const [CRACKS, FLAMES, BOLTS, STREAKS, CRYSTALS] = [0, 1, 2, 3, 4];
interface Theme { how: number; dark: number; bright: number }
const STONE: Theme = { how: CRACKS, dark: 0x5a3a1c, bright: 0xffa040 };
const STEEL: Theme = { how: STREAKS, dark: 0x4a3a78, bright: 0xd8c8ff };
const THEMES: Partial<Record<NonNullable<Ability['look']>, Theme>> = {
  quake: STONE,
  roots: { how: CRACKS, dark: 0x2a4a1c, bright: 0x7ae05a },
  wrath: { how: BOLTS, dark: 0x1a3a78, bright: 0xc4ecff },
  dynamite: { how: FLAMES, dark: 0x7a2408, bright: 0xffc04a }, slam: { how: FLAMES, dark: 0x7a1808, bright: 0xffb03a },
  molotov: { how: FLAMES, dark: 0x7a2408, bright: 0xff9a2a }, flask: { how: FLAMES, dark: 0x7a3408, bright: 0xffb84a },
  rend: { how: FLAMES, dark: 0x7a2408, bright: 0xff8a2a }, buckshot: { how: FLAMES, dark: 0x5a3010, bright: 0xffc870 },
  whirlwind: { how: STREAKS, dark: 0x4a3080, bright: 0xe4d4ff },
  thrust: STEEL, combo: STEEL,
  swoop: { how: STREAKS, dark: 0x8a6a20, bright: 0xfff4c0 },
  rime: { how: CRYSTALS, dark: 0x2a6aa8, bright: 0xe4f8ff },
  totem: { how: FLAMES, dark: 0x0c5a40, bright: 0x8affd0 },
  serpent: { how: FLAMES, dark: 0x2c0a58, bright: 0xb45aff },
  feast: { how: FLAMES, dark: 0x4a0410, bright: 0xf02a3a },
};
const PLAIN: Theme = { how: STREAKS, dark: 0x5a4a30, bright: 0xffe0a0 };
export const themeOf = (a: Ability): Theme => THEMES[a.look!] ?? PLAIN;

const VERTEX = /* glsl */`
  varying vec2 at;
  void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAGMENT = /* glsl */`
  uniform vec3 dark, bright, rim;
  uniform vec4 size; // kind, how far, how wide or the arc, and how the ground looks
  uniform float filled, age, shown;
  varying vec2 at;
  ${NOISE}
  // How far the nearest border between two cells is.
  float cells(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    float a = 9.0, b = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y)), o = vec2(hash3(vec3(i + g, 1.7)), hash3(vec3(i + g, 8.3)));
      float d = length(g + o - f);
      if (d < a) { b = a; a = d; } else b = min(b, d);
    }
    return b - a;
  }
  void main() {
    float r = length(at), way = atan(at.x, at.y);
    // How far inside the shape this is, and how far along from the one who strikes, 0 to 1.
    float inside, along;
    if (size.x < 0.5) { inside = size.y - r; along = r / size.y; }
    else if (size.x < 1.5) { inside = min(size.z * 0.5 - abs(at.x), min(at.y, size.y - at.y)); along = at.y / size.y; }
    else { inside = min(size.y - r, (size.z * 0.5 - abs(way)) * r); along = r / size.y; }
    if (inside < 0.0) discard;
    float wild = noise3(vec3(at * 0.55, age * 0.6)) - 0.5;
    float reached = smoothstep(0.03, -0.03, along - filled - 0.12 * wild * (1.0 - filled));
    float front = exp(-pow((along - filled) * 11.0, 2.0)) * step(filled, 0.995);
    float lines = 0.0, body = 0.0;
    if (size.w < 0.5) {
      lines = smoothstep(0.13, 0.02, cells(at * 0.55 + wild * 0.5));
      body = 0.22;
    } else if (size.w < 1.5) {
      float n = noise3(vec3(at * 0.8 - normalize(at + 0.001) * age * 2.4, age * 1.3)) * 0.65 + noise3(vec3(at * 2.1, age * 2.2)) * 0.35;
      lines = smoothstep(0.52, 0.72, n);
      body = 0.3 * smoothstep(0.3, 0.6, n) + 0.08;
    } else if (size.w < 2.5) {
      float jump = floor(age * 14.0);
      for (int k = 0; k < 2; k++) {
        float n = noise3(vec3(at * (0.38 + 0.3 * float(k)), jump * 3.7 + float(k) * 9.0));
        lines = max(lines, smoothstep(0.035, 0.0, abs(n - 0.5)) * (1.0 - 0.35 * float(k)));
      }
      body = 0.18 + 0.08 * hash3(vec3(jump));
    } else if (size.w < 3.5) {
      vec2 q = size.x < 0.5 ? vec2(way * 5.0 + r * 0.55 - age * 7.0, r * 0.5) : vec2(at.x * 2.6, at.y * 0.16 - age * 3.0);
      float n = size.x < 0.5 ? 0.5 + 0.5 * sin(q.x) * cos(q.y + wild * 3.0) : noise3(vec3(q, 2.0));
      lines = smoothstep(0.66, 0.95, n);
      body = 0.16;
    } else {
      float a = cells(at * 0.8), b = cells(at * 2.1 + 7.0);
      lines = max(smoothstep(0.1, 0.02, a), 0.55 * smoothstep(0.09, 0.02, b));
      body = 0.26;
    }
    float edge = smoothstep(0.34, 0.22, inside) * smoothstep(0.0, 0.05, inside);
    vec3 tint = mix(dark, bright, clamp(lines + front, 0.0, 1.0));
    float much = reached * (body + 0.75 * lines) + 0.6 * front + (1.0 - reached) * 0.1;
    gl_FragColor = vec4(mix(tint, rim, edge), clamp(max(much, 0.85 * edge), 0.0, 0.95) * shown);
    #include <colorspace_fragment>
  }`;

/** The mark itself. It lies flat, and +z points ahead of whoever strikes. */
export class Warning {
  readonly root: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  /** `rim` is the color of its edge: red for whoever it is about to hurt. */
  constructor(shape: Shape, { how, dark, bright }: Theme, rim: number) {
    const [w, from, to] = shape.kind === 'strip' ? [shape.wide, 0, shape.long] : [shape.radius * 2, -shape.radius, shape.radius];
    const size = shape.kind === 'round' ? [0, shape.radius, 0] : shape.kind === 'strip' ? [1, shape.long, shape.wide] : [2, shape.radius, shape.arc];
    this.root = new THREE.Mesh(new THREE.PlaneGeometry(w, to - from).rotateX(-Math.PI / 2).translate(0, 0, (from + to) / 2), new THREE.ShaderMaterial({
      transparent: true, forceSinglePass: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: VERTEX, fragmentShader: FRAGMENT,
      uniforms: { dark: { value: new THREE.Color(dark) }, bright: { value: new THREE.Color(bright) }, rim: { value: new THREE.Color(rim) }, size: { value: new THREE.Vector4(...size as [number, number, number], how) }, filled: { value: 0 }, age: { value: 0 }, shown: { value: 1 } },
    }));
    this.root.position.y = 0.16;
    this.root.raycast = () => {};
  }

  /** `t` is how much of the wait is over, 0 to 1. */
  show(t: number, age: number, shown = 1) {
    const { filled, age: at, shown: much } = this.root.material.uniforms;
    filled.value = Math.min(1, 0.06 + 0.94 * t);
    at.value = age;
    much.value = shown * Math.min(1, age * 10);
  }
}

/** The shape on the ground that an ability strikes all at once, or null for what flies there or is aimed at one. */
export function groundOf(a: Ability): Shape | null {
  const s = a.shape;
  if (s?.kind === 'nova') return { kind: 'round', radius: s.radius };
  if (s?.kind === 'area') return { kind: 'round', radius: s.radius };
  if (s?.kind === 'line') return { kind: 'strip', long: s.range, wide: s.width };
  if (s?.kind === 'arc') return { kind: 'wedge', radius: s.range, arc: s.arc };
  return null;
}

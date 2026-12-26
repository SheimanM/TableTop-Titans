// The heat of a dark orb that warms up to white while a spell is cast, and the big glowing ball it can be wrapped in.
import * as THREE from 'three';
import { Drip, NOISE } from './fire';

/** Seconds to warm up and to cool down, and for the big ball to swell and to fade. */
const [WARMS, COOLS, SWELLS, FADES] = [0.28, 0.75, 0.22, 0.4];
const [COOL, HOT] = [new THREE.Color(0x7a35d8), new THREE.Color(0xffffff)];
const ROUND = new THREE.IcosahedronGeometry(1, 4);

/** A ball of light: `rim` is how bright its edge is, `core` how bright its middle. */
export const light = (color: number, rim: number, core: number) => new THREE.ShaderMaterial({
  uniforms: { color: { value: new THREE.Color(color) }, rim: { value: rim }, core: { value: core }, shown: { value: 0 } },
  vertexShader: 'varying vec3 n; varying vec3 v; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); n = normalMatrix * normal; v = -p.xyz; gl_Position = projectionMatrix * p; }',
  fragmentShader: `uniform vec3 color; uniform float rim, core, shown; varying vec3 n; varying vec3 v;
    void main() {
      float facing = clamp(dot(normalize(n), normalize(v)), 0.0, 1.0);
      float edge = pow(1.0 - facing, 2.2);
      gl_FragColor = vec4(mix(color, vec3(1.0), edge * rim * 0.45), clamp(core * facing * facing + rim * edge, 0.0, 1.0) * shown);
      #include <colorspace_fragment>
    }`,
  transparent: true, depthWrite: false, toneMapped: false,
});

export class HotOrb {
  private ball = new THREE.Mesh(ROUND, new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false }));
  private halo = new THREE.Mesh(ROUND, light(0xf8f2ff, 0, 0.7));
  private shell = new THREE.Mesh(ROUND, light(0xa85cff, 1, 0.5));
  private heat = 0;
  private swell = 0;
  private left = 0;
  private wrapped = false;
  private cools = COOLS;
  private age = 0;

  /** `size` is how far the dark ball reaches from its middle, `wide` how far the big one does. */
  constructor(bone: THREE.Object3D, private size = 0.1, private wide = 0.36) {
    // Drawn over the big ball, so it stays white inside it.
    [this.shell, this.ball, this.halo].forEach((m, i) => { m.renderOrder = i + 1; });
    for (const m of [this.ball, this.halo, this.shell]) {
      m.userData.own = true; // keeps its own paint
      bone.add(m);
    }
    this.show();
  }

  /** Warm up now and stay hot until `until` seconds have passed. `wrap` also makes the big ball, and `cools` is how long it takes to go black again. */
  cast(until: number, wrap = false, cools = COOLS) {
    this.left = until;
    this.cools = cools;
    this.wrapped = wrap;
  }

  /** Cold at once. */
  douse() {
    this.heat = this.swell = this.left = 0;
    this.show();
  }

  move(dt: number) {
    this.age += dt;
    const on = this.left > 0;
    this.left -= dt;
    this.heat = THREE.MathUtils.clamp(this.heat + (on ? dt / WARMS : -dt / this.cools), 0, 1);
    this.swell = THREE.MathUtils.clamp(this.swell + (on && this.wrapped ? dt / SWELLS : -dt / FADES), 0, 1);
    this.show();
  }

  private show() {
    const { heat, swell } = this;
    this.ball.visible = this.halo.visible = heat > 0;
    this.shell.visible = swell > 0;
    this.ball.material.opacity = Math.min(1, heat * 1.6);
    this.ball.material.color.lerpColors(COOL, HOT, heat ** 1.4);
    this.ball.scale.setScalar(this.size * (1 + 0.06 * heat));
    this.halo.scale.setScalar(this.size * (1.2 + 0.55 * heat));
    this.halo.material.uniforms.shown.value = heat * heat;
    // It swells a little past its size and settles, then breathes.
    const s = 1 - (1 - swell) ** 3;
    this.shell.scale.setScalar(Math.max(0.01, this.wide * (0.45 + 0.55 * s) * (1 + 0.03 * Math.sin(this.age * 9))));
    this.shell.material.uniforms.shown.value = s;
  }

  dispose() {
    for (const m of [this.ball, this.halo, this.shell]) m.material.dispose();
  }
}

/** A ball of living shadow around someone: dark at its rim, with purple wisps that drift over it. */
export function veil() {
  const paint = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { age: { value: 0 }, shown: { value: 0 } },
    vertexShader: `varying vec3 way, eye, spot; void main() { spot = position; way = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.0); eye = normalize(-p.xyz); gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform float age, shown; varying vec3 way, eye, spot; ${NOISE}
      void main() {
        float rim = 1.0 - abs(dot(normalize(way), normalize(eye)));
        vec3 p = normalize(spot);
        float a = age * 0.9 + p.y * 1.6;
        p.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz;
        float smoke = noise3(p * 2.6 + vec3(0.0, -age * 0.8, 0.0)) * 0.65 + noise3(p * 6.0 + vec3(0.0, -age * 1.5, 3.0)) * 0.35;
        float wisp = smoothstep(0.06, 0.0, abs(smoke - 0.5));
        vec3 tint = mix(vec3(0.03, 0.008, 0.07), vec3(0.24, 0.07, 0.42), smoothstep(0.35, 0.75, smoke));
        tint = mix(tint, vec3(0.78, 0.45, 1.0), wisp * (0.35 + 0.65 * rim) + 0.55 * smoothstep(0.86, 1.0, rim));
        gl_FragColor = vec4(tint, shown * clamp(0.3 + 0.36 * smoothstep(0.35, 0.65, smoke) + 0.6 * rim * rim + 0.3 * wisp, 0.0, 0.94));
        #include <colorspace_fragment>
      }`,
  });
  const root = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), paint);
  root.raycast = () => {};
  return { root, drip: new Drip(), show(age: number, shown: number, wide: number) { paint.uniforms.age.value = age; paint.uniforms.shown.value = shown; root.scale.set(3.3 * wide, 4.1 * wide, 3.3 * wide); } };
}

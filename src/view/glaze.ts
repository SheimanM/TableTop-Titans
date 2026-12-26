// A thin layer of light over some of the colors of a model. It bends with the body because it hangs on the same bones.
import * as THREE from 'three';
import { dropBorrowed } from './skin';

/** One triangle: the number of its color on the chart in assets/wardens.png, its bone, and its middle as built, in the model's own size, with the feet at 0. */
export interface Tile { color: number; bone: string; mid: THREE.Vector3 }

const seen = new WeakMap<THREE.BufferGeometry, { tiles: Array<Tile & { corners: number[] }>; unit: number }>();
/** Every triangle, looked at once for each model. It also writes down where each corner was built, as `home`. */
function look(skin: THREE.SkinnedMesh) {
  const geo = skin.geometry;
  const old = seen.get(geo);
  if (old) return old;
  const { position, uv, skinIndex, skinWeight } = geo.attributes;
  const { bones, boneInverses } = skin.skeleton;
  const place = boneInverses[bones.findIndex((b) => b.name === 'head')].clone().multiply(skin.bindMatrix);
  const homes = Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(place));
  const floor = homes.reduce((low, p) => Math.min(low, p.y), 0);
  const flat = new Float32Array(position.count * 3);
  homes.forEach((p, i) => { p.y -= floor; p.toArray(flat, i * 3); });
  geo.setAttribute('home', new THREE.BufferAttribute(flat, 3));
  const main = (i: number) => {
    let best = 0;
    for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
    return bones[skinIndex.getComponent(i, best)].name;
  };
  const tiles: Array<Tile & { corners: number[] }> = [];
  for (let t = 0; t < (geo.index?.count ?? position.count); t += 3) {
    const corners = [0, 1, 2].map((k) => geo.index ? geo.index.getX(t + k) : t + k);
    const mid = new THREE.Vector3();
    for (const c of corners) mid.addScaledVector(homes[c], 1 / 3);
    tiles.push({ corners, mid, bone: main(corners[0]), color: Math.floor(uv.getX(corners[0]) * 32) + 32 * Math.floor(uv.getY(corners[0]) * 4) });
  }
  // The small copies are stored in another size, so the layer has to know how thick it is there.
  const known = { tiles, unit: new THREE.Vector3().setFromMatrixScale(place).x };
  seen.set(geo, known);
  return known;
}

/** The triangles that `wanted` picks. */
export const tiles = (skin: THREE.SkinnedMesh, wanted: (t: Tile) => boolean): Tile[] => look(skin).tiles.filter(wanted);

const NOISE = `float hashG(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noiseG(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hashG(i), hashG(i + vec3(1, 0, 0)), f.x), mix(hashG(i + vec3(0, 1, 0)), hashG(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hashG(i + vec3(0, 0, 1)), hashG(i + vec3(1, 0, 1)), f.x), mix(hashG(i + vec3(0, 1, 1)), hashG(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }`;

export interface Glaze { mesh: THREE.SkinnedMesh; /** 0 is out. */ lit: { value: number }; /** Seconds, or whatever else drives the pattern. */ age: { value: number }; dispose(): void }
/**
 * The layer over the triangles that `wanted` picks, `thick` above the surface.
 * `code` is GLSL that sets `tint` (a color) and `shown` (0 to 1) from `lit`, `age`, `home` (the place as built), `rim` (1 at the edges) and `noiseG`.
 */
export function glaze(skin: THREE.SkinnedMesh, wanted: (t: Tile) => boolean, code: string, thick = 0.003, adds = false): Glaze {
  const { tiles: all, unit } = look(skin);
  const shape = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(skin.geometry.attributes)) shape.setAttribute(name, a);
  shape.setIndex(all.filter(wanted).flatMap((t) => t.corners));
  const [lit, age] = [{ value: 0 }, { value: 0 }];
  const paint = new THREE.ShaderMaterial({
    uniforms: { lit, age, thick: { value: thick / unit } },
    vertexShader: `attribute vec3 home; uniform float thick; varying vec3 vHome; varying vec3 vN; varying vec3 vV;
      #include <common>
      #include <skinning_pars_vertex>
      void main() {
        vHome = home;
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        transformed += normalize(normal) * thick;
        #include <skinning_vertex>
        #include <project_vertex>
        vN = normalMatrix * objectNormal;
        vV = -mvPosition.xyz;
      }`,
    fragmentShader: `uniform float lit, age; varying vec3 vHome; varying vec3 vN; varying vec3 vV;
      ${NOISE}
      void main() {
        vec3 home = vHome;
        float rim = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        vec3 tint = vec3(1.0);
        float shown = lit;
        ${code}
        if (shown < 0.004) discard;
        gl_FragColor = vec4(tint, clamp(shown, 0.0, 1.0));
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, toneMapped: false, blending: adds ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const mesh = new THREE.SkinnedMesh(shape, paint);
  mesh.position.copy(skin.position);
  mesh.quaternion.copy(skin.quaternion);
  mesh.scale.copy(skin.scale);
  mesh.bind(skin.skeleton, skin.bindMatrix);
  mesh.frustumCulled = false;
  mesh.boundingSphere = skin.boundingSphere; // or three.js goes through every point to find it
  mesh.raycast = () => {};
  mesh.userData.own = true;
  mesh.visible = false;
  skin.parent!.add(mesh);
  return { mesh, lit, age, dispose() { mesh.removeFromParent(); dropBorrowed(shape); paint.dispose(); } };
}

/** A soft round light that always faces the camera, `wide` across, with `rays` running out of it (0 for none). Its `shown` is how bright it is. */
export function flare(color: number, wide: number, rays = 0) {
  const shown = { value: 0 };
  const turn = { value: 0 };
  const paint = new THREE.ShaderMaterial({
    uniforms: { shown, turn, color: { value: new THREE.Color(color) }, wide: { value: wide }, rays: { value: rays } },
    vertexShader: `uniform float wide; varying vec2 p;
      void main() {
        p = position.xy;
        vec4 at = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float s = length(modelMatrix[0].xyz) * wide * 0.5;
        at.xyz *= 1.0 - s * 0.35 / max(s, -at.z);
        at.xy += position.xy * s; // a little towards the camera, or what it sits on would cut it in half
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: `uniform vec3 color; uniform float shown, rays, turn; varying vec2 p;
      void main() {
        float r = length(p);
        float soft = pow(max(0.0, 1.0 - r), 2.0);
        float beam = rays > 0.0 ? pow(abs(cos(atan(p.y, p.x) * rays * 0.5 + turn)), 26.0) * pow(max(0.0, 1.0 - r), 0.9) : 0.0;
        float a = (soft * (rays > 0.0 ? 0.45 : 0.8) + beam * 0.85 * smoothstep(0.1, 0.32, r)) * shown;
        if (a < 0.004) discard;
        gl_FragColor = vec4(mix(color, vec3(1.0), soft * soft * 0.8), a);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), paint);
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.userData.own = true;
  mesh.visible = false;
  return { mesh, turn, show(k: number) { shown.value = k; mesh.visible = k > 0.004; }, dispose() { mesh.removeFromParent(); mesh.geometry.dispose(); paint.dispose(); } };
}

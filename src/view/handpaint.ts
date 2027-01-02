// The hand-painted Warcraft style. A model keeps its place in the old color chart (uv), because many effects look there
// for what is skin, fur or a blade. What is seen comes from a picture of its own (uv1).
import * as THREE from 'three';

const { ShaderChunk } = THREE;
ShaderChunk.map_fragment = `#ifdef PAINTED
  vec3 byHand = texture2D(paintedMap, vPainted).rgb;
  #ifdef PETRIFIED
    // Skin and horns that turn to stone: hideS, hideDS and boneS in the chart.
    float slotP = floor(vMapUv.x * 32.0) + 32.0 * floor(vMapUv.y * 4.0);
    if (slotP > 109.5 && slotP < 112.5) byHand = (0.14 + 1.25 * dot(byHand, vec3(0.3, 0.59, 0.11))) * vec3(0.9, 0.95, 1.04);
  #endif
  diffuseColor.rgb *= byHand;
#else
${ShaderChunk.map_fragment}
#endif`;
ShaderChunk.emissivemap_fragment = `#ifdef PAINTED
  totalEmissiveRadiance *= texture2D(paintedGlow, vPainted).rgb;
#else
${ShaderChunk.emissivemap_fragment}
#endif`;
const DARK = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
DARK.needsUpdate = true;

/** Has this paint show a picture that was painted for one model. `first` is for models that have no place in the chart. */
export function byHand<T extends THREE.MeshStandardMaterial>(m: T, picture: THREE.Texture, glow: THREE.Texture | null, { first = false, stone = false } = {}): T {
  const before = m.onBeforeCompile;
  picture.anisotropy = 4;
  m.roughness = 0.9;
  m.color.setScalar(0.9);
  m.emissive.set(0xffffff);
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer);
    shader.uniforms.paintedMap = { value: picture };
    shader.uniforms.paintedGlow = { value: glow ?? DARK };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${first ? '' : 'attribute vec2 uv1;'}\nvarying vec2 vPainted;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvPainted = ${first ? 'uv' : 'uv1'};`);
    shader.fragmentShader = `#define PAINTED\n${stone ? '#define PETRIFIED\n' : ''}${shader.fragmentShader}`
      .replace('#include <common>', '#include <common>\nvarying vec2 vPainted;\nuniform sampler2D paintedMap, paintedGlow;');
  };
  m.customProgramCacheKey = () => `by hand ${first} ${stone} ${before}`;
  m.userData.repaint = (other: THREE.MeshStandardMaterial) => byHand(other, picture, glow, { first, stone });
  return m;
}
/** Hands the second set of places on to a shape that was cut out of a model. */
export function alsoPainted(from: THREE.BufferGeometry, to: THREE.BufferGeometry, which: ArrayLike<number>) {
  const uv1 = from.attributes.uv1;
  if (!uv1) return;
  const map = new Float32Array(which.length * 2);
  for (let i = 0; i < which.length; i++) { map[i * 2] = uv1.getX(which[i]); map[i * 2 + 1] = uv1.getY(which[i]); }
  to.setAttribute('uv1', new THREE.BufferAttribute(map, 2));
}

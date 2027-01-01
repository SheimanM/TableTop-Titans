// Smooths jagged edges in the finished picture (FXAA). It looks for steps between light and dark and blends along them,
// which costs far less than drawing everything larger.

import * as THREE from 'three';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

/** Most of the picture is even, and there a look at the four neighbors is enough to leave a pixel alone. */
const EVEN = /* glsl */`
  float lightAt(ivec2 to) { return dot(texelFetch(tDiffuse, clamp(ivec2(gl_FragCoord.xy) + to, ivec2(0), textureSize(tDiffuse, 0) - 1), 0).rgb, vec3(0.3, 0.59, 0.11)); }
  void main() {
    vec4 here = texelFetch(tDiffuse, ivec2(gl_FragCoord.xy), 0);
    float m = dot(here.rgb, vec3(0.3, 0.59, 0.11));
    float n = lightAt(ivec2(0, 1)), e = lightAt(ivec2(1, 0)), s = lightAt(ivec2(0, -1)), w = lightAt(ivec2(-1, 0));
    float most = max(m, max(max(n, e), max(s, w))), least = min(m, min(min(n, e), min(s, w)));
    if (most - least < max(0.045, 0.09 * most)) { gl_FragColor = here; return; }
`;
const CODE = FXAAShader.fragmentShader
  .replace(/void main\(\) \{/, EVEN)
  // The graphics card has smoothed the outlines a little already, so blend small details less and keep them crisp.
  .replace('_SubpixelBlending = 1.0', '_SubpixelBlending = 0.6')
  // Look for the end of an edge pixel by pixel. Larger steps jumped over the thin rims of the health bars and left dotted lines in them.
  .replace('EDGE_STEP_COUNT 6', 'EDGE_STEP_COUNT 10')
  .replace('1.0, 1.5, 2.0, 2.0, 2.0, 4.0', '1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0');

export class Smooth {
  private target: THREE.WebGLRenderTarget | null = null;
  private paint = new THREE.ShaderMaterial({ vertexShader: FXAAShader.vertexShader, fragmentShader: CODE, uniforms: THREE.UniformsUtils.clone(FXAAShader.uniforms), depthTest: false, depthWrite: false, toneMapped: false });
  /** Off only to measure what the smoothing costs. */
  shows = true;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private size = new THREE.Vector2();

  constructor() {
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.paint);
    sheet.frustumCulled = false;
    this.scene.add(sheet);
  }

  /** Gives back the room it takes on the card, until the next picture. */
  free() {
    this.target?.dispose();
    this.target = null;
  }

  /** Draws `scene` and smooths it. With `samples` the card also looks at every pixel in that many places, which slow ones can do without. */
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, samples: number) {
    renderer.getDrawingBufferSize(this.size);
    const { x, y } = this.size;
    if (this.target?.samples !== samples || this.target.width !== x || this.target.height !== y) {
      this.target?.dispose();
      // Copying the depth along with the colors is slow on Windows, and nothing needs it.
      this.target = new THREE.WebGLRenderTarget(x, y, { samples, colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8', resolveDepthBuffer: false });
      // Makes three.js finish the colors just as it does for the page, so see-through things blend the same.
      (this.target as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
      this.paint.uniforms.resolution.value.set(1 / x, 1 / y);
      this.paint.uniforms.tDiffuse.value = this.target.texture;
    }
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    if (this.shows) renderer.render(this.scene, this.camera);
  }
}

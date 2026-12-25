// Smooths jagged edges in the finished picture (FXAA). It looks for steps between light and dark and blends along them,
// which costs far less than drawing everything larger.

import * as THREE from 'three';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

const CODE = FXAAShader.fragmentShader
  // The graphics card has smoothed the outlines a little already, so blend small details less and keep them crisp.
  .replace('_SubpixelBlending = 1.0', '_SubpixelBlending = 0.6')
  // Look for the end of an edge pixel by pixel. Larger steps jumped over the thin rims of the health bars and left dotted lines in them.
  .replace('EDGE_STEP_COUNT 6', 'EDGE_STEP_COUNT 10')
  .replace('1.0, 1.5, 2.0, 2.0, 2.0, 4.0', '1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0');

export class Smooth {
  private copy = new THREE.FramebufferTexture(1, 1);
  private paint = new THREE.ShaderMaterial({ vertexShader: FXAAShader.vertexShader, fragmentShader: CODE, uniforms: THREE.UniformsUtils.clone(FXAAShader.uniforms), depthTest: false, depthWrite: false, toneMapped: false });
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private size = new THREE.Vector2();

  constructor() {
    this.copy.minFilter = this.copy.magFilter = THREE.LinearFilter;
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.paint);
    sheet.frustumCulled = false;
    this.scene.add(sheet);
  }

  /** Call right after drawing. */
  apply(renderer: THREE.WebGLRenderer) {
    renderer.getDrawingBufferSize(this.size);
    const { x, y } = this.size;
    if (this.copy.image.width !== x || this.copy.image.height !== y) {
      this.copy.dispose();
      const { minFilter, magFilter } = this.copy;
      this.copy = new THREE.FramebufferTexture(x, y);
      Object.assign(this.copy, { minFilter, magFilter });
      this.paint.uniforms.resolution.value.set(1 / x, 1 / y);
    }
    renderer.copyFramebufferToTexture(this.copy);
    this.paint.uniforms.tDiffuse.value = this.copy;
    renderer.render(this.scene, this.camera);
  }
}

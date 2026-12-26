// Three.js paints all shadows with a single paint. That needs another program for a plain shape, a skin and many copies of a shape,
// so it looks up the right one again each time one kind comes after another, dozens of times per frame. Here every kind has a paint of its own.
import * as THREE from 'three';

const [PLAIN, SKIN, COPIES, TINTED] = [0, 1, 2, 3].map(() => new THREE.MeshDepthMaterial());
const own = new WeakMap<THREE.Object3D, THREE.Material>();

function shadowPaint(o: THREE.Object3D): THREE.Material | undefined {
  if (own.has(o)) return own.get(o);
  if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return undefined;
  // Shapes with holes in their picture get one from three.js.
  const { alphaTest, alphaToCoverage, displacementMap, clipShadows } = o.material;
  if (alphaTest > 0 || alphaToCoverage || displacementMap || clipShadows) return undefined;
  if (o instanceof THREE.SkinnedMesh) return SKIN;
  if (o instanceof THREE.InstancedMesh) return o.instanceColor ? TINTED : COPIES;
  return PLAIN;
}

Object.defineProperty(THREE.Object3D.prototype, 'customDepthMaterial', {
  configurable: true,
  get(this: THREE.Object3D) { return shadowPaint(this); },
  set(this: THREE.Object3D, paint: THREE.Material | undefined) { if (paint) own.set(this, paint); else own.delete(this); },
});

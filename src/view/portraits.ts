// Small pictures of the wardens and mercenaries for the choosing screens, taken from their real models.

import * as THREE from 'three';
import type { WardenId } from '../sim/wardens';
import type { MercKind } from '../sim/balance';
import { mercFigure, wardenFigure } from './models';

const SIZE = 208;
const taken = new Map<WardenId | MercKind, string>();
let studio: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera } | null = null;

export const portrait = (id: WardenId) => picture(id, () => wardenFigure(id));
export const mercPortrait = (id: MercKind) => picture(id, () => mercFigure(id));

function picture(id: WardenId | MercKind, make: () => THREE.Group): string {
  const old = taken.get(id);
  if (old) return old;
  if (!studio) {
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(SIZE, SIZE, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    const scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight(0xfff0d6, 3);
    sun.position.set(-3, 5, 6);
    const back = new THREE.DirectionalLight(0x8ab0ff, 1.6);
    back.position.set(4, 3, -4);
    scene.add(new THREE.HemisphereLight(0xdfeaff, 0x5a4a3c, 1.8), sun, back);
    const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 60);
    studio = { renderer, scene, camera };
  }
  const figure = make();
  // The board's materials turn gray where nobody looks, so the studio uses plain copies. Nothing is carried home here.
  for (const m of [...figure.getObjectsByProperty('isMesh', true)] as THREE.Mesh[]) {
    if (m.name === 'sack' || m.name === 'clicks') m.removeFromParent();
    // The glow of an orb has paint of another kind, which stays as it is.
    else if (m.material instanceof THREE.MeshStandardMaterial) m.material = new THREE.MeshStandardMaterial().copy(m.material);
  }
  // Everyone fills the picture, large or small.
  // Sparks and lights around them don't count, or they would look tiny among them.
  figure.updateMatrixWorld(true); // measured as they stand, and not before their bones are in place
  const box = new THREE.Box3();
  figure.traverse((o) => { if (o instanceof THREE.Mesh && !o.userData.own) box.expandByObject(o); });
  const middle = box.getCenter(new THREE.Vector3());
  const tall = box.max.y - box.min.y;
  // Wide wings may reach out of the picture, so that the one who wears them isn't tiny.
  const size = Math.max(tall, Math.min((box.max.x - box.min.x) * 0.95, tall * 1.15));
  studio.camera.position.copy(middle).add(new THREE.Vector3(-0.55, 0.45, 2.3).multiplyScalar(size));
  studio.camera.lookAt(middle);
  studio.scene.add(figure);
  studio.renderer.render(studio.scene, studio.camera);
  studio.scene.remove(figure);
  figure.traverse((o) => { if (o instanceof THREE.Mesh) o.material.dispose(); });
  const url = studio.renderer.domElement.toDataURL('image/png');
  taken.set(id, url);
  return url;
}

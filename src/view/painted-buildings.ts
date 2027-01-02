// Brings the buildings in the hand-painted style. They are made by convert_b.py from the plain ones.
import * as THREE from 'three';
import LIST from '../assets/painted-buildings.json';
import { asset } from './assets';
import { byHand } from './handpaint';
import { fresh, handmade } from './shapes';

async function picture(name: string) {
  const url = URL.createObjectURL(new Blob([await asset(name)], { type: 'image/webp' }));
  const t = await new THREE.TextureLoader().loadAsync(url);
  URL.revokeObjectURL(url);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

async function bring(name: string) {
  const data = await asset(`${name}.shape`);
  const [points, corners, lit] = new Uint32Array(data, 0, 3);
  const g = new THREE.BufferGeometry();
  let at = 12;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(data, at, points * 3), 3));
  at += points * 12;
  g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Int8Array(data, at, points * 4), 4), 3, 0, true));
  at += points * 4;
  g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(data, at, points * 2), 2, true));
  at += points * 4;
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(data, at, corners), 1));
  const [look, glow] = await Promise.all([picture(`${name}.webp`), lit ? picture(`${name}-glow.webp`) : null]);
  g.userData.kept = true;
  g.userData.byHand = byHand(fresh(), look, glow, { first: true });
  handmade.set(name, g);
}

const coming = new Map<string, Promise<void>>();
/** Has to be done before the first building is put together, or at least for those that are about to be. */
export const loadBuildings = (names: readonly string[] = LIST) => Promise.all(names.map((name) => {
  const now = coming.get(name) ?? bring(name);
  coming.set(name, now);
  // If it didn't come, it can be asked for again.
  now.catch(() => coming.delete(name));
  return now;
}));

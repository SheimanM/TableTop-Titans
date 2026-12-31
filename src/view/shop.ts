// The stall in each fountain where wardens buy items: a merchant behind a counter, under a striped awning.

import * as THREE from 'three';
import { shopOf, type Team } from '../sim/map';
import { GEM_COLOR, TEAM_COLOR, bake, mat, part } from './models';

/** Which way each one looks: into its fountain, and a little towards the camera. */
const LOOKS: Record<Team, number> = { good: Math.PI * 0.3, evil: -Math.PI * 0.06 };

export function shopModel(team: Team): THREE.Group {
  const root = new THREE.Group();
  const evil = team === 'evil';
  const wood = mat(evil ? 0x4d3a30 : 0x8a6440);
  const plank = mat(evil ? 0x64493c : 0xa97c50);
  const cloth = mat(TEAM_COLOR[team]);
  const pale = mat(evil ? 0x2f252c : 0xf2ecdc);
  const steel = mat(0xb9c2cc, { metalness: 0.6, roughness: 0.4 });
  const gold = mat(0xe8b23a, { metalness: 0.5, roughness: 0.4 });
  const light = mat(evil ? 0xff5a3a : 0xffe08a, { emissive: evil ? 0xff3a1a : 0xffc04a, emissiveIntensity: 1 });
  const gem = mat(GEM_COLOR, { emissive: GEM_COLOR, emissiveIntensity: 0.7 });

  // The floor, four posts and the counter.
  part(root, 'box', wood, [5.4, 0.24, 3.8], [0, 0.12, 0]);
  for (const x of [-1, 1]) {
    part(root, 'box', wood, [0.26, 4.5, 0.26], [x * 2.45, 2.3, 1.55]);
    part(root, 'box', wood, [0.26, 5.5, 0.26], [x * 2.45, 2.8, -1.6]);
  }
  part(root, 'box', wood, [4.9, 1.35, 0.9], [0, 0.85, 1.25]);
  part(root, 'box', plank, [5.3, 0.2, 1.3], [0, 1.6, 1.3]);
  for (let i = 0; i < 5; i++) part(root, 'box', plank, [0.82, 1.05, 0.1], [(i - 2) * 0.96, 0.85, 1.74]);
  part(root, 'box', wood, [5, 3.4, 0.16], [0, 1.9, -1.7]);
  // The awning, stripe by stripe, with a fringe along the front.
  for (let i = 0; i < 7; i++) {
    const [x, paint] = [(i - 3) * 0.86, i % 2 ? pale : cloth];
    part(root, 'box', paint, [0.86, 0.14, 4.5], [x, 5.05, 0.2], [0.27, 0, 0]);
    part(root, evil ? 'cone' : 'ball', paint, [0.41, evil ? 0.8 : 0.4, 0.12], [x, 4.28, 2.4], evil ? [Math.PI, 0, 0] : [0, 0, 0]);
  }
  // A sign with a gem on it, high enough to find from afar.
  part(root, 'tube', wood, [0.12, 2.2, 0.12], [0, 6.5, -1.6]);
  part(root, 'tube', gold, [0.95, 0.2, 0.95], [0, 7.6, -1.6], [Math.PI / 2, 0, 0]);
  part(root, 'rock', gem, [0.5, 0.66, 0.32], [0, 7.6, -1.45]);

  // The merchant stands beside the stall, because nobody would see them under the awning.
  const [mx, mz] = [3.7, 1.7];
  const robe = mat(evil ? 0x3a1f33 : 0x3d6a4a);
  part(root, 'body', robe, [0.82, 2.1, 0.7], [mx, 1.9, mz - 0.2]);
  if (evil) {
    // Nothing to be seen under the hood but two eyes.
    part(root, 'cone', robe, [0.72, 1.5, 0.72], [mx, 3.6, mz - 0.25], [0.12, 0, 0]);
    part(root, 'ball', mat(0x0d090c), [0.44, 0.46, 0.4], [mx, 3.25, mz]);
    for (const x of [-1, 1]) part(root, 'ball', light, [0.09, 0.07, 0.06], [mx + x * 0.16, 3.3, mz + 0.38]);
  } else {
    part(root, 'ball', mat(0xe2b48c), [0.5, 0.52, 0.5], [mx, 3.3, mz - 0.1]);
    part(root, 'cone', mat(0xd98a3a), [0.42, 1, 0.34], [mx, 2.8, mz + 0.24], [Math.PI, 0, 0]);
    part(root, 'tube', mat(0x6b4a2c), [0.75, 0.1, 0.75], [mx, 3.62, mz - 0.1]);
    part(root, 'tube', mat(0x6b4a2c), [0.44, 0.5, 0.44], [mx, 3.85, mz - 0.1]);
  }
  for (const x of [-1, 1]) part(root, 'tube', robe, [0.2, 1.25, 0.2], [mx + x * 0.78, 2.15, mz + 0.35], [1, 0, x * 0.35]);

  // What there is to buy: flasks, a shield, a sword on the wall and a pile of gems.
  for (const [x, c] of [[-2, 0xe0506a], [-1.5, 0x5ab4ff]] as const) {
    part(root, 'ball', mat(c, { emissive: c, emissiveIntensity: 0.35, roughness: 0.3 }), [0.24, 0.24, 0.24], [x, 1.94, 1.4]);
    part(root, 'tube', pale, [0.09, 0.26, 0.09], [x, 2.24, 1.4]);
  }
  part(root, 'tube', steel, [0.62, 0.12, 0.62], [1.5, 1.95, 1.15], [1.05, 0, 0]);
  part(root, 'ball', gold, [0.2, 0.2, 0.16], [1.5, 2.02, 1.28]);
  for (const [x, z] of [[2.15, 1.5], [2.35, 1.25], [2.1, 1.12]]) part(root, 'rock', gem, [0.15, 0.2, 0.15], [x, 1.86, z]);
  for (const x of [-1, 1]) {
    part(root, 'box', steel, [0.16, 1.7, 0.06], [x * 1.65, 3, -1.55], [0, 0, x * 0.5]);
    part(root, 'box', gold, [0.62, 0.12, 0.12], [x * 1.98 , 2.36, -1.52], [0, 0, x * 0.5]);
  }
  // Lanterns on the front posts.
  for (const x of [-1, 1]) {
    part(root, 'box', wood, [0.5, 0.1, 0.1], [x * 2.7, 3.75, 1.6]);
    part(root, 'box', light, [0.3, 0.42, 0.3], [x * 2.9, 3.4, 1.6]);
  }
  bake(root);
  const at = shopOf(team);
  root.position.set(at.x, 0.07, at.z);
  root.rotation.y = LOOKS[team];
  return root;
}

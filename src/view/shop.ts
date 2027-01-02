// The stall in each fountain where wardens buy items: a merchant behind a counter, under a striped awning.

import * as THREE from 'three';
import { shopOf, type Team } from '../sim/map';
import { Kit, ball, box, lump, round, slab, softMesh, tube } from './shapes';

/** Which way each one looks: into its fountain, and a little towards the camera. */
const LOOKS: Record<Team, number> = { good: Math.PI * 0.3, evil: -Math.PI * 0.06 };

export function shopModel(team: Team): THREE.Group {
  const root = new THREE.Group();
  const evil = team === 'evil';
  const k = new Kit(team);
  // The floor, four posts and the counter.
  for (let i = 0; i < 6; i++) k.put(box(0.88, 0.26, 3.8, 0.06), i % 2 ? 'wood' : 'woodD', [(i - 2.5) * 0.9, 0.12, 0]);
  for (const x of [-1, 1]) {
    k.put(box(0.32, 4.5, 0.32, 0.07), 'wood', [x * 2.45, 2.3, 1.55]);
    k.put(box(0.32, 5.5, 0.32, 0.07), 'wood', [x * 2.45, 2.8, -1.6]);
    k.put(box(0.44, 0.3, 0.44, 0.07), 'metal', [x * 2.45, 0.4, 1.55]);
  }
  k.put(box(4.9, 1.35, 0.9, 0.08), 'woodD', [0, 0.85, 1.25]);
  k.put(box(5.3, 0.24, 1.3, 0.08), 'wood', [0, 1.6, 1.3]);
  for (let i = 0; i < 5; i++) k.put(box(0.88, 1.1, 0.14, 0.05), i % 2 ? 'woodD' : 'wood', [(i - 2) * 0.96, 0.85, 1.74]);
  for (let i = 0; i < 5; i++) k.put(box(0.96, 3.4, 0.18, 0.05), i % 2 ? 'wood' : 'woodD', [(i - 2) * 0.98, 1.9, -1.7]);
  // The awning, stripe by stripe, with a fringe along the front.
  for (let i = 0; i < 7; i++) {
    const [x, paint] = [(i - 3) * 0.86, i % 2 ? 'cream' as const : 'team' as const];
    k.put(box(0.88, 0.2, 4.5, 0.07), paint, [x, 5.05, 0.2], [0.27, 0, 0]);
    k.put(slab(evil ? [[-0.42, 0], [0.42, 0], [0.06, -0.85]] : [[-0.42, 0], [0.42, 0], [0.42, -0.3], [0.22, -0.55], [-0.22, -0.55], [-0.42, -0.3]], 0.14, 0.04), paint, [x, 4.5, 2.4]);
  }
  for (const [y, z] of [[4.52, 2.34], [5.72, -1.95]]) k.put(box(6.2, 0.2, 0.24, 0.06), 'trim', [0, y, z]);
  // A sign with a gem on it, high enough to find from afar.
  k.put(round([[0.14, 0], [0.12, 2.2]], 7), 'wood', [0, 5.4, -1.6]);
  k.put(round([[0.95, 0], [1.0, 0.05], [1.0, 0.2], [0.84, 0.28]], 14), 'trim', [0, 7.6, -1.75], [Math.PI / 2, 0, 0]);
  k.put(round([[0, -0.7], [0.5, 0.15], [0.34, 0.5], [0, 0.55]], 6), 'gem', [0, 7.6, -1.4], [0, 0, 0], [1, 1, 0.6]);
  if (evil) for (const s of [-1, 1]) k.put(tube([[0, 0, 0], [s * 0.55, 0.1, 0], [s * 0.75, 0.85, 0]], [0.22, 0.18, 0.01], 7), 'bone', [s * 0.85, 7.7, -1.6]);

  // The merchant stands beside the stall, because nobody would see them under the awning. They have the big head of the soldiers.
  k.at(3.75, 0, 1.6, 0.1, () => {
    const [robe, hat] = evil ? ['robe' as const, 'robe' as const] : ['leaf' as const, 'leather' as const];
    k.put(round([[0.82, 0], [0.88, 0.1], [0.66, 0.9], [0.54, 1.45], [0.36, 1.65]], 13), robe);
    k.put(round([[0.68, 0], [0.71, 0.05], [0.68, 0.2]], 13), 'leatherD', [0, 0.8, 0]);
    k.put(box(0.3, 0.24, 0.12, 0.04), 'trim', [0, 0.9, 0.7]);
    for (const s of [-1, 1]) {
      k.put(tube([[s * 0.4, 1.4, 0.05], [s * 0.78, 1.15, 0.25], [s * 0.5, 1.05, 0.72]], [0.22, 0.24, 0.22], 8), robe);
      k.put(ball(0.18, 0.18, 0.18, 8), 'skin', [s * 0.42, 1.06, 0.84]);
    }
    k.put(round([[0.36, 1.5], [0.6, 1.66], [0.68, 2.05], [0.66, 2.4], [0.46, 2.65]], 13, 2.5), evil ? 'black' : 'skin');
    for (const s of [-1, 1]) k.put(ball(0.08, evil ? 0.07 : 0.11, 0.05, 7), evil ? 'light' : 'black', [s * 0.25, 2.16, 0.66]);
    if (evil) k.put(round([[0.74, 1.5], [0.86, 1.9], [0.8, 2.5], [0.42, 2.95], [0, 3.3]], 13), hat, [0, 0, -0.16]);
    else {
      k.put(ball(0.1, 0.12, 0.14, 7), 'skin', [0, 2.02, 0.7]);
      k.put(slab([[-0.52, 0.25], [-0.25, 0.08], [0.25, 0.08], [0.52, 0.25], [0.4, -0.45], [0, -0.75], [-0.4, -0.45]], 0.3, 0.1), 'log', [0, 1.78, 0.6]);
      k.put(round([[1.08, 2.42], [1.12, 2.5], [0.7, 2.6]], 14), hat);
      k.put(round([[0.68, 2.5], [0.6, 3.0], [0.4, 3.12]], 13), hat);
      k.put(round([[0.7, 2.54], [0.72, 2.58], [0.67, 2.74]], 13), 'team');
    }
  });

  // What there is to buy: flasks, a shield, swords on the wall and a pile of gems.
  for (const [x, c] of [[-2, 'potion'], [-1.5, 'gem']] as const) {
    k.put(ball(0.26, 0.26, 0.26, 9), c, [x, 1.96, 1.4]);
    k.put(round([[0.1, 0], [0.1, 0.22], [0.14, 0.26]], 7), 'cream', [x, 2.16, 1.4]);
  }
  k.put(round([[0.62, 0], [0.64, 0.05], [0.5, 0.16]], 12), 'metal', [1.4, 1.95, 1.15], [1.05, 0, 0]);
  k.put(ball(0.2, 0.16, 0.2, 8), 'trim', [1.4, 2.03, 1.29]);
  for (const [x, z] of [[2.15, 1.5], [2.35, 1.25], [2.1, 1.12]]) k.put(lump(0.17, 0.22, 0.17), 'gem', [x, 1.86, z]);
  for (const x of [-1, 1]) {
    k.put(slab([[0, 1.0], [0.12, 0.8], [0.11, -0.8], [-0.11, -0.8], [-0.12, 0.8]], 0.1, 0.03), 'metalL', [x * 1.65, 3, -1.53], [0, 0, x * 0.5]);
    k.put(box(0.62, 0.14, 0.14, 0.04), 'trim', [x * 2.02, 2.3, -1.5], [0, 0, x * 0.5]);
  }
  // Lanterns on the front posts.
  for (const x of [-1, 1]) {
    k.put(box(0.6, 0.12, 0.12, 0.03), 'woodD', [x * 2.7, 3.75, 1.6]);
    k.put(box(0.3, 0.4, 0.3, 0.05), 'light', [x * 2.9, 3.4, 1.6]);
    for (const y of [3.17, 3.63]) k.put(box(0.38, 0.1, 0.38, 0.03), 'metal', [x * 2.9, y, 1.6]);
  }
  root.add(softMesh(k.join(`b-shop-${team}`)));
  const at = shopOf(team);
  root.position.set(at.x, 0.07, at.z);
  root.rotation.y = LOOKS[team];
  return root;
}

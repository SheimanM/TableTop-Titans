// The gold forts: a six-sided palisade with two gates, and a cave with gold in the middle.
// The guardhouse beside the cave is a building, so it is in buildings.ts.

import * as THREE from 'three';
import { FORT, type Fort, type Point } from '../sim/map';
import { Kit, box, lump, round, softMesh, tube } from './shapes';
import { stake } from './buildings';

/** How high the archers stand. */
export const WALKWAY = 4.3;
const STAKE = 5.1;

export function fortModel(f: Fort): THREE.Group {
  const root = new THREE.Group();
  root.position.set(f.x, 0, f.z);
  const evil = f.x > f.z;
  const k = new Kit(evil ? 'evil' : 'neutral');
  const local = (p: Point) => ({ x: p.x - f.x, z: p.z - f.z });
  let n = 0;
  for (const wall of f.walls) {
    const [a, b] = wall.map(local);
    const long = Math.hypot(b.x - a.x, b.z - a.z);
    const turn = -Math.atan2(b.z - a.z, b.x - a.x);
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    // Pointing in, towards the cave.
    const deep = Math.hypot(mid.x, mid.z);
    const [ix, iz] = [-mid.x / deep, -mid.z / deep];
    const count = Math.round(long / 0.95);
    for (let i = 0; i <= count; i++, n++) {
      const t = i / count;
      stake(k, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, 0.5, STAKE + ((n * 7) % 5) * 0.2, n * 0.7, 0, n % 3 ? 'wood' : 'woodD');
    }
    for (const y of [1.3, 3.1]) for (const s of [-1, 1]) k.put(box(long, 0.3, 0.2, 0.07), evil ? 'metal' : 'rope', [mid.x - ix * 0.5 * s, y, mid.z - iz * 0.5 * s], [0, turn, 0]);
  }
  // A platform at the middle of each closed wall, for its archer. Steps lead up to it.
  for (const l of f.lookouts.map(local)) {
    const deep = Math.hypot(l.x, l.z);
    k.at(l.x, 0, l.z, Math.atan2(-l.x / deep, -l.z / deep), () => {
      for (let i = 0; i < 6; i++) k.put(box(0.86, 0.26, 2.6, 0.07), i % 2 ? 'wood' : 'woodD', [(i - 2.5) * 0.9, WALKWAY - 0.13, 0]);
      for (const s of [-2.3, 2.3]) k.put(round([[0.2, 0], [0.2, WALKWAY - 0.1]], 7), 'wood', [s, 0, 1]);
      for (let i = 0; i < 5; i++) k.put(box(1.5, 0.22, 0.46, 0.06), 'wood', [0, WALKWAY - 0.7 - i * 0.8, 1.5 + i * 0.42]);
    });
  }
  // Two tall posts and a beam over each gate, with horns on top and skulls of steel in the middle.
  for (const side of [0, Math.PI]) {
    const a = f.facing + side;
    const out = FORT.radius * Math.cos(Math.PI / 6);
    k.at(Math.cos(a) * out, 0, Math.sin(a) * out, Math.PI / 2 - a, () => {
      const half = FORT.gate / 2;
      for (const s of [-1, 1]) {
        k.put(round([[0.85, 0], [0.72, 0.6], [0.66, 8.2]], 9), 'wood', [s * half, 0, 0]);
        for (const y of [0.5, 5.6, 7.8]) k.put(round([[0.76, 0], [0.84, 0.08], [0.84, 0.4], [0.74, 0.48]], 9), 'metal', [s * half, y, 0]);
        k.put(tube([[0, 0, 0], [s * 0.5, 0.35, 0], [s * 0.75, 1.0, 0], [s * 0.5, 1.9, 0]], [0.42, 0.36, 0.22, 0.01], 8), 'bone', [s * half, 8.2, 0]);
      }
      k.put(box(half * 2, 0.62, 0.6, 0.12), 'wood', [0, 7.35, 0]);
      k.put(box(half * 2, 0.4, 0.44, 0.1), 'woodD', [0, 6.6, 0]);
      for (const x of [-2.4, 0, 2.4]) k.put(box(0.4, 1.3, 0.8, 0.08), 'metal', [x, 7.0, 0]);
    });
  }
  root.add(softMesh(k.join(`b-fort-${Math.round(f.x)}-${Math.round(f.z)}`)), cave(f, evil));
  return root;
}

/** A mound of rock with a timbered mouth, gold inside it and rails coming out. */
function cave(f: Fort, evil: boolean): THREE.Group {
  const g = new THREE.Group();
  // Everything below is built with the mouth towards +z, where the camera is. Beside a gate that looks left or right, it turns halfway there.
  g.rotation.y = Math.abs(Math.cos(f.facing)) > 0.5 ? (Math.cos(f.facing) * Math.PI) / 4 : 0;
  const k = new Kit(evil ? 'evil' : 'neutral');
  const r = FORT.cave;
  k.put(lump(r * 0.86, r * 0.95, r * 0.7), 'stone', [0, r * 0.5, -r * 0.3], [0.2, 0.4, 0]);
  k.put(lump(r * 0.55, r * 0.72, r * 0.6), 'stoneD', [-r * 0.6, r * 0.3, r * 0.05], [0, 1.1, 0.2]);
  k.put(lump(r * 0.55, r * 0.66, r * 0.6), 'stone', [r * 0.6, r * 0.28, r * 0.05], [0.3, 2.3, 0]);
  k.put(lump(r * 0.6, r * 0.42, r * 0.5), 'stoneL', [0, r * 0.98, r * 0.12], [0.5, 0.2, 0.3]);
  k.put(lump(r * 0.4, r * 0.4, r * 0.4), 'stoneD', [-r * 0.45, r * 0.2, -r * 0.75], [1, 0.4, 0]);
  // The mouth: black inside, with gold at the entrance.
  k.put(box(3.4, 3.5, 0.6, 0.02), 'black', [0, 1.75, r * 0.62]);
  for (const s of [-1, 1]) {
    k.put(box(0.6, 4, 0.6, 0.12), 'wood', [s * 1.85, 2, r * 0.72], [0, 0, s * 0.06]);
    k.put(box(0.74, 0.34, 0.74, 0.08), 'metal', [s * 1.78, 3.2, r * 0.72]);
  }
  k.put(box(5, 0.66, 0.7, 0.13), 'wood', [0, 4.05, r * 0.72]);
  for (const [x, y, z, s] of [[-0.9, 0.35, 0.78, 0.6], [0.2, 0.3, 0.76, 0.5], [1, 0.4, 0.78, 0.65], [0.4, 0.9, 0.74, 0.45], [-0.5, 1, 0.74, 0.4]]) k.put(lump(s, s * 1.2, s), 'nugget', [x, y, r * z], [x, y * 3, 0]);
  // Veins on the outside, so it reads as gold from above.
  for (const [x, y, z, s] of [[-2.4, 4.2, 0.9, 0.55], [2.1, 4.6, 0.3, 0.6], [0.3, 6.1, 1, 0.6], [-1.2, 5.6, -1.6, 0.6], [3.6, 2.8, 1.2, 0.5], [-3.9, 2.9, 0.8, 0.55], [1.5, 5.2, -2.2, 0.55], [-3, 2.6, -3.2, 0.5], [2.8, 3.2, -3, 0.5]]) {
    k.put(lump(s * 1.3, s * 1.75, s * 1.3), 'nugget', [x, y, z], [x, y, z]);
  }
  // Rails and a full cart.
  for (const s of [-0.65, 0.65]) k.put(box(0.16, 0.14, 4.6, 0.03), 'metal', [s, 0.2, r * 0.7 + 1.9]);
  for (let i = 0; i < 5; i++) k.put(box(1.9, 0.14, 0.4, 0.04), 'woodD', [0, 0.09, r * 0.7 + i * 0.9]);
  k.put(box(1.5, 0.9, 1.9, 0.1), 'wood', [0, 0.95, r + 1]);
  for (const z of [-0.8, 0.8]) k.put(box(1.62, 0.96, 0.2, 0.05), 'metal', [0, 0.95, r + 1 + z]);
  for (const s of [-1, 1]) for (const z of [-0.55, 0.55]) k.put(round([[0.34, -0.09], [0.34, 0.09]], 9), 'metalD', [s * 0.75, 0.42, r + 1 + z], [0, 0, Math.PI / 2]);
  for (const [x, z] of [[-0.35, 1.5], [0.35, 2], [-0.2, 2.5], [0.3, 1.4]]) k.put(lump(0.45, 0.45, 0.45), 'nugget', [x, 1.5, r - 1 + z], [x, z, 0]);
  g.add(softMesh(k.join(`b-cave-${evil ? 'evil' : 'neutral'}-${Math.round(f.facing * 10)}`)));
  return g;
}

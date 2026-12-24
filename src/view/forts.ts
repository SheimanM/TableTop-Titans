// The gold forts: a six-sided palisade with two gates, and a cave with gold in the middle.
// The guardhouse beside the cave is a building, so it is in models.ts.

import * as THREE from 'three';
import { FORT, type Fort, type Point } from '../sim/map';
import { RES_COLOR, bake, mat, part } from './models';

/** How high the archers stand. */
export const WALKWAY = 4.3;
const STAKE = 4.6;

/** A round shape from one place to another. */
function beam(to: THREE.Group, paint: THREE.Material, thick: number, a: [number, number, number], b: [number, number, number]) {
  const [from, till] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const m = part(to, 'tube', paint, [thick, from.distanceTo(till), thick], [0, 0, 0]);
  m.position.lerpVectors(from, till, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), till.sub(from).normalize());
}

export function fortModel(f: Fort): THREE.Group {
  const root = new THREE.Group();
  root.position.set(f.x, 0, f.z);
  const evil = f.x > f.z;
  const woods = (evil ? [0x5d463c, 0x523d36, 0x6a5044] : [0x8a6440, 0x7b5836, 0x97704a]).map((c) => mat(c));
  const plank = mat(evil ? 0x6f5748 : 0xa9825a);
  const rope = mat(evil ? 0x8a7a6a : 0xd8c08a);

  const walls = new THREE.Group();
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
      const [x, z] = [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t];
      const tall = STAKE + ((n * 7) % 5) * 0.16;
      part(walls, 'tube', woods[n % 3], [0.5, tall, 0.5], [x, tall / 2, z], [0, n * 0.7, 0]);
      part(walls, 'cone', woods[(n + 1) % 3], [0.5, 0.95, 0.5], [x, tall + 0.47, z], [0, n * 0.7, 0]);
    }
    for (const y of [1.3, 3.1]) part(walls, 'box', rope, [long, 0.2, 0.2], [mid.x - ix * 0.52, y, mid.z - iz * 0.52], [0, turn, 0]);
  }
  // A platform at the middle of each closed wall, for its archer. Steps lead up to it.
  for (const l of f.lookouts.map(local)) {
    const deep = Math.hypot(l.x, l.z);
    const [ix, iz] = [-l.x / deep, -l.z / deep];
    const turn = Math.atan2(ix, iz);
    const at = (inwards: number, aside: number) => ({ x: l.x + ix * inwards - iz * aside, z: l.z + iz * inwards + ix * aside });
    const floor = at(0, 0);
    part(walls, 'box', plank, [5.4, 0.25, 2.6], [floor.x, WALKWAY - 0.12, floor.z], [0, turn, 0]);
    for (const side of [-2.3, 2.3]) { const p = at(1, side); part(walls, 'tube', woods[0], [0.18, WALKWAY, 0.18], [p.x, WALKWAY / 2, p.z]); }
    for (let i = 0; i < 5; i++) { const p = at(1.5 + i * 0.42, 0); part(walls, 'box', plank, [1.5, 0.18, 0.42], [p.x, WALKWAY - 0.7 - i * 0.8, p.z], [0, turn, 0]); }
  }
  // Two tall posts and a beam over each gate.
  for (const side of [0, Math.PI]) {
    const a = f.facing + side;
    const out = FORT.radius * Math.cos(Math.PI / 6);
    const post = (off: number) => ({ x: Math.cos(a) * out - Math.sin(a) * off, z: Math.sin(a) * out + Math.cos(a) * off });
    const [p, q] = [post(-FORT.gate / 2), post(FORT.gate / 2)];
    for (const s of [p, q]) {
      part(walls, 'tube', woods[1], [0.75, 8.2, 0.75], [s.x, 4.1, s.z]);
      part(walls, 'cone', mat(0xe8dcc0), [0.5, 1.5, 0.5], [s.x, 8.9, s.z]);
    }
    beam(walls, woods[0], 0.42, [p.x, 7.4, p.z], [q.x, 7.4, q.z]);
    beam(walls, woods[2], 0.3, [p.x, 6.6, p.z], [q.x, 6.6, q.z]);
  }
  bake(walls);
  root.add(walls, cave(f, evil));
  return root;
}

/** A mound of rock with a timbered mouth, gold inside it and rails coming out. */
function cave(f: Fort, evil: boolean): THREE.Group {
  const g = new THREE.Group();
  // Everything below is built with the mouth towards +z, where the camera is. Beside a gate that looks left or right, it turns halfway there.
  g.rotation.y = Math.abs(Math.cos(f.facing)) > 0.5 ? (Math.cos(f.facing) * Math.PI) / 4 : 0;
  const rocks = (evil ? [0x5f5660, 0x544b56, 0x6d626c] : [0x87817a, 0x77716c, 0x979088]).map((c) => mat(c));
  const timber = mat(evil ? 0x5d463c : 0x7b5836);
  const steel = mat(0x8d8f98, { metalness: 0.5, roughness: 0.45 });
  const gold = mat(RES_COLOR.gold, { metalness: 0.5, roughness: 0.35, emissive: 0x9a6a00, emissiveIntensity: 0.7 });
  const r = FORT.cave;
  part(g, 'rock', rocks[0], [r * 0.86, r * 0.95, r * 0.7], [0, r * 0.5, -r * 0.3], [0.2, 0.4, 0]);
  part(g, 'rock', rocks[1], [r * 0.55, r * 0.72, r * 0.6], [-r * 0.6, r * 0.3, r * 0.05], [0, 1.1, 0.2]);
  part(g, 'rock', rocks[2], [r * 0.55, r * 0.66, r * 0.6], [r * 0.6, r * 0.28, r * 0.05], [0.3, 2.3, 0]);
  part(g, 'rock', rocks[2], [r * 0.6, r * 0.42, r * 0.5], [0, r * 0.98, r * 0.12], [0.5, 0.2, 0.3]);
  part(g, 'rock', rocks[1], [r * 0.4, r * 0.4, r * 0.4], [-r * 0.45, r * 0.2, -r * 0.75], [1, 0.4, 0]);
  // The mouth: black inside, lit by the gold.
  part(g, 'box', mat(0x0d0a09), [3.4, 3.5, 0.6], [0, 1.75, r * 0.62]);
  for (const side of [-1, 1]) part(g, 'tube', timber, [0.32, 4, 0.32], [side * 1.85, 2, r * 0.72], [0, 0, side * 0.06]);
  part(g, 'tube', timber, [0.36, 4.8, 0.36], [0, 3.9, r * 0.72], [0, 0, Math.PI / 2]);
  for (const [x, y, z, s] of [[-0.9, 0.35, 0.78, 0.6], [0.2, 0.3, 0.76, 0.5], [1, 0.4, 0.78, 0.65], [0.4, 0.9, 0.74, 0.45], [-0.5, 1, 0.74, 0.4]]) {
    part(g, 'rock', gold, [s, s * 1.2, s], [x, y, r * z], [x, y * 3, 0]);
  }
  // Veins on the outside, so it reads as gold from above.
  for (const [x, y, z, s] of [[-2.4, 4.2, 0.9, 0.55], [2.1, 4.6, 0.3, 0.6], [0.3, 6.1, 1, 0.6], [-1.2, 5.6, -1.6, 0.6], [3.6, 2.8, 1.2, 0.5], [-3.9, 2.9, 0.8, 0.55], [1.5, 5.2, -2.2, 0.55], [-3, 2.6, -3.2, 0.5], [2.8, 3.2, -3, 0.5]]) {
    part(g, 'rock', gold, [s, s * 1.4, s], [x, y, z], [x, y, z]);
  }
  // Rails and a full cart.
  for (const side of [-0.65, 0.65]) part(g, 'box', steel, [0.12, 0.12, 4.6], [side, 0.2, r * 0.7 + 1.9]);
  for (let i = 0; i < 5; i++) part(g, 'box', timber, [1.9, 0.1, 0.3], [0, 0.1, r * 0.7 + i * 0.9]);
  part(g, 'box', timber, [1.5, 0.9, 1.9], [0, 0.95, r + 1]);
  for (const [x, z] of [[-0.35, 1.5], [0.35, 2], [-0.2, 2.5], [0.3, 1.4]]) part(g, 'rock', gold, [0.45, 0.45, 0.45], [x, 1.5, r - 1 + z], [x, z, 0]);
  bake(g);
  return g;
}

// What summoned creatures look like. Each is built from a few simple shapes and wears its team's color
// somewhere easy to see. The wardens themselves are real models: see troops.ts.

import * as THREE from 'three';
import type { PetKind } from '../sim/wardens';
import { mat, part } from './models';

/** Where shapes go. `cloth` is the team's color. The arm swings when they strike. */
export interface Figure { body: THREE.Group; arm: THREE.Group; cloth: THREE.Material; /** Legs that move by themselves: add them here and not to the body. */ legs: THREE.Group[]; /** A model of its own, whose pieces keep apart. */ models: THREE.Object3D[] }

const both = (f: (side: 1 | -1) => void) => { f(1); f(-1); };

/** A ring of petals that rise from `r0` out to `r1`, with frilled edges like those of a carnation. A `frill` of 0 makes plain pointed leaves. */
function petals(n: number, r0: number, y0: number, r1: number, y1: number, turn: number, frill = 0.09): THREE.BufferGeometry {
  const spots: number[] = [];
  const at = (a: number, r: number, y: number) => [Math.sin(a) * r, y, Math.cos(a) * r];
  for (let i = 0; i < n; i++) {
    const [mid, half] = [(i / n) * Math.PI * 2 + turn, (Math.PI / n) * 1.2];
    const lift = (i % 2) * 0.05;
    const foot = [at(mid - half * 0.7, r0, y0), at(mid + half * 0.7, r0, y0)];
    const edge = frill
      ? Array.from({ length: 7 }, (_, k) => at(mid + half * (k / 3 - 1), r1 * (1 - 0.1 * Math.abs(k / 3 - 1)) * (k % 2 ? 1 + frill : 1 - frill), y1 + lift + (k % 2 ? 0.07 : -0.04)))
      : [at(mid - half * 0.6, r1 * 0.75, y1), at(mid, r1, y1), at(mid + half * 0.6, r1 * 0.75, y1)];
    for (let k = 1; k < edge.length; k++) spots.push(...foot[k * 2 > edge.length ? 1 : 0], ...edge[k - 1], ...edge[k]);
    spots.push(...foot[0], ...edge[edge.length >> 1], ...foot[1]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((spots.length / 3) * 2).fill(0), 2));
  geo.computeVertexNormals();
  return geo;
}

/** The wolf has a model of its own, see pack.ts. */
const PET_FIGURES: Record<Exclude<PetKind, 'wolf'>, (f: Figure) => void> = {
  /** A chubby green stalk with a carnation for a head. No arms: it spins to strike. It wobbles all by itself, see wobble() in scene.ts. */
  carnation({ body: b, cloth, legs }) {
    const [stalk, dark, blush, white] = [mat(0x7fc35c), mat(0x22301c), mat(0xff9ab8), mat(0xffffff)];
    const add = (geo: THREE.BufferGeometry, paint: THREE.Material, y = 0, z = 0, lean = 0) => {
      const m = new THREE.Mesh(geo, paint);
      m.position.set(0, y, z);
      m.rotation.x = lean;
      m.castShadow = m.receiveShadow = true;
      b.add(m);
    };
    add(new THREE.LatheGeometry([[0, 0.12], [0.44, 0.14], [0.68, 0.3], [0.76, 0.54], [0.7, 0.82], [0.52, 1.06], [0.33, 1.22], [0.26, 1.34]].map(([r, y]) => new THREE.Vector2(r, y)), 14), stalk);
    both((s) => {
      part(b, 'ball', dark, [0.09, 0.14, 0.06], [s * 0.24, 0.84, 0.63], [-0.35, s * 0.36, 0]);
      part(b, 'ball', white, [0.03, 0.045, 0.03], [s * 0.24 + 0.04, 0.91, 0.67]);
      part(b, 'ball', blush, [0.1, 0.06, 0.04], [s * 0.44, 0.64, 0.6], [-0.1, s * 0.62, 0]);
    });
    part(b, 'ball', dark, [0.08, 0.05, 0.04], [0, 0.66, 0.74]);
    // The leaves under the flower are in the color of its team and stick out past it, so they show from above. The flower leans back to free the face.
    const two = (paint: THREE.Material) => { const m = (paint as THREE.MeshStandardMaterial).clone(); m.side = THREE.DoubleSide; return m; };
    const head = (geo: THREE.BufferGeometry, paint: THREE.Material) => add(geo, paint, 1.28, -0.12, -0.24);
    head(petals(8, 0.2, 0, 1.12, 0.1, 0.4, 0), two(cloth));
    [[8, 0.9, 0.26, 0xf0609f], [7, 0.78, 0.44, 0xff80b8], [7, 0.6, 0.58, 0xff9ccb], [6, 0.41, 0.68, 0xffb8da], [5, 0.24, 0.72, 0xffcfe6], [3, 0.12, 0.7, 0xff9ccb]].forEach(([n, r, y, color], i) =>
      head(petals(n, 0.16 - i * 0.02, 0.02 + i * 0.09, r, y, i * 0.7), mat(color, { side: THREE.DoubleSide })));
    both((s) => {
      const foot = new THREE.Group();
      foot.name = s > 0 ? 'legl' : 'legr';
      foot.position.set(s * 0.36, 0.3, 0.3);
      foot.rotation.y = s * 0.45;
      part(foot, 'body', mat(0x68ad48), [0.25, 0.3, 0.36], [0, -0.15, 0.2]); // a stub of stalk
      legs.push(foot);
    });
  },
};

export function buildPet(kind: Exclude<PetKind, 'wolf'>, f: Figure) { PET_FIGURES[kind](f); }

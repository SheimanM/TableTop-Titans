// What the buildings look like. They are made of the same things as the soldiers who come out of them: Good's of pale stone
// with steel and gold trim, blue cloth and helmets for roofs; Evil's of dark rock and iron with horns, tusks and torn red cloth.
// What belongs to nobody is plain stone and brown cloth.

import type { BuildingKind, Resource } from '../sim/balance';
import { BUILDINGS } from '../sim/balance';
import type { Building } from '../sim/game';
import * as THREE from 'three';
import { Kit, ball, box, lump, round, slab, softMesh, tube, type PaintName } from './shapes';

const TAU = Math.PI * 2;
type P2 = [number, number];
const both = (f: (s: 1 | -1) => void) => { f(1); f(-1); };
const around = (n: number, turn: number, f: (a: number, i: number) => void) => { for (let i = 0; i < n; i++) f(turn + (i / n) * TAU, i); };

// ---------------------------------------------------------------- things that turn up on many buildings

/** A round floor with a row of stones along its rim. */
function plinth(k: Kit, r: number, high = 0.5, stones = 12, steps = false) {
  k.put(round([[r - 0.1, 0], [r - 0.1, high * 0.7], [r - 0.35, high]], 18), 'stoneD');
  around(stones, 0.2, (a, i) => {
    if (steps && Math.cos(a) > 0.93) return;
    const w = (TAU * r / stones) * (i % 3 ? 0.86 : 0.7);
    k.put(box(w, high * (i % 2 ? 1.05 : 0.88), 0.62, 0.1), i % 3 ? 'stone' : 'stoneL', [Math.sin(a) * (r - 0.3), high * 0.48, Math.cos(a) * (r - 0.3)], [0, a, 0]);
  });
}
/** Single stones that stand out of a round wall. */
function stones(k: Kit, spots: Array<[turn: number, y: number]>, r: (y: number) => number, w = 0.8, h = 0.42) {
  spots.forEach(([a, y], i) => k.put(box(w * (i % 2 ? 1 : 0.75), h, 0.26, 0.08), i % 3 ? 'stoneL' : 'stoneD', [Math.sin(a) * r(y), y, Math.cos(a) * r(y)], [0, a, 0]));
}
const horn = (k: Kit, s: number, x: number, y: number, z: number, size: number) =>
  k.put(tube([[0, 0, 0], [s * 0.55, 0.06, 0], [s * 0.95, 0.5, 0], [s * 0.92, 1.25, 0]], [0.26, 0.23, 0.15, 0.01], 8), 'bone', [x, y, z], [0, 0, 0], size);
const spike = (k: Kit, x: number, y: number, z: number, r: number, h: number, paint: PaintName = 'metal', turn: [number, number, number] = [0, 0, 0]) =>
  k.put(round([[r, 0], [r * 0.62, h * 0.4], [0, h]], 7), paint, [x, y, z], turn);
const knob = (k: Kit, x: number, y: number, z: number, r: number) => k.put(ball(r, r * 1.12, r, 9), 'trim', [x, y, z]);

/** Cloth that hangs down from a rod, with trim along its edge and a badge. Its top is at y 0 and it faces the front. */
function banner(k: Kit, w: number, h: number, badge: 'diamond' | 'coin' | 'skull' | Resource = 'diamond', rod = true) {
  const x = w / 2;
  const shape: P2[] = k.evil
    ? [[-x, 0], [-x, -h * 0.8], [-x * 0.68, -h], [-x * 0.4, -h * 0.82], [-x * 0.05, -h * 1.06], [x * 0.3, -h * 0.84], [x * 0.62, -h * 0.98], [x, -h * 0.76], [x, 0]]
    : [[-x, 0], [-x, -h * 0.8], [0, -h], [x, -h * 0.8], [x, 0]];
  k.put(slab(shape, 0.1, 0.03), 'team');
  if (!k.evil) both((s) => {
    k.put(box(0.1, h * 0.79, 0.14, 0.03), 'trim', [s * (x - 0.03), -h * 0.395, 0.01]);
    k.put(box(Math.hypot(x, h * 0.2) + 0.05, 0.1, 0.14, 0.03), 'trim', [s * x * 0.5, -h * 0.9, 0.01], [0, 0, s * Math.atan2(h * 0.2, x)]);
  });
  const [y, r] = [-h * 0.44, Math.min(w * 0.27, h * 0.24)];
  if (badge === 'diamond') k.put(slab([[0, r * 1.25], [r * 0.85, 0], [0, -r * 1.25], [-r * 0.85, 0]], 0.1, 0.03), 'trim', [0, y, 0.07]);
  else if (badge === 'skull') {
    k.put(ball(r * 0.85, r * 0.8, 0.1, 8), 'bone', [0, y + r * 0.1, 0.05]);
    k.put(box(r, r * 0.6, 0.12, 0.04), 'bone', [0, y - r * 0.7, 0.06]);
    both((s) => {
      k.put(ball(r * 0.24, r * 0.26, 0.06, 6), 'black', [s * r * 0.34, y, 0.14]);
      k.put(tube([[0, 0, 0], [s * r * 0.8, r * 0.1, 0], [s * r * 1.1, r * 0.95, 0]], [r * 0.24, r * 0.2, 0.01], 6), 'bone', [s * r * 0.6, y + r * 0.35, 0.05]);
    });
  } else k.put(round([[r, 0], [r, 0.08], [r * 0.8, 0.12]], 12), badge === 'food' ? 'food' : badge === 'wood' ? 'log' : 'gold', [0, y, 0.02], [Math.PI / 2, 0, 0]);
  if (!rod) return;
  k.put(tube([[-x - 0.2, 0, 0], [0, 0, 0], [x + 0.2, 0, 0]], [0.09, 0.09, 0.09], 6, 1), 'woodD');
  both((s) => knob(k, s * (x + 0.24), 0, 0, 0.14));
}
/** A tall pole with a banner that hangs from an arm. */
function standard(k: Kit, x: number, z: number, high: number, w: number, h: number, badge?: Parameters<typeof banner>[3]) {
  k.put(round([[0.16, 0], [0.12, high]], 7), 'wood', [x, 0, z]);
  k.put(round([[0.26, 0], [0.26, 0.25], [0.18, 0.35]], 7), 'metal', [x, 0.05, z]);
  if (k.evil) { spike(k, x, high, z, 0.17, 0.75, 'metal'); both((s) => horn(k, s, x, high - 0.25, z, 0.5)); } else knob(k, x, high + 0.1, z, 0.24);
  k.at(x, high - 0.55, z + 0.2, 0, () => banner(k, w, h, badge));
}

/** The soldiers' shields: Good's has a point, Evil's is round with a spike. */
function shield(k: Kit, size: number) {
  if (k.evil) {
    k.put(round([[size, 0], [size, 0.08], [size * 0.86, 0.16]], 12), 'metal', [0, 0, 0], [Math.PI / 2, 0, 0]);
    k.put(round([[size * 0.7, 0], [size * 0.62, 0.22]], 12), 'team2', [0, 0, 0], [Math.PI / 2, 0, 0]);
    k.put(round([[size * 0.32, 0], [size * 0.24, 0.12], [0, 0.6]], 8), 'metalL', [0, 0, 0.18], [Math.PI / 2, 0, 0]);
    around(5, 0, (a) => k.put(round([[0.1, 0], [0, 0.34]], 5), 'bone', [Math.sin(a) * size * 0.94, Math.cos(a) * size * 0.94, 0.05], [0, 0, -a]));
    return;
  }
  const shape = (s: number): P2[] => [[-0.8 * s, 0.85 * s], [0, 1.0 * s], [0.8 * s, 0.85 * s], [0.76 * s, 0], [0.45 * s, -0.7 * s], [0, -1.1 * s], [-0.45 * s, -0.7 * s], [-0.76 * s, 0]];
  k.put(slab(shape(size), 0.16, 0.05), 'metal');
  k.put(slab(shape(size * 0.78), 0.14, 0.04), 'team', [0, 0, 0.07]);
  k.put(slab([[0, size * 0.42], [size * 0.3, 0], [0, -size * 0.42], [-size * 0.3, 0]], 0.12, 0.04), 'trim', [0, 0, 0.14]);
}

/** A wooden door in an arch of stone. Its foot is at y 0. */
function door(k: Kit, w: number, h: number) {
  const arch = (x: number, y: number): P2[] => [[-x, 0], [x, 0], [x, y * 0.62], [x * 0.72, y * 0.88], [0, y], [-x * 0.72, y * 0.88], [-x, y * 0.62]];
  k.put(slab(arch(w / 2 + 0.32, h + 0.34), 0.5, 0.1), 'stoneL');
  k.put(slab(arch(w / 2, h), 0.5, 0.03), 'black', [0, 0, 0.06]);
  for (let i = 0; i < 3; i++) { const x = (i - 1) * w * 0.31; k.put(box(w * 0.29, h * (i === 1 ? 0.92 : 0.8), 0.16, 0.05), i % 2 ? 'woodD' : 'wood', [x, h * (i === 1 ? 0.46 : 0.4), 0.3]); }
  for (const y of [0.24, 0.62]) k.put(box(w * 0.94, h * 0.09, 0.12, 0.03), 'metal', [0, h * y, 0.38]);
  if (k.evil) { both((s) => k.put(tube([[0, 0, 0], [-s * 0.08, 0.55, 0.12], [-s * 0.4, 0.95, 0.1]], [0.2, 0.16, 0.01], 7), 'bone', [s * (w / 2 + 0.28), h * 0.55, 0.3], [0, 0, 0], h * 0.42)); } else knob(k, w * 0.28, h * 0.43, 0.46, 0.09);
}
/** A lit window with a point at its top. */
function pane(k: Kit, w: number, h: number) {
  const shape = (s: number): P2[] => (k.evil
    ? [[-w * 0.5 * s, h * 0.5 * s], [-w * 0.62 * s, -h * 0.08 * s], [0, -h * 0.5 * s], [w * 0.62 * s, -h * 0.08 * s], [w * 0.5 * s, h * 0.5 * s], [0, h * 0.2 * s]]
    : [[-w * 0.5 * s, -h * 0.5 * s], [w * 0.5 * s, -h * 0.5 * s], [w * 0.5 * s, h * 0.18 * s], [0, h * 0.5 * s], [-w * 0.5 * s, h * 0.18 * s]]);
  k.put(slab(shape(1.45), 0.2, 0.05), k.evil ? 'metalD' : 'stoneL');
  k.put(slab(shape(1), 0.2, 0.02), 'light', [0, 0, 0.05]);
}

/** The footmen's helmet as a roof, or that of the dreadsworn with its horns. */
function helmet(k: Kit, r: number) {
  const dome: P2[] = [[r, 0], [r * 1.0, r * 0.3], [r * 0.88, r * 0.62], [r * 0.6, r * 0.9], [r * 0.24, r * 1.04], [0, r * 1.07]];
  const ridge = (grow: number): P2[] => [...dome.map(([x, y]): P2 => [x * grow, y * grow]), ...dome.slice(0, -1).reverse().map(([x, y]): P2 => [-x * grow, y * grow])];
  k.put(round(dome, 18), 'metal');
  k.put(slab(ridge(1.05), r * 0.56, 0.08), 'team', [0, 0, 0], [0, Math.PI / 2, 0]);
  if (k.evil) {
    k.put(round([[r * 1.06, -0.2], [r * 1.1, 0], [r * 1.1, r * 0.16], [r * 0.98, r * 0.24]], 18), 'metalL');
    k.put(round([[r * 1.12, 0], [r * 1.12, r * 0.07], [r * 1.04, r * 0.07]], 18), 'trim', [0, r * 0.2, 0]);
    // Its nose guard, and the eyes that look out on both sides of it.
    k.put(slab([[-0.2, 0.3], [0.2, 0.3], [0.14, -0.7], [0, -0.95], [-0.14, -0.7]], 0.3, 0.06), 'metalL', [0, 0, r * 1.05], [0, 0, 0], r * 0.62);
    both((s) => {
      horn(k, s, s * r * 0.92, r * 0.34, 0, r * 0.82);
      k.put(round([[r * 0.27, 0], [r * 0.24, r * 0.2]], 9), 'trim', [s * r * 0.92, r * 0.36, 0], [0, 0, -s * 1.45]);
    });
    for (const z of [-0.55, 0, 0.55]) spike(k, 0, r * (1.02 - Math.abs(z) * 0.34), z * r, r * 0.1, r * 0.34, 'bone', [z * 0.9, 0, 0]);
    return;
  }
  k.put(round([[r * 1.0, -0.06], [r * 1.42, -0.34], [r * 1.44, -0.2], [r * 1.02, r * 0.16]], 18), 'metalL');
  k.put(round([[r * 1.0, 0], [r * 1.05, 0.05], [r * 1.06, r * 0.27], [r * 0.98, r * 0.3]], 18), 'team', [0, r * 0.06, 0]);
  k.put(round([[r * 1.06, 0], [r * 1.07, 0.1], [r * 1.0, 0.14]], 18), 'trim', [0, r * 0.35, 0]);
  k.put(round([[r * 0.24, 0], [r * 0.16, r * 0.12], [r * 0.1, r * 0.2]], 10), 'trim', [0, r * 1.05, 0]);
  knob(k, 0, r * 1.36, 0, r * 0.15);
}

/** A roof with two slopes. Its ridge runs from the back to the front at `y` + `rise`, and it ends `half` to each side. */
function gable(k: Kit, half: number, rise: number, y: number, long: number, cloth: PaintName = 'team') {
  const [slope, lean] = [Math.hypot(half, rise), Math.atan2(rise, half)];
  both((s) => {
    const on = (across: number, up: number, z: number): [number, number, number] =>
      [s * (Math.cos(lean) * across + Math.sin(lean) * up), y + rise - Math.sin(lean) * across + Math.cos(lean) * up, z];
    const turn: [number, number, number] = [0, 0, -s * lean];
    // Planks underneath, whose ends show at the front, back and foot.
    k.put(box(slope + 0.5, 0.22, long + 0.3, 0.07), 'woodD', on(slope / 2 + 0.12, -0.06, 0), turn);
    // Three courses of cloth over them, each lying on the next.
    for (let i = 0; i < 3; i++) k.put(box(slope / 3 + 0.26, 0.2, long - 0.5, 0.08), cloth, on(slope * ((i + 0.5) / 3), 0.17, 0), [0, 0, -s * (lean - 0.07)]);
    both((e) => k.put(box(slope + 0.42, 0.34, 0.4, 0.1), 'trim', on(slope / 2 + 0.12, 0.14, e * (long / 2 - 0.12)), turn));
    if (k.evil) for (let i = 0; i < 5; i++) k.put(slab([[-0.42, 0], [0.42, 0], [0.05, -0.8]], 0.12, 0.03), cloth, on(slope + 0.1, 0.12, (i - 2) * (long - 1) / 5), [0, s * Math.PI / 2, 0]);
  });
  k.put(tube([[0, 0, -long / 2 - 0.35], [0, 0, 0], [0, 0, long / 2 + 0.35]], [0.27, 0.27, 0.27], 8, 1), 'wood', [0, y + rise + 0.18, 0]);
  both((e) => {
    k.put(round([[0.34, 0], [0.36, 0.05], [0.36, 0.3], [0.3, 0.36]], 9), k.evil ? 'metal' : 'trim', [0, y + rise + 0.18, e * (long / 2 + 0.1) - 0.18], [Math.PI / 2, 0, 0]);
    if (k.evil) both((s) => horn(k, s, s * 0.1, y + rise + 0.25, e * (long / 2 - 0.1), 0.85));
  });
}

/** A cart wheel like the ram's, lying flat in x and y. */
function wheel(k: Kit, r: number) {
  k.put(round([[r, -0.14], [r, 0.14]], 14), 'metal', [0, 0, 0], [Math.PI / 2, 0, 0]);
  k.put(round([[r * 0.86, -0.18], [r * 0.86, 0.18]], 14), 'woodD', [0, 0, 0], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 3; i++) k.put(box(r * 1.6, r * 0.24, 0.44, 0.04), 'wood', [0, 0, 0], [0, 0, (i * Math.PI) / 3]);
  k.put(round([[r * 0.27, -0.3], [r * 0.27, 0.22], [r * 0.16, 0.34]], 9), 'metalL', [0, 0, 0], [Math.PI / 2, 0, 0]);
}
const log = (k: Kit, long: number, r: number, at: [number, number, number], turn: [number, number, number], paint: PaintName = 'log') =>
  k.at(at[0], at[1], at[2], 0, () => {
    k.put(round([[r, -long / 2], [r, long / 2]], 8), paint, [0, 0, 0], turn);
    k.put(round([[r * 0.76, -long / 2 - 0.03], [r * 0.76, long / 2 + 0.03]], 8), 'logEnd', [0, 0, 0], turn);
  });
/** A pointed stake of a palisade. */
export function stake(k: Kit, x: number, z: number, r: number, h: number, turn = 0, lean = 0, paint: PaintName = 'wood') {
  k.put(round([[r * 1.06, 0], [r, h - r * 1.9], [0, h]], 7), paint, [x, 0, z], [lean, turn, 0]);
}
function crate(k: Kit, x: number, y: number, z: number, s: number, turn = 0) {
  k.at(x, y, z, turn, () => {
    k.put(box(s * 0.92, s * 0.92, s * 0.92, 0.05), 'woodD', [0, s / 2, 0]);
    for (const h of [0.1, 0.9]) both((e) => { k.put(box(s, s * 0.2, s * 0.14, 0.03), 'wood', [0, s * h, e * s * 0.45]); k.put(box(s * 0.14, s * 0.2, s, 0.03), 'wood', [e * s * 0.45, s * h, 0]); });
    k.put(box(s * 1.05, s * 0.17, s * 0.14, 0.03), 'wood', [0, s / 2, s * 0.46], [0, 0, 0.7]);
  });
}
function barrel(k: Kit, x: number, z: number, r: number, h: number, y = 0) {
  k.put(round([[r * 0.8, 0], [r, h * 0.35], [r, h * 0.65], [r * 0.8, h]], 10), 'wood', [x, y, z]);
  for (const t of [0.2, 0.72]) k.put(round([[r * 0.98, 0], [r * 1.04, h * 0.04], [r * 0.98, h * 0.09]], 10), 'metal', [x, y + h * t, z]);
}
function sack(k: Kit, x: number, y: number, z: number, s: number) {
  k.put(round([[s * 0.7, 0], [s, s * 0.45], [s * 0.8, s * 1.05], [s * 0.28, s * 1.4], [s * 0.42, s * 1.65]], 9), 'cream', [x, y, z]);
  k.put(round([[s * 0.34, 0], [s * 0.34, s * 0.12]], 8), 'rope', [x, y + s * 1.34, z]);
}
function fire(k: Kit, x: number, y: number, z: number, s: number) {
  k.put(round([[0.42, 0], [0.55, 0.35], [0.3, 0.9], [0, 1.5]], 7), 'fire', [x, y, z], [0, 0, 0], s);
  both((e) => k.put(round([[0.26, 0], [0.32, 0.25], [0, 0.95]], 6), 'fire', [x + e * s * 0.4, y, z + e * s * 0.16], [0, 0, -e * 0.2], s));
}
/** An iron bowl of fire on a post. */
function brazier(k: Kit, x: number, z: number, high: number, s = 1) {
  k.put(round([[0.2 * s, 0], [0.14 * s, high]], 7), 'metalD', [x, 0, z]);
  k.put(round([[0.2 * s, 0], [0.62 * s, 0.4 * s], [0.66 * s, 0.55 * s], [0.4 * s, 0.5 * s]], 9), 'metal', [x, high, z]);
  fire(k, x, high + 0.4 * s, z, s * 0.85);
}
function spear(k: Kit, x: number, z: number, high: number, lean: number) {
  k.put(round([[0.08, 0], [0.08, high]], 6), 'wood', [x, 0.2, z], [lean, 0, 0]);
  k.put(slab([[0, 0.75], [0.22, 0.2], [0.08, -0.05], [-0.08, -0.05], [-0.22, 0.2]], 0.12, 0.04), 'metalL', [x, 0.2 + high * Math.cos(lean), z + high * Math.sin(lean)], [lean, 0, 0]);
}
function skull(k: Kit, size: number) {
  k.at(0, 0, 0, 0, () => {
    k.put(ball(0.62, 0.55, 0.52, 10), 'bone');
    k.put(box(0.62, 0.42, 0.5, 0.1), 'bone', [0, -0.55, 0.12]);
    both((s) => {
      k.put(ball(0.17, 0.19, 0.12, 7), 'black', [s * 0.24, -0.06, 0.46]);
      k.put(box(0.07, 0.2, 0.06, 0.01), 'black', [s * 0.12, -0.68, 0.37]);
      horn(k, s, s * 0.5, 0.18, 0, 0.95);
    });
  }, size);
}

// ---------------------------------------------------------------- Towers, a cathedral and a summoning pit

/** A tall pointed roof of slates on a ledge of stone, without a brim. */
function spire(k: Kit, r: number, h: number, seg = 8, cross = false) {
  k.put(round([[r * 1.02, 0], [r * 1.14, 0.1], [r * 1.14, 0.24], [r * 0.96, 0.3]], seg), 'stoneL');
  k.put(round([[r * 1.06, 0.22], [r * 0.8, h * 0.17], [r * 0.52, h * 0.44], [r * 0.25, h * 0.73], [0.05, h]], seg), 'team');
  k.put(round([[r * 0.2, 0], [r * 0.25, 0.09], [r * 0.15, 0.2]], seg), 'trim', [0, h * 0.8, 0]);
  if (!cross) { k.put(round([[0.07, 0], [0.05, 0.7]], 6), 'trim', [0, h - 0.1, 0]); knob(k, 0, h + 0.12, 0, 0.17); return; }
  k.put(box(0.13, 1.05, 0.13, 0.03), 'trim', [0, h + 0.4, 0]);
  k.put(box(0.62, 0.13, 0.13, 0.03), 'trim', [0, h + 0.55, 0]);
}
/** A narrow window with a pointed arch and a bar down its middle. */
function lancet(k: Kit, w: number, h: number) {
  const arch = (x: number, y: number): P2[] => [[-x, -y * 0.5], [x, -y * 0.5], [x, y * 0.16], [x * 0.66, y * 0.36], [0, y * 0.5], [-x * 0.66, y * 0.36], [-x, y * 0.16]];
  k.put(slab(arch(w * 0.5 + 0.13, h + 0.28), 0.2, 0.05), 'stoneL');
  k.put(slab(arch(w * 0.5, h), 0.2, 0.02), 'light', [0, 0, 0.05]);
  k.put(box(0.06, h * 0.86, 0.1, 0.01), 'stoneD', [0, -h * 0.05, 0.13]);
  k.put(box(w, 0.06, 0.1, 0.01), 'stoneD', [0, h * 0.08, 0.13]);
}
/** A little pointed stone on a post. */
const pinnacle = (k: Kit, x: number, y: number, z: number, s = 1) => {
  k.put(box(0.42 * s, 0.9 * s, 0.42 * s, 0.05), 'stone', [x, y + 0.45 * s, z]);
  k.put(round([[0.34 * s, 0], [0.1 * s, 0.75 * s], [0, 1.1 * s]], 4), 'stoneL', [x, y + 0.88 * s, z]);
};
/** A curved fang of rock that leans over what is inside. It stands at z 0 and bends towards the back. */
const fang = (k: Kit, h: number, lean: number, r: number, paint: PaintName) =>
  k.put(tube([[0, -0.1, 0], [0, h * 0.34, r * 0.75], [0, h * 0.7, r * 0.2], [0, h, -lean]], [r, r * 0.82, r * 0.5, 0.02], 7), paint);

function cathedral(k: Kit) {
  plinth(k, 6.3, 0.5, 20, true);
  for (let i = 0; i < 3; i++) k.put(box(3.9 - i * 0.45, 0.26, 0.9, 0.06), i % 2 ? 'stone' : 'stoneL', [0, 0.13 + i * 0.2, 6.3 - i * 0.42]);
  // The nave from the front to the back, and the two arms across it.
  k.put(box(3.5, 4.6, 8.2, 0.1), 'stone', [0, 2.7, 0.2]);
  k.at(0, 0, 0.1, 0, () => gable(k, 2.1, 2.7, 4.75, 8.3));
  k.put(slab([[-1.75, 0], [1.75, 0], [0, 2.4]], 8.0, 0.05), 'stone', [0, 4.95, 0.2]);
  k.at(0, 0, -0.9, Math.PI / 2, () => {
    k.put(box(2.9, 4.4, 8.6, 0.1), 'stone', [0, 2.6, 0]);
    k.put(slab([[-1.45, 0], [1.45, 0], [0, 2.1]], 8.4, 0.05), 'stone', [0, 4.75, 0]);
    gable(k, 1.8, 2.3, 4.55, 8.5);
    both((e) => k.at(0, 0, e * 4.32, e > 0 ? 0 : Math.PI, () => { k.at(0, 3.5, 0, 0, () => lancet(k, 0.72, 2.3)); both((s) => { k.put(box(0.5, 4.7, 0.5, 0.08), 'stoneL', [s * 1.45, 2.6, -0.05]); pinnacle(k, s * 1.45, 4.9, -0.05); }); }));
  });
  // The rounded end behind the altar.
  k.put(round([[1.8, 0.4], [1.72, 0.9], [1.72, 4.3], [1.9, 4.5]], 10), 'stone', [0, 0, -3.9]);
  k.put(round([[1.98, 0], [1.1, 1.3], [0.06, 2.3]], 10), 'team', [0, 4.5, -3.9]);
  for (const t of [Math.PI - 0.8, Math.PI, Math.PI + 0.8]) { k.at(Math.sin(t) * 1.72, 2.8, -3.9 + Math.cos(t) * 1.72, t, () => lancet(k, 0.5, 1.8)); }
  // Side windows, and buttresses that lean against the walls.
  both((s) => {
    for (const z of [1.35, 2.75]) {
      k.at(s * 1.76, 3.1, z - 0.7, s * Math.PI / 2, () => lancet(k, 0.5, 2));
      k.put(box(0.55, 3.0, 0.5, 0.08, 0.86), 'stoneL', [s * 3.0, 1.95, z]);
      pinnacle(k, s * 3.0, 3.35, z, 0.8);
      k.put(tube([[s * 2.95, 3.1, z], [s * 2.5, 3.95, z], [s * 1.75, 4.35, z]], [0.2, 0.18, 0.2], 6), 'stoneL');
    }
  });
  // The front: a deep door under a round window, between two bell towers.
  k.put(box(2.6, 6.2, 0.7, 0.1), 'stone', [0, 3.5, 4.35]);
  k.put(slab([[-1.35, 0], [1.35, 0], [0, 1.9]], 0.7, 0.08), 'stoneL', [0, 6.55, 4.35]);
  k.at(0, 0.55, 4.72, 0, () => door(k, 1.25, 2.3));
  k.put(slab([[-1.15, 0], [1.15, 0], [0, 1.25]], 0.42, 0.08), 'stoneL', [0, 2.95, 4.8]);
  k.at(0, 5.3, 4.68, 0, () => {
    k.put(round([[1.02, 0], [1.02, 0.14], [0.86, 0.2]], 16), 'stoneL', [0, 0, 0], [Math.PI / 2, 0, 0]);
    k.put(round([[0.84, 0], [0.84, 0.22]], 16), 'rune', [0, 0, 0], [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 4; i++) k.put(box(1.66, 0.09, 0.1, 0.02), 'stoneL', [0, 0, 0.24], [0, 0, (i * Math.PI) / 4]);
    k.put(round([[0.3, 0], [0.3, 0.1], [0.2, 0.14]], 10), 'trim', [0, 0, 0.2], [Math.PI / 2, 0, 0]);
  });
  k.put(box(0.13, 0.9, 0.13, 0.03), 'trim', [0, 8.75, 4.35]);
  k.put(box(0.54, 0.13, 0.13, 0.03), 'trim', [0, 8.9, 4.35]);
  both((s) => k.at(s * 2.2, 0, 4.0, 0, () => {
    k.put(box(1.85, 1.1, 1.85, 0.1), 'stoneD', [0, 0.95, 0]);
    k.put(box(1.66, 6.6, 1.66, 0.1), 'stone', [0, 4.0, 0]);
    for (const y of [3.6, 6.0]) k.put(box(1.84, 0.22, 1.84, 0.06), 'stoneL', [0, y, 0]);
    both((e) => both((f) => { k.put(box(0.34, 7.0, 0.34, 0.06), 'stoneL', [e * 0.8, 4.0, f * 0.8]); pinnacle(k, e * 0.8, 7.45, f * 0.8, 0.62); }));
    k.at(0, 2.5, 0.84, 0, () => lancet(k, 0.42, 1.4));
    around(4, 0, (a) => k.at(Math.sin(a) * 0.84, 6.9, Math.cos(a) * 0.84, a, () => { k.put(slab([[-0.3, -0.5], [0.3, -0.5], [0.3, 0.2], [0, 0.55], [-0.3, 0.2]], 0.12, 0.02), 'black'); }));
    k.at(0, 4.7, 0.84, 0, () => lancet(k, 0.42, 1.5));
    k.at(0, 7.3, 0, 0, () => spire(k, 0.98, 4.1, 8, true));
  }));
  // The slender spire where the arms meet.
  k.put(round([[1.05, 6.2], [1.0, 7.9], [1.1, 8.0]], 8), 'stone', [0, 0, -0.9]);
  around(4, Math.PI / 4, (a) => k.at(Math.sin(a) * 0.98, 7.35, -0.9 + Math.cos(a) * 0.98, a, () => lancet(k, 0.3, 0.8)));
  k.at(0, 7.9, -0.9, 0, () => spire(k, 1.08, 3.7, 8, true));
}

function summoningPit(k: Kit) {
  // A ring of steps that go down to the circle. Nothing can be dug into the board, so the rim is built up around it.
  k.put(round([[6.35, 0], [6.1, 0.9], [5.75, 1.5], [5.0, 1.5], [5.0, 1.0], [4.35, 1.0], [4.35, 0.55], [3.75, 0.55], [3.75, 0.16], [0, 0.16]], 24), 'stoneD');
  around(22, 0.14, (a, i) => {
    if (Math.cos(a) > 0.95) return;
    k.put(box(1.45, i % 3 ? 0.62 : 0.85, 0.95, 0.12), i % 3 ? 'stone' : 'stoneL', [Math.sin(a) * 5.55, 1.55, Math.cos(a) * 5.55], [(i % 2 - 0.5) * 0.08, a, (i % 3 - 1) * 0.06]);
    k.put(box(1.5, 0.75, 0.6, 0.12), i % 2 ? 'stone' : 'stoneD', [Math.sin(a + 0.1) * 6.15, 0.42, Math.cos(a + 0.1) * 6.15], [0, a + 0.1, 0]);
  });
  // The circle: two glowing rings, a star and signs, on black ground.
  k.put(round([[3.72, 0], [3.72, 0.06]], 24), 'black', [0, 0.16, 0]);
  const ring = (r: number, w: number, n: number) => around(n, 0, (a) => k.put(box(TAU * r / n + 0.03, 0.08, w, 0.01), 'rune', [Math.sin(a) * r, 0.25, Math.cos(a) * r], [0, a, 0]));
  ring(3.45, 0.2, 24); ring(2.55, 0.14, 20);
  for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + Math.PI; const d = 2.55 * Math.cos(Math.PI / 5 * 2); k.put(box(2.55 * 2 * Math.sin(Math.PI / 5 * 2), 0.07, 0.15, 0.01), 'rune', [Math.sin(a) * d, 0.25, Math.cos(a) * d], [0, a, 0]); }
  around(10, 0.3, (a, i) => k.put(slab(i % 2 ? [[0, 0.28], [0.2, -0.2], [-0.2, -0.2]] : [[0, 0.3], [0.16, 0], [0, -0.3], [-0.16, 0]], 0.06, 0.01), 'rune', [Math.sin(a) * 3.0, 0.25, Math.cos(a) * 3.0], [-Math.PI / 2, 0, a]));
  // What comes through: a horned thing of bones that climbs out of a pool of light, with flames around it.
  k.put(round([[2.0, 0], [1.9, 0.14], [0, 0.2]], 18), 'rune', [0, 0.18, 0]);
  around(9, 0.2, (a, i) => { const h = 1.1 + (i % 3) * 0.55; k.put(tube([[Math.sin(a) * 1.75, 0.2, Math.cos(a) * 1.75], [Math.sin(a + 0.22) * 1.85, h * 0.5, Math.cos(a + 0.22) * 1.85], [Math.sin(a + 0.1) * 1.6, h, Math.cos(a + 0.1) * 1.6]], [0.26, 0.2, 0.01], 5), 'fire'); });
  k.put(tube([[0, 0.2, -0.5], [0, 1.8, -0.55], [0, 3.3, -0.25], [0, 4.3, 0.1]], [0.3, 0.27, 0.24, 0.2], 7), 'bone');
  for (let i = 0; i < 4; i++) { const w = 0.95 + Math.sin((i + 1) * 0.8) * 0.3, y = 1.45 + i * 0.5; both((s) => k.put(tube([[0, y + 0.1, -0.45 + i * 0.06], [s * w, y + 0.12, -0.15], [s * w * 0.9, y - 0.12, 0.55], [s * 0.16, y - 0.2, 0.75]], [0.13, 0.14, 0.12, 0.05], 5), 'bone')); }
  both((s) => {
    k.put(tube([[s * 0.2, 3.55, -0.2], [s * 1.3, 3.75, -0.1], [s * 2.15, 2.6, 0.55], [s * 2.5, 1.0, 1.35]], [0.24, 0.27, 0.19, 0.2], 7), 'bone');
    k.put(lump(0.3, 0.26, 0.3), 'bone', [s * 1.3, 3.75, -0.1]);
    k.put(box(0.66, 0.3, 0.6, 0.1), 'bone', [s * 2.55, 0.82, 1.5], [0.25, s * 0.5, 0]);
    for (let f = -1; f < 2; f++) k.put(tube([[s * 2.55 + f * 0.24, 0.85, 1.65], [s * 2.68 + f * 0.34, 0.85, 2.1], [s * 2.74 + f * 0.38, 0.28, 2.42]], [0.14, 0.11, 0.01], 5), 'bone');
  });
  k.at(0, 4.75, 0.5, 0, () => skull(k, 1.5));
  both((s) => k.put(ball(0.17, 0.17, 0.1, 7), 'fire', [s * 0.36, 4.66, 1.32]));
  // Fangs of rock bend over it all around, and chains hold what is in the middle.
  around(6, TAU / 12, (a, i) => {
    const front = Math.cos(a) > 0.5;
    k.at(0, 0, 0, a, () => k.at(0, 0.9, 5.35, 0, () => {
      fang(k, front ? 3.1 : 8.4 + (i % 2) * 0.9, front ? 0.6 : 2.5, front ? 0.75 : 0.95, 'stoneL');
      if (!front) for (const [y, z] of [[1.9, 1.1], [3.4, 0.85]] as P2[]) k.put(round([[0.3, 0], [0, 1.15]], 5), 'bone', [0, y, z * 0.55], [1.0, 0, 0]);
      k.put(round([[0.9, 0], [0.95, 0.1], [0.95, 0.36], [0.86, 0.44]], 9), 'metal', [0, 1.5, 0.42]);
      k.put(slab([[0, 0.5], [0.24, 0], [0, -0.5], [-0.24, 0]], 0.18, 0.04), 'rune', [0, 0.85, 1.1], [-0.2, 0, 0]);
    }));
    if (front) return;
    const [x, z] = [Math.sin(a), Math.cos(a)];
    for (let n = 0; n < 9; n++) { const t = (n + 0.5) / 9, r = 4.95 - t * 4.1; k.put(box(0.3, 0.13, 0.52, 0.04), 'metalD', [x * r, 5.2 - Math.sin(t * Math.PI) * 0.75 - t * 1.5, z * r], [0, a, n % 2 ? 0.8 : -0.8]); }
  });
  // The way in: steps between two tusks, with fires beside them.
  for (let i = 0; i < 4; i++) k.put(box(2.5 - i * 0.14, 0.34, 0.66, 0.07), i % 2 ? 'stone' : 'stoneL', [0, 0.2 + i * 0.36, 6.7 - i * 0.42]);
  both((s) => {
    k.put(tube([[s * 1.65, 0.4, 5.9], [s * 2.1, 2.4, 6.0], [s * 1.5, 4.3, 5.95], [s * 0.35, 5.0, 5.9]], [0.46, 0.4, 0.26, 0.02], 8), 'bone');
    k.put(round([[0.55, 0], [0.58, 0.1], [0.56, 0.4], [0.48, 0.46]], 9), 'metal', [s * 1.72, 0.7, 5.92]);
    brazier(k, s * 2.75, 6.25, 1.5, 0.75);
  });
}

/** Where archers stand: a ledge on stone brackets with teeth around it. */
function battlement(k: Kit, r: number, y: number, n: number) {
  around(n, 0, (a) => k.put(box(0.3, 0.75, 0.55, 0.07), 'stoneL', [Math.sin(a) * (r - 0.3), y - 0.3, Math.cos(a) * (r - 0.3)], [0.32, a, 0]));
  k.put(round([[r - 0.1, 0], [r + 0.06, 0.1], [r + 0.06, 0.55], [r - 0.3, 0.55], [r - 0.3, 0.3], [0, 0.3]], n * 2), 'stone', [0, y, 0]);
  around(n, 0, (a) => k.put(box(TAU * r / n * 0.58, 0.72, 0.38, 0.07), 'stoneL', [Math.sin(a) * (r - 0.12), y + 0.85, Math.cos(a) * (r - 0.12)], [0, a, 0]));
}
function watchtower(k: Kit) {
  plinth(k, 2.6, 0.6);
  const r = (y: number) => 1.98 - y * 0.085;
  if (k.evil) {
    // A dark watchtower with a jagged ledge, fires on it, and a crooked roof over a narrow turret.
    k.put(round([[2.25, 0.4], [1.95, 1.1], [1.5, 4.6], [1.4, 7.2]], 7), 'stone');
    stones(k, [[0.6, 1.6], [-0.9, 2.2], [1.4, 2.9], [-1.5, 3.6], [2.3, 2.4], [-2.4, 4.3], [3, 3.4], [0.9, 4.4]], (y) => 1.95 - y * 0.1);
    around(4, Math.PI / 4, (a) => k.at(0, 0, 0, a, () => {
      k.put(tube([[0, 0.4, 2.35], [0, 2.4, 2.05], [0, 5.0, 1.62], [0, 7.0, 1.85]], [0.4, 0.3, 0.22, 0.1], 6), 'metalD');
      for (const y of [2.6, 4.5]) k.put(round([[0.2, 0], [0, 0.8]], 5), 'bone', [0, y, 2.15 - y * 0.1], [1.0, 0, 0]);
    }));
    k.put(round([[1.3, 6.6], [2.0, 7.3], [2.1, 7.45], [2.1, 7.9], [1.8, 7.9], [1.8, 7.6], [0, 7.6]], 14), 'stone');
    around(7, Math.PI / 7, (a, i) => {
      k.put(box(0.95, 0.75, 0.42, 0.08, 0.8), 'stoneL', [Math.sin(a) * 1.96, 8.15, Math.cos(a) * 1.96], [0, a, (i % 2 - 0.5) * 0.12]);
      k.at(0, 0, 0, a, () => k.put(tube([[0, 7.75, 1.95], [0, 8.6, 2.3], [0, 9.3 + (i % 2) * 0.35, 2.2]], [0.24, 0.18, 0.01], 6), 'metalD'));
    });
    both((s) => { k.put(round([[0.1, 0], [0.36, 0.35], [0.3, 0.36]], 7), 'metal', [s * 1.35, 8.0, 0.85]); fire(k, s * 1.35, 8.3, 0.85, 0.5); });
    k.put(round([[1.08, 7.5], [0.92, 9.9], [1.1, 10.1]], 7), 'stone');
    around(4, 0, (a) => k.at(Math.sin(a) * 0.98, 9.0, Math.cos(a) * 0.98, a, () => k.put(slab([[-0.17, -0.55], [0.17, -0.55], [0.17, 0.25], [0, 0.6], [-0.17, 0.25]], 0.16, 0.02), 'light')));
    k.put(round([[1.12, 0], [1.32, 0.12], [1.3, 0.3], [1.0, 0.36]], 7), 'metalD', [0, 9.95, 0]);
    k.put(tube([[0, 10.15, 0], [0.02, 11.2, 0], [0.16, 12.3, -0.05], [0.5, 13.5, -0.1]], [1.2, 0.74, 0.36, 0.02], 8), 'team');
    around(7, 0, (a) => k.put(round([[0.13, 0], [0, 0.62]], 5), 'bone', [Math.sin(a) * 1.18, 10.05, Math.cos(a) * 1.18], [Math.cos(a) * 1.05, 0, -Math.sin(a) * 1.05]));
    around(7, 0, (a, i) => k.at(Math.sin(a) * 1.36, 5.9 - (i % 2) * 0.5, Math.cos(a) * 1.36, a, () => k.put(slab([[-0.13, -0.5], [0.13, -0.5], [0.13, 0.3], [0, 0.6], [-0.13, 0.3]], 0.2, 0.02), i % 2 ? 'black' : 'light')));
    k.at(0, 4.95, 1.66, 0, () => banner(k, 1.15, 2.2, 'skull'));
    k.at(0, 0.5, 1.8, 0, () => door(k, 0.9, 1.5));
    return;
  }
  k.put(round([[2.2, 0.4], [1.95, 1.0], [r(4), 4.0], [r(7), 7.3]], 12), 'stone');
  stones(k, [[0.6, 1.5], [-0.7, 2.1], [1.3, 2.6], [-1.4, 3.2], [0.95, 3.9], [2.2, 2.2], [-2.3, 4.2], [1.7, 4.6], [-1.0, 5.2], [3, 3.2]], r);
  k.put(round([[r(4.4) + 0.02, 0], [r(4.4) + 0.14, 0.08], [r(4.4) + 0.12, 0.28], [r(4.7), 0.34]], 12), 'stoneL', [0, 4.9, 0]);
  battlement(k, 1.98, 7.2, 10);
  // A turret behind the ledge, with a steep roof of slates.
  k.put(round([[1.12, 7.4], [1.06, 9.6], [1.16, 9.75]], 10), 'stone');
  around(4, 0, (a) => k.at(Math.sin(a) * 1.07, 8.85, Math.cos(a) * 1.07, a, () => lancet(k, 0.36, 0.95)));
  k.at(0, 9.6, 0, 0, () => spire(k, 1.24, 3.3, 10));
  k.at(0, 6.35, 1.56, 0, () => banner(k, 1.15, 2.4));
  both((s) => k.at(Math.sin(s * 1.15) * r(6.1), 6.1, Math.cos(1.15) * r(6.1), s * 1.15, () => k.put(slab([[-0.11, -0.5], [0.11, -0.5], [0.11, 0.5], [-0.11, 0.5]], 0.14, 0.02), 'black')));
  k.at(0, 0.5, 1.72, 0, () => door(k, 0.9, 1.5));
}

// ---------------------------------------------------------------- the buildings

type Build = (k: Kit, holds: Resource | null) => void;

const LOOKS: Record<BuildingKind, { high: number; build: Build }> = {
  keep: { high: 18.5, build(k) { if (k.evil) summoningPit(k); else cathedral(k); } },

  tower: { high: 14, build(k) { watchtower(k); } },

  wizard: { high: 14.6, build(k) {
    plinth(k, 3, 0.7, 14);
    const r = (y: number) => 2.1 - y * 0.11;
    k.put(round([[2.45, 0.5], [2.1, 1.2], [1.5, 5.4], [1.42, 6.4], [2.3, 7.75], [2.5, 7.9], [2.5, 8.35]], 14), 'stone');
    stones(k, [[0.75, 1.7], [-0.8, 2.3], [1.5, 2.9], [-1.6, 3.6], [0.6, 4.2], [-0.45, 3.4], [2.4, 2.4], [-2.6, 3.0], [2.9, 4.3], [-1.2, 5]], r);
    k.put(round([[1.6, 0], [1.68, 0.1], [1.62, 0.55], [1.5, 0.6]], 14), 'team', [0, 5.35, 0]);
    for (const y of [5.3, 5.88]) k.put(round([[1.66, 0], [1.72, 0.08], [1.64, 0.16]], 14), 'trim', [0, y, 0]);
    k.put(round([[2.54, 0], [2.6, 0.12], [2.52, 0.26]], 14), 'trim', [0, 8.0, 0]);
    // Ribs that carry the platform, with a glowing sign below each.
    around(4, Math.PI / 4, (a) => k.at(0, 0, 0, a, () => {
      k.put(tube([[0, 5.6, 1.5], [0, 6.7, 1.75], [0, 7.8, 2.45]], [0.2, 0.24, 0.28], 7), k.evil ? 'bone' : 'stoneL');
      k.put(slab([[0, 0.55], [0.27, 0], [0, -0.55], [-0.27, 0]], 0.2, 0.05), 'rune', [0, 3.3, r(3.3) + 0.06], [-0.1, 0, 0]);
    }));
    around(8, 0, (a, i) => {
      const [x, z] = [Math.sin(a), Math.cos(a)];
      if (k.evil) k.put(tube([[0, 0, 0], [x * 0.35, 0.65, z * 0.35], [x * 0.1, 1.5, z * 0.1]], [0.26, 0.2, 0.01], 7), i % 2 ? 'metal' : 'bone', [x * 2.2, 8.2, z * 2.2]);
      else if (i % 2) k.put(round([[0.2, 0], [0.32, 0.35], [0, 1.15]], 6), 'rune', [x * 2.2, 8.4, z * 2.2]);
      else k.put(box(0.95, 0.6, 0.42, 0.1), 'stoneL', [x * 2.22, 8.55, z * 2.22], [0, a, 0]);
    });
    k.at(0, 0.6, 2.05, 0, () => door(k, 1, 1.7));
    if (k.free) {
      // Unclaimed, there is only a crystal in a stone claw. The wizard arrives with whoever claims it.
      around(3, 0.4, (a) => k.put(tube([[Math.sin(a) * 0.9, 0, Math.cos(a) * 0.9], [Math.sin(a) * 1.25, 0.8, Math.cos(a) * 1.25], [Math.sin(a) * 0.75, 1.7, Math.cos(a) * 0.75]], [0.34, 0.26, 0.04], 7), 'stoneL', [0, 8.3, 0]));
      k.put(round([[0, 0], [0.8, 1.0], [0.72, 1.7], [0, 3]], 6), 'rune', [0, 8.7, 0]);
      return;
    }
    k.at(0, 8.35, 0, 0, () => wizard(k), 1.08);
  } },

  barracks: { high: 8, build(k) {
    floor(k, 7.6, 6.6);
    k.put(box(6.1, 1.3, 5, 0.14), 'stone', [0, 1.05, -0.1]);
    both((s) => both((e) => { for (let i = 0; i < 2; i++) k.put(box(i ? 0.7 : 0.95, 0.56, i ? 0.95 : 0.7, 0.1), 'stoneL', [s * 2.92, 0.75 + i * 0.6, -0.1 + e * 2.35]); }));
    k.put(box(5.7, 1.6, 4.6, 0.08), 'plaster', [0, 2.4, -0.1]);
    const shape = (g: number): P2[] => [[-2.85 * g, 0], [2.85 * g, 0], [0, 2.55 * g]];
    k.put(slab(shape(1), 4.6, 0.05), 'plaster', [0, 3.1, -0.1]);
    // The timber frame on the front and sides.
    both((s) => {
      k.put(box(0.36, 2, 0.36, 0.07), 'wood', [s * 2.8, 2.4, 2.15]);
      k.put(box(0.36, 2, 0.36, 0.07), 'wood', [s * 2.8, 2.4, -2.35]);
      k.put(box(0.3, 1.9, 0.3, 0.07), 'wood', [s * 1.35, 2.35, 2.22]);
      for (const z of [-0.9, 0.7]) k.put(box(0.3, 1.5, 0.3, 0.06), 'wood', [s * 2.85, 2.3, z]);
      k.at(s * 2.08, 2.35, 2.22, 0, () => pane(k, 0.55, 0.75));
      k.put(box(0.26, 1.5, 0.26, 0.05), 'wood', [s * 0.72, 4.0, 2.24], [0, 0, s * 0.62]);
    });
    k.put(box(6, 0.36, 0.4, 0.08), 'wood', [0, 3.25, 2.22]);
    gable(k, 3.7, 2.9, 2.85, 5.9);
    k.at(0, 0.5, 2.42, 0, () => door(k, 1.5, 2.1));
    // Crossed swords behind a shield over the door.
    both((s) => k.at(s * 0.05, 0, 2.55 + s * 0.05, 0, () => k.put(slab([[0, 1.25], [0.13, 1.0], [0.12, -0.75], [-0.12, -0.75], [-0.13, 1.0]], 0.12, 0.04), 'metalL', [0, 3.95, 0], [0, 0, s * 0.95])));
    k.at(0, 4.0, 2.72, 0, () => shield(k, 0.68));
    // Outside: a rack of spears, a practice dummy, and the flag.
    k.put(box(2, 0.2, 0.24, 0.05), 'wood', [-2.6, 1.25, 3.05]);
    both((s) => k.put(box(0.22, 1.5, 0.22, 0.05), 'woodD', [-2.6 + s * 0.9, 0.8, 3.05]));
    for (const x of [-3.2, -2.6, -2]) spear(k, x, 3.4, 2.3, -0.17);
    k.at(2.35, 0.3, 3.1, -0.15, () => dummy(k));
    standard(k, 3.75, 2.3, 7.2, 1.35, 2.5);
  } },

  workshop: { high: 7.4, build(k) {
    floor(k, 7.6, 6.6);
    // A shed that is open to the front, under a roof like the ram's.
    k.put(box(5.4, 2.5, 0.4, 0.08), 'woodD', [-0.6, 1.7, -2.4]);
    for (let i = 0; i < 6; i++) k.put(box(0.8, 2.6, 0.2, 0.06), i % 2 ? 'wood' : 'woodD', [-2.85 + i * 0.9, 1.7, -2.2]);
    k.put(box(0.36, 2.4, 4, 0.08), 'woodD', [-3.2, 1.6, -0.5]);
    for (let i = 0; i < 4; i++) k.put(box(0.2, 2.3, 0.86, 0.06), i % 2 ? 'woodD' : 'wood', [-3.42, 1.6, -1.95 + i * 0.97]);
    for (const x of [-3.15, 1.95]) { k.put(box(0.42, 2.6, 0.42, 0.08), 'wood', [x, 1.65, 1.5]); k.put(box(0.56, 0.36, 0.56, 0.08), 'metal', [x, 0.65, 1.5]); k.put(box(0.54, 0.26, 0.54, 0.07), 'metal', [x, 2.55, 1.5]); }
    k.put(box(5.7, 0.4, 0.4, 0.08), 'wood', [-0.6, 2.95, 1.55]);
    gable(k, 3.35, 1.95, 3.1, 5.0);
    k.at(-0.6, 3.75, 2.32, 0, () => cog(k, 0.85));
    // The forge and its chimney.
    k.put(box(1.9, 2.2, 1.9, 0.16, 0.86), 'stone', [2.75, 1.4, -1.7]);
    k.put(box(1.15, 4.4, 1.15, 0.12, 0.86), 'stone', [2.75, 3.6, -1.8]);
    for (const [x, y, z] of [[2.5, 2.9, -1.22], [3.0, 3.7, -1.24], [2.55, 4.5, -1.26], [3.26, 4.2, -1.6], [3.3, 3.2, -2]]) k.put(box(0.5, 0.32, 0.24, 0.06), 'stoneL', [x, y, z], [0, x > 3.1 ? Math.PI / 2 : 0, 0]);
    k.put(box(1.4, 0.36, 1.4, 0.1), 'stoneL', [2.75, 5.8, -1.8]);
    k.put(box(0.86, 0.1, 0.86, 0.02), 'black', [2.75, 5.97, -1.8]);
    fire(k, 2.75, 5.85, -1.8, 0.5);
    if (k.evil) both((s) => both((e) => spike(k, 2.75 + s * 0.55, 5.9, -1.8 + e * 0.55, 0.17, 0.8)));
    k.put(slab([[-0.5, 0], [0.5, 0], [0.5, 0.5], [0, 0.85], [-0.5, 0.5]], 0.3, 0.03), 'fire', [2.75, 0.75, -0.76]);
    // An anvil, a spare wheel, and the head of the next ram on its log.
    k.at(2.7, 0.35, 0.9, 0.4, () => {
      k.put(round([[0.5, 0], [0.46, 0.6]], 9), 'woodD');
      k.put(box(0.5, 0.3, 0.4, 0.06), 'metalD', [0, 0.72, 0]);
      k.put(box(1.0, 0.3, 0.5, 0.07), 'metal', [0, 0.98, 0]);
      k.put(round([[0.22, 0], [0, 0.6]], 7), 'metal', [0.48, 1.02, 0], [0, 0, -Math.PI / 2]);
    });
    k.at(3.2, 1.25, 2.7, -0.35, () => k.at(0, 0, 0, 0, () => wheel(k, 0.95)));
    k.at(-0.7, 1.35, 0.6, 0.12, () => {
      both((s) => k.put(box(1.7, 0.26, 0.3, 0.06), 'woodD', [0, -0.55, s * 1.1]));
      k.put(round([[0.52, -1.9], [0.52, 1.7]], 11), 'woodD', [0, 0, 0], [Math.PI / 2, 0, 0]);
      for (const z of [-1.2, 0, 1.2]) k.put(round([[0.55, -0.12], [0.58, -0.08], [0.58, 0.08], [0.55, 0.12]], 11), 'metal', [0, 0, z], [Math.PI / 2, 0, 0]);
      k.put(round([[0.7, 0], [0.8, 0.15], [0.76, 0.7], [0.5, 1.25], [0.32, 1.45]], 11, 2.5), 'metal', [0, 0, 1.6], [Math.PI / 2 + 0.12, 0, 0]);
      both((s) => {
        k.put(tube([[s * 0.5, 0.45, 2.0], [s * 1.05, 0.6, 1.8], [s * 1.3, 0.05, 2.0], [s * 1.1, -0.4, 2.4], [s * 0.85, -0.1, 2.7]], [0.27, 0.25, 0.2, 0.13, 0.01], 8), 'bone');
        k.put(ball(0.1, 0.12, 0.1, 6), 'light', [s * 0.48, 0.32, 2.55]);
      });
    });
    log(k, 2.6, 0.27, [-1.7, 0.62, 2.85], [0, 0, Math.PI / 2]);
    log(k, 2.4, 0.27, [-1.6, 0.6, 3.35], [0, 0.1, Math.PI / 2]);
  } },

  storehouse: { high: 5.8, build(k) {
    plinth(k, 3.4, 0.45, 14);
    k.put(box(4.2, 0.8, 3.4, 0.12), 'stone', [0, 0.75, -0.6]);
    k.put(box(3.9, 1.5, 3.1, 0.08), 'woodD', [0, 1.7, -0.6]);
    k.put(slab([[-1.95, 0], [1.95, 0], [0, 1.65]], 3.1, 0.05), 'woodD', [0, 2.35, -0.6]);
    for (let i = 0; i < 5; i++) if (i !== 2) k.put(box(0.66, 1.55, 0.18, 0.05), i % 2 ? 'wood' : 'woodD', [(i - 2) * 0.76, 1.7, 0.98]);
    both((s) => { k.put(box(0.34, 2, 0.34, 0.07), 'wood', [s * 1.95, 1.7, 0.95]); for (let i = 0; i < 4; i++) k.put(box(0.16, 1.5, 0.68, 0.05), i % 2 ? 'woodD' : 'wood', [s * 1.98, 1.7, -1.8 + i * 0.76]); });
    k.put(box(4.2, 0.3, 0.34, 0.07), 'wood', [0, 2.5, 1.0]);
    gable(k, 2.65, 2.0, 2.2, 3.9);
    k.at(0, 0.42, 0.98, 0, () => door(k, 1.2, 1.6));
    k.at(0, 3.15, 1.12, 0, () => { k.put(round([[0.5, 0], [0.5, 0.12], [0.4, 0.18]], 10), 'trim', [0, 0, 0], [Math.PI / 2, 0, 0]); sack(k, 0, -0.28, 0.2, 0.26); });
    // Something of everything that is brought here.
    crate(k, -1.65, 0.4, 1.75, 0.95, 0.25);
    for (const [x, y, z] of [[-1.9, 1.4, 1.6], [-1.45, 1.42, 1.95], [-1.5, 1.4, 1.5], [-1.85, 1.38, 2.0], [-1.65, 1.68, 1.75]]) k.put(ball(0.26, 0.25, 0.26, 8), 'food', [x, y, z]);
    for (const [x, y] of [[-0.35, 0.68], [0.25, 0.68], [-0.05, 1.18]]) log(k, 1.5, 0.27, [x, y, 2.2], [Math.PI / 2, 0, 0]);
    k.at(1.65, 0.4, 1.75, -0.3, () => {
      k.put(box(1.15, 0.6, 0.85, 0.07), 'wood', [0, 0.3, 0]);
      both((s) => k.put(box(0.16, 0.66, 0.92, 0.04), 'metal', [s * 0.42, 0.32, 0]));
      for (const [x, z] of [[-0.28, 0.1], [0.05, -0.12], [0.32, 0.12], [0.02, 0.2]]) k.put(lump(0.26, 0.22, 0.26), 'nugget', [x, 0.68, z], [x * 5, z * 9, 0]);
      k.put(box(1.2, 0.2, 0.85, 0.07), 'wood', [0, 0.85, -0.5], [-1.1, 0, 0]);
    });
    barrel(k, 2.55, 0.35, 0.42, 1.05, 0.4);
    sack(k, -2.55, 0.4, 0.4, 0.45);
  } },

  mercs: { high: 7.6, build(k) {
    ground(k);
    k.at(-1.25, 0.1, -0.9, 0.5, () => tent(k, 1.75, 3.1));
    k.at(1.6, 0.1, -1.0, -0.35, () => tent(k, 1.3, 2.4));
    camp(k, 0, 1.55);
    standard(k, 0.35, -0.1, 6.5, 1.7, 2.3, 'coin');
    crate(k, 2.2, 0.1, 1.2, 0.85, 0.3);
    k.at(2.2, 0.95, 1.2, 0, () => sack(k, 0, 0, 0, 0.3));
    // Weapons for hire lean on a rail.
    k.put(box(1.5, 0.16, 0.2, 0.04), 'wood', [-2.0, 1.1, 1.35], [0, 0.55, 0]);
    both((s) => k.put(box(0.18, 1.2, 0.18, 0.04), 'woodD', [-2.0 + s * 0.6, 0.6, 1.35 - s * 0.36]));
    k.at(-1.8, 0.15, 1.6, 0.5, () => { spear(k, -0.45, 0, 1.9, -0.18); k.at(0.1, 1.55, 0, 0, () => k.put(slab([[0, 0.2], [0.13, 0.0], [0.12, -1.3], [0, -1.5], [-0.12, -1.3], [-0.13, 0]], 0.1, 0.03), 'metalL')); });
    k.at(-1.45, 0.62, 1.75, 0.5, () => shield(k, 0.5));
  } },

  raiders: { high: 7.6, build(k) {
    ground(k);
    k.at(0, 0.1, -1.2, 0, () => tent(k, 1.7, 3.0, true));
    k.at(-2.0, 0.1, 0.35, 0.6, () => tent(k, 1.0, 1.9, true));
    k.at(2.0, 0.1, 0.35, -0.6, () => tent(k, 1.0, 1.9, true));
    camp(k, 0, 1.6);
    // A horned skull over two hanging banners.
    k.put(round([[0.19, 0], [0.15, 6]], 7), 'wood', [0, 0, 0.1]);
    k.put(box(2.9, 0.22, 0.24, 0.06), 'wood', [0, 5.1, 0.12]);
    both((s) => { k.at(s * 0.85, 5.0, 0.28, 0, () => banner(k, 0.95, 1.9, 'diamond', false)); k.put(round([[0.16, 0], [0.16, 0.2]], 7), 'rope', [s * 1.35, 5.0, 0.12]); });
    k.at(0, 6.1, 0.2, 0, () => skull(k, 0.85));
    around(7, 0.45, (a, i) => { if (Math.cos(a) < 0.75) stake(k, Math.sin(a) * 2.85, Math.cos(a) * 2.85, 0.17, 1.5 + (i % 2) * 0.3, a, 0.35, 'woodD'); });
  } },

  supplies: { high: 7.6, build(k, holds) {
    ground(k);
    // A shed with a sheet of cloth for a roof. Its goods are gone once a team has been paid.
    both((s) => { k.put(round([[0.2, 0], [0.16, 3.05]], 7), 'wood', [s * 1.95, 0.1, -2.1]); k.put(round([[0.2, 0], [0.16, 2.5]], 7), 'wood', [s * 1.95, 0.1, 0.05]); });
    for (let i = 0; i < 4; i++) k.put(box(0.95, 1.7, 0.18, 0.05), i % 2 ? 'wood' : 'woodD', [-1.42 + i * 0.95, 0.98, -2.1]);
    k.put(box(4.5, 0.16, 2.85, 0.05), 'woodD', [0, 3.0, -1.05], [0.26, 0, 0]);
    for (let i = 0; i < 5; i++) k.put(box(0.88, 0.18, 2.95, 0.07), i % 2 ? 'cream' : 'team', [-1.76 + i * 0.88, 3.14, -1.05], [0.26, 0, 0]);
    for (let i = 0; i < 5; i++) k.put(slab(k.evil ? [[-0.42, 0], [0.42, 0], [0.05, -0.62]] : [[-0.42, 0], [0.42, 0], [0.42, -0.25], [0, -0.45], [-0.42, -0.25]], 0.12, 0.03), i % 2 ? 'cream' : 'team', [-1.76 + i * 0.88, 2.85, 0.4]);
    standard(k, 2.6, 0.75, 6.4, 1.4, 2.1, holds ?? 'food');
    crate(k, -1.35, 0.1, -1.2, 1, 0.1); crate(k, 1.2, 0.1, -1.25, 0.95, -0.12); crate(k, -0.1, 0.1, -1.35, 0.8, 0.2);
    barrel(k, -2.35, 1.2, 0.42, 1.05, 0.1);
    if (!k.free) return;
    if (holds === 'wood') for (const [x, y] of [[-0.95, 0.52], [0, 0.52], [0.95, 0.52], [-0.48, 1.3], [0.48, 1.3], [0, 2.08]]) log(k, 2.5, 0.45, [x, y, 1.25], [Math.PI / 2, 0, 0]);
    else for (let i = 0; i < 11; i++) {
      const ring = i < 6 ? 0 : i < 10 ? 1 : 2;
      const a = i * (ring ? TAU / 4 : TAU / 6) + ring;
      const r = [1.05, 0.58, 0][ring];
      k.put(holds === 'gold' ? lump(0.55, 0.5, 0.55) : ball(0.52, 0.5, 0.52, 9), holds === 'gold' ? 'nugget' : 'food', [Math.cos(a) * r, 0.52 + ring * 0.66, 1.25 + Math.sin(a) * r], holds === 'gold' ? [i, i * 2, 0] : [0, 0, 0]);
      if (holds !== 'gold' && i > 5) k.put(slab([[0, 0], [0.16, 0.12], [0.3, 0.04], [0.14, -0.05]], 0.06, 0.01), 'leaf', [Math.cos(a) * r, 1.02 + ring * 0.66, 1.25 + Math.sin(a) * r], [0, i, 0.3]);
    }
  } },

  guardhouse: { high: 10.6, build(k) {
    plinth(k, 3.2, 0.5, 14);
    k.put(box(4.1, 2.7, 4.1, 0.2, 0.95), 'stone', [0, 1.7, 0]);
    both((s) => both((e) => { for (let i = 0; i < 4; i++) k.put(box(i % 2 ? 0.75 : 1, 0.56, i % 2 ? 1 : 0.75, 0.1), 'stoneL', [s * 1.78, 0.75 + i * 0.6, e * 1.78]); }));
    // The upper floor is wider and of timber.
    k.put(box(4.9, 0.4, 4.9, 0.1), 'woodD', [0, 3.1, 0]);
    k.put(box(4.4, 1.8, 4.4, 0.08), 'plaster', [0, 4.1, 0]);
    around(4, 0, (a, i) => k.at(0, 0, 0, a, () => {
      both((s) => { k.put(box(0.42, 2, 0.42, 0.08), 'wood', [s * 2.15, 4.15, 2.15]); k.put(box(0.28, 1.7, 0.26, 0.05), 'wood', [s * 0.8, 4.1, 2.22]); k.put(box(0.24, 1.75, 0.2, 0.05), 'woodD', [s * 1.45, 4.1, 2.2], [0, 0, s * 0.6]); });
      k.at(0, 4.15, 2.2, 0, () => pane(k, 0.75, 0.95));
      both((s) => k.put(box(0.3, 0.95, 0.3, 0.06), 'wood', [s * 1.2, 2.75, 2.2], [0.6, 0, 0]));
      if (i) k.at(0, 2.75, 2.05, 0, () => shield(k, 0.52));
    }));
    k.put(box(4.8, 0.32, 4.8, 0.08), 'wood', [0, 5.1, 0]);
    k.at(0, 0.42, 2.08, 0, () => door(k, 1.4, 2.0));
    // A square roof in two layers.
    const cap = (r: number, y: number, h: number, paint: PaintName) => k.put(round([[r, y], [r * 1.02, y + 0.2], [r * 0.52, y + h]], 4), paint);
    cap(4.0, 5.15, 0.5, 'trim');
    cap(3.78, 5.35, 1.75, 'team');
    cap(2.36, 6.7, 0.35, 'trim');
    k.put(round([[2.2, 6.85], [2.22, 7.0], [0.3, 8.5]], 4), 'team');
    around(4, Math.PI / 4, (a) => k.at(0, 0, 0, a, () => {
      k.put(tube([[0, 5.6, 3.8], [0, 6.35, 2.9], [0, 7.1, 2.0]], [0.16, 0.15, 0.14], 6, 1), 'trim');
      k.put(tube([[0, 7.05, 2.2], [0, 7.8, 1.25], [0, 8.5, 0.3]], [0.15, 0.14, 0.12], 6, 1), 'trim');
    }));
    around(4, Math.PI / 4, (a) => {
      const [x, z] = [Math.sin(a), Math.cos(a)];
      if (k.evil) k.put(tube([[0, 0, 0], [x * 0.6, 0.1, z * 0.6], [x * 0.95, 1.05, z * 0.95]], [0.28, 0.22, 0.01], 7), 'bone', [x * 3.65, 5.5, z * 3.65], [0, 0, 0], 1.25);
      else knob(k, x * 3.9, 5.65, z * 3.9, 0.28);
    });
    k.at(0, 0, 0, 0, () => {
      k.put(round([[0.42, 8.3], [0.3, 8.65]], 8), 'metal');
      k.put(round([[0.15, 8.4], [0.12, 10.6]], 7), 'wood');
      if (k.evil) spike(k, 0, 10.5, 0, 0.17, 0.7); else knob(k, 0, 10.7, 0, 0.22);
      k.at(0, 10.25, 0.18, 0, () => banner(k, 1.6, 1.9, 'coin'));
    });
  } },
};

/** A square floor of stone slabs. */
function floor(k: Kit, w: number, d: number) {
  k.put(box(w, 0.42, d, 0.12), 'stoneD', [0, 0.21, 0]);
  for (const [x, z, a, b] of [[-w * 0.3, d * 0.42, w * 0.36, 0.8], [w * 0.06, d * 0.43, w * 0.3, 0.75], [w * 0.36, d * 0.42, w * 0.24, 0.8], [w * 0.44, d * 0.02, 0.7, d * 0.4], [-w * 0.44, 0, 0.7, d * 0.44], [w * 0.44, -d * 0.34, 0.7, d * 0.26]])
    k.put(box(a, 0.2, b, 0.06), 'stone', [x, 0.4, z]);
}
/** Trodden earth with stones around it. */
function ground(k: Kit) {
  k.put(round([[3.05, 0], [2.95, 0.16], [2.6, 0.2]], 16), 'dirt');
  around(9, 0.5, (a, i) => k.put(lump(0.3 + (i % 3) * 0.08, 0.24, 0.3), i % 2 ? 'stone' : 'stoneD', [Math.sin(a) * 2.95, 0.14, Math.cos(a) * 2.95], [i, i * 2, 0]));
}
/** A fire between logs to sit on. */
function camp(k: Kit, x: number, z: number) {
  around(7, 0, (a, i) => k.put(lump(0.22, 0.2, 0.22), i % 2 ? 'stone' : 'stoneD', [x + Math.sin(a) * 0.72, 0.22, z + Math.cos(a) * 0.72], [i, i, 0]));
  for (const a of [0.4, 1.9, 2.9]) k.put(round([[0.13, -0.6], [0.11, 0.6]], 6), 'woodD', [x, 0.34, z], [Math.PI / 2 - 0.2, a, 0, ]);
  fire(k, x, 0.3, z, 0.72);
}
/** A pointed tent whose opening looks to the front. */
function tent(k: Kit, r: number, h: number, fierce = false) {
  k.put(round([[r, 0], [r * 0.66, h * 0.3], [r * 0.34, h * 0.64], [r * 0.1, h]], 10), fierce ? 'leather' : 'hide');
  k.put(round([[r * 1.04, 0], [r * 0.98, h * 0.09], [r * 0.86, h * 0.13]], 10), 'team');
  k.put(round([[r * 0.42, h * 0.6], [r * 0.4, h * 0.64], [r * 0.13, h * 1.0]], 10), 'team');
  k.put(round([[r * 0.45, h * 0.57], [r * 0.46, h * 0.6], [r * 0.4, h * 0.64]], 10), 'trim');
  // Flaps of the opening, tied back.
  const lean = -Math.atan2(r * 0.62, h * 0.6);
  k.put(slab([[-r * 0.34, 0], [r * 0.34, 0], [0, h * 0.52]], 0.16, 0.02), 'black', [0, 0.04, r * 0.99], [lean, 0, 0]);
  both((s) => k.put(slab([[s * r * 0.5, 0], [s * r * 0.24, 0.02], [0, h * 0.56], [s * r * 0.1, h * 0.56]], 0.2, 0.04), 'cream', [0, 0.04, r * 1.0], [lean, 0, 0]));
  around(3, 0.3, (a) => k.put(round([[0.08, 0], [0.06, h * 0.28]], 6), 'wood', [Math.sin(a) * 0.05, h * 0.92, Math.cos(a) * 0.05], [Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35]));
  if (fierce) around(5, 0.63, (a) => k.put(round([[0.1, 0], [0, 0.7]], 6), 'bone', [Math.sin(a) * r * 0.98, 0, Math.cos(a) * r * 0.98], [Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5]));
}
/** Straw on a post in a helmet, to practice on. */
function dummy(k: Kit) {
  k.put(round([[0.14, 0], [0.12, 1.3]], 7), 'wood');
  k.put(round([[0.34, 0], [0.48, 0.3], [0.42, 0.85], [0.2, 1.0]], 9), 'rope', [0, 0.75, 0]);
  k.put(round([[0.47, 0], [0.5, 0.05], [0.47, 0.2]], 9), 'leather', [0, 1.0, 0]);
  k.put(box(1.9, 0.2, 0.2, 0.05), 'wood', [0, 1.5, 0]);
  k.put(ball(0.36, 0.36, 0.34, 9), 'cream', [0, 2.0, 0]);
  k.at(0, 2.08, 0, 0, () => helmet(k, 0.42));
}
/** A toothed wheel, seen from the front. */
function cog(k: Kit, r: number) {
  around(8, 0, (a) => k.put(box(r * 0.36, r * 0.4, 0.24, 0.05), 'metal', [Math.sin(a) * r, Math.cos(a) * r, 0], [0, 0, -a]));
  k.put(round([[r * 0.92, -0.14], [r * 0.92, 0.14], [r * 0.84, 0.2]], 14), 'metal', [0, 0, 0], [Math.PI / 2, 0, 0]);
  k.put(round([[r * 0.6, 0], [r * 0.6, 0.26]], 12), 'team', [0, 0, 0], [Math.PI / 2, 0, 0]);
  k.put(round([[r * 0.26, 0], [r * 0.2, 0.4]], 8), 'trim', [0, 0, 0], [Math.PI / 2, 0, 0]);
}

/** The one on top of a wizard tower, with the big head and short body of the soldiers. */
function wizard(k: Kit) {
  k.put(round([[0.98, 0], [1.02, 0.12], [0.72, 0.9], [0.6, 1.5], [0.42, 1.75]], 14), 'robe');
  k.put(round([[1.0, 0], [1.06, 0.06], [1.0, 0.24], [0.9, 0.28]], 14), 'trim', [0, 0.02, 0]);
  k.put(slab([[-0.24, 0], [0.24, 0], [0.18, 1.3], [-0.18, 1.3]], 0.14, 0.04), 'robe2', [0, 0.2, 0.86], [-0.27, 0, 0]);
  k.put(round([[0.72, 0], [0.75, 0.05], [0.72, 0.2]], 14), 'leather', [0, 0.85, 0]);
  k.put(box(0.32, 0.26, 0.14, 0.04), 'trim', [0, 0.96, 0.74]);
  // Its arms: one holds the staff, the other is raised.
  k.put(tube([[0.45, 1.5, 0.05], [0.85, 1.2, 0.3], [1.12, 1.3, 0.55]], [0.24, 0.27, 0.3], 8), 'robe');
  k.put(tube([[-0.45, 1.5, 0.05], [-0.95, 1.4, 0.35], [-1.1, 1.8, 0.65]], [0.24, 0.27, 0.3], 8), 'robe');
  k.put(ball(0.2, 0.2, 0.2, 8), 'skin', [1.16, 1.32, 0.68]);
  k.put(ball(0.2, 0.2, 0.2, 8), 'skin', [-1.12, 1.95, 0.76]);
  k.put(round([[0, 0], [0.26, 0.3], [0, 0.72]], 6), 'rune', [-1.12, 2.25, 0.78]);
  k.put(round([[0.09, 0], [0.09, 3.3]], 7), 'wood', [1.2, 0, 0.72]);
  k.put(ball(0.34, 0.4, 0.34, 9), 'rune', [1.2, 3.65, 0.72]);
  around(3, 0.5, (a) => k.put(tube([[0, 0, 0], [Math.sin(a) * 0.45, 0.3, Math.cos(a) * 0.45], [Math.sin(a) * 0.3, 0.85, Math.cos(a) * 0.3]], [0.1, 0.09, 0.02], 6), k.evil ? 'bone' : 'trim', [1.2, 3.2, 0.72]));
  // The head, its beard and its hat.
  k.put(round([[0.4, 1.65], [0.66, 1.8], [0.74, 2.2], [0.72, 2.6], [0.5, 2.85]], 14, 2.5), 'skin');
  both((s) => {
    k.put(ball(0.075, 0.12, 0.05, 7), k.evil ? 'light' : 'black', [s * 0.27, 2.33, 0.7]);
    k.put(box(0.32, 0.12, 0.14, 0.03), 'beard', [s * 0.28, 2.54, 0.72], [0, 0, k.evil ? s * 0.35 : -s * 0.1]);
    if (k.evil) k.put(tube([[0, 0, 0], [s * 0.4, 0.1, 0], [s * 0.85, 0.35, -0.1]], [0.17, 0.13, 0.01], 6), 'skin', [s * 0.66, 2.25, 0]);
    else k.put(ball(0.1, 0.18, 0.12, 7), 'skin', [s * 0.75, 2.25, 0]);
  });
  k.put(ball(0.11, 0.13, 0.15, 7), 'skin', [0, 2.17, 0.77]);
  k.put(slab([[-0.6, 0.35], [-0.32, 0.12], [0.32, 0.12], [0.6, 0.35], [0.55, -0.3], [0.2, -0.95], [0, -1.2], [-0.2, -0.95], [-0.55, -0.3]], 0.34, 0.12), 'beard', [0, 1.92, 0.68], [-0.12, 0, 0]);
  if (k.evil) both((s) => k.put(round([[0.08, 0], [0, 0.34]], 6), 'bone', [s * 0.24, 1.96, 0.88], [0.1, 0, 0]));
  k.put(round([[1.24, 2.62], [1.28, 2.7], [0.8, 2.84]], 16), 'robe');
  k.put(round([[0.76, 2.72], [0.8, 2.78], [0.74, 3.06], [0.68, 3.08]], 14), 'trim');
  k.put(tube([[0, 2.85, 0], [0, 3.5, -0.03], [-0.08, 4.05, -0.14], [-0.38, 4.4, -0.25], [-0.72, 4.28, -0.28]], [0.72, 0.5, 0.3, 0.17, 0.05], 12), 'robe');
}

/** What tower kits add: iron bands and buttresses with the first, then gold ones and crystals. */
function fitted(k: Kit, kind: 'tower' | 'wizard', level: number) {
  const best: PaintName = level > 1 ? 'gold' : 'steelD';
  const [foot, top, wide] = kind === 'tower' ? [2.3, 6.1, 1.6] : [2.5, 6.6, 1.62];
  const band = (r: number, y: number) => k.put(round([[r, 0], [r + 0.1, 0.06], [r + 0.1, 0.44], [r, 0.5]], 14), best, [0, y, 0]);
  band(foot - 0.36, 1.35);
  band(wide, top - 0.22);
  around(4, Math.PI / 4, (a) => k.at(0, 0, 0, a, () => {
    k.put(box(0.85, 3.3, 0.8, 0.12, 0.76), 'steelD', [0, 1.75, foot - 0.02], [-0.1, 0, 0]);
    k.put(box(0.95, 0.3, 0.9, 0.08), best, [0, 2.6, foot - 0.08], [-0.1, 0, 0]);
    k.put(round([[0.42, 0], [0.3, 0.4], [0, k.evil ? 1.7 : 1.2]], 8), best, [0, 3.35, foot - 0.18]);
    if (level > 1) {
      k.put(round([[0, -0.75], [0.4, -0.1], [0.34, 0.2], [0, 0.8]], 6), 'gem', [0, top + 0.2, wide + 0.55]);
      k.put(round([[0.32, 0], [0.38, 0.2], [0.24, 0.3]], 7), 'gold', [0, top - 0.5, wide + 0.55]);
    }
  }));
}

/** Every building is put together once. After that it is only drawn again. */
const built = new Map<string, THREE.BufferGeometry>();
export const isBuilt = (g: THREE.BufferGeometry) => g.userData.kept === true;

export const buildingHeight = (kind: BuildingKind) => LOOKS[kind].high;

/** `holds` is what lies in a resource camp, `level` how many kits a tower has. */
export function buildingShape(kind: BuildingKind, side: Building['team'], holds: Resource | null, level: number): THREE.BufferGeometry {
  const key = [kind, side, kind === 'supplies' ? holds : '', level].join();
  let g = built.get(key);
  if (!g) {
    const k = new Kit(side);
    LOOKS[kind].build(k, holds);
    if (level && (kind === 'tower' || kind === 'wizard')) fitted(k, kind, level);
    const name = `b-${kind}-${side}${kind === 'supplies' ? `-${holds}` : ''}${level ? `-${level}` : ''}`;
    g = k.join(name);
    if (kind === 'keep' && !g.userData.byHand) g.scale(BUILDINGS.keep.radius / 6, BUILDINGS.keep.radius / 6, BUILDINGS.keep.radius / 6);
    g.userData.kept = true;
    built.set(key, g);
  }
  return g;
}
export const buildingBody = (...a: Parameters<typeof buildingShape>) => softMesh(buildingShape(...a));

/** Puts all of them together ahead of time, a few with each call, so that nobody waits for one in the middle of a match. */
export const ahead = (Object.keys(LOOKS) as BuildingKind[]).flatMap((kind) => (['good', 'evil', 'neutral'] as const).flatMap((side) =>
  (kind === 'supplies' ? ['food', 'wood', 'gold'] as const : [null]).flatMap((holds) => (kind === 'tower' || kind === 'wizard' ? [0, 1, 2] : [0]).map((level) => [kind, side, holds, level] as const))))
  .filter(([kind, side, , level]) => (side !== 'neutral' || (!level && ['wizard', 'mercs', 'raiders', 'supplies', 'guardhouse'].includes(kind))));
export function buildAhead(most: number) { for (const a of ahead.splice(0, most)) buildingShape(...a); }

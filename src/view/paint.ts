// Paints the ground of the board. Nothing in here needs the page, so a worker can do it while the menu is open.

import {
  BASES, FORT, FORTS, GATE_SITES, HALF, HALFWAY_SITES, PLOTS, TOWER_SITES, dist, distToLine, groundAt, openness, type Ground, type Point,
} from '../sim/map';

export const SIZE = HALF * 2;
/** How many pixels the picture has along each side. */
export const PICTURE = 2816;

/** How many dots the lists of what lies where have along each side. */
export const PLAN = 1024;

/** Paved circles: where the bases, towers and plots stand. The fountains bring their own floor. */
export const DISCS = [
  ...Object.values(BASES).map((p) => ({ ...p, radius: 26, spokes: 24 })),
  ...TOWER_SITES.map((p) => ({ ...p, radius: 12.5, spokes: 12 })),
  ...[...GATE_SITES, ...HALFWAY_SITES].map((p) => ({ ...p, radius: 12, spokes: 12 })),
  ...PLOTS.map((p) => ({ ...p, radius: 7.5, spokes: 8 })),
];

/** How much of the ground around a point is of one kind, 0 to 1. */
const share = (kind: Ground) => (p: Point) => {
  let n = 0;
  const reach = [-2.2, -0.8, 0.8, 2.2];
  for (const dx of reach) for (const dz of reach) if (groundAt(p.x + dx, p.z + dz) === kind) n++;
  return n / 16;
};

/** Values worked out once per board unit, then read back smoothly in between. */
export class Field {
  private v = new Float32Array((SIZE + 1) ** 2);
  constructor(f: (p: Point) => number) {
    for (let j = 0; j <= SIZE; j++) for (let i = 0; i <= SIZE; i++) this.v[j * (SIZE + 1) + i] = f({ x: i - HALF, z: j - HALF });
  }
  at(x: number, z: number): number {
    const fx = Math.max(0, Math.min(SIZE - 0.001, x + HALF));
    const fz = Math.max(0, Math.min(SIZE - 0.001, z + HALF));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const [u, w] = [fx - i, fz - j];
    const k = j * (SIZE + 1) + i;
    const v = this.v;
    return (v[k] * (1 - u) + v[k + 1] * u) * (1 - w) + (v[k + SIZE + 1] * (1 - u) + v[k + SIZE + 2] * u) * w;
  }
}

export const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

/** Stone rings and spokes on a paved circle. */
function paving(under: number[], d: (typeof DISCS)[number], x: number, z: number): number[] {
  const r = Math.hypot(x - d.x, z - d.z);
  const evil = d.x > d.z;
  const stone = evil ? [122, 104, 109] : [198, 187, 154];
  const joint = evil ? [89, 74, 80] : [156, 143, 112];
  const angle = (Math.atan2(z - d.z, x - d.x) / (Math.PI * 2)) * d.spokes;
  const toSpoke = (Math.abs(angle - Math.round(angle)) / d.spokes) * Math.PI * 2 * r;
  const toRing = Math.min(...[1, 0.7, 0.4].map((s) => Math.abs(r - d.radius * s)));
  const line = r < d.radius * 0.4 ? toRing : Math.min(toRing, toSpoke);
  const rim = smooth(0.75, 0.45, Math.abs(r - d.radius + 0.45));
  return mix(under, mix(mix(joint, stone, smooth(0.1, 0.3, line)), joint.map((v) => v * 0.8), rim), smooth(d.radius + 0.25, d.radius - 0.05, r));
}

/** The whole board from above, as the colors of its pixels. */
export function paintGround(size = PICTURE): Uint8ClampedArray<ArrayBuffer> {
  const openAt = new Field(openness);
  const lane = new Field(share('lane'));
  const water = new Field(share('water'));
  const base = new Field(share('base'));
  const grass = new Field(share('grass'));
  // The closest large disc and the closest small one to every board unit. The small ones lie on top.
  const layers = [DISCS.filter((d) => d.radius > 10), DISCS.filter((d) => d.radius <= 10)].map((discs) => {
    const nearest = new Int8Array(SIZE * SIZE).fill(-1);
    for (let j = 0; j < SIZE; j++) {
      for (let i = 0; i < SIZE; i++) {
        const past = discs.map((d) => dist(d, { x: i - HALF + 0.5, z: j - HALF + 0.5 }) - d.radius);
        const n = past.indexOf(Math.min(...past));
        if (past[n] < 2) nearest[j * SIZE + i] = n;
      }
    }
    return { discs, nearest };
  });
  const data = new Uint8ClampedArray(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = ((i + 0.5) / size) * SIZE - HALF;
      const z = ((j + 0.5) / size) * SIZE - HALF;
      const wobble = Math.sin(x * 0.55 + Math.sin(z * 0.4) * 2) * 0.5 + Math.sin(z * 0.7 + x * 0.23) * 0.5;
      const evil = smooth(-7, 7, (x - z) / Math.SQRT2 + wobble * 2);
      const open = openAt.at(x, z);
      // Trail, water, lane, then the high ground around them.
      let c = mix([128, 140, 84], [118, 100, 104], evil);
      c = mix(c, mix([96, 122, 62], [92, 76, 86], evil), smooth(3.6, 0.4, open + wobble * 0.7));
      c = mix(c, [64, 126, 148], smooth(0.25, 0.75, water.at(x, z) + wobble * 0.08));
      c = mix(c, mix([62, 104, 44], [84, 62, 92], evil), smooth(0.2, 0.8, grass.at(x, z)));
      c = mix(c, mix([184, 160, 116], [138, 114, 106], evil), smooth(0.3, 0.7, lane.at(x, z) + wobble * 0.06));
      c = mix(c, mix([176, 164, 132], [106, 90, 96], evil), smooth(0.3, 0.7, base.at(x, z)));
      for (const { discs, nearest } of layers) {
        const n = nearest[Math.floor(z + HALF) * SIZE + Math.floor(x + HALF)];
        if (n >= 0) c = paving(c, discs[n], x, z);
      }
      const fort = FORTS.find((f) => Math.abs(f.x - x) < FORT.radius + 2 && Math.abs(f.z - z) < FORT.radius + 2);
      if (fort) {
        // Trampled earth inside the palisade, and a dark line under it that also shows on the minimap.
        const inner = FORT.radius * Math.cos(Math.PI / 6);
        const out = Math.max(...[0, 1, 2, 3, 4, 5].map((k) => (x - fort.x) * Math.cos(fort.facing + (k * Math.PI) / 3) + (z - fort.z) * Math.sin(fort.facing + (k * Math.PI) / 3)));
        c = mix(c, mix([160, 134, 92], [116, 94, 88], evil), smooth(inner + 0.4, inner - 1.2, out + wobble * 0.5) * 0.85);
        c = mix(c, mix([88, 62, 38], [60, 44, 40], evil), smooth(1.1, 0.6, Math.min(...fort.walls.map(([a, b]) => distToLine({ x, z }, a, b)))));
      }
      const top = mix([44, 82, 42], [54, 42, 60], evil);
      const cliff = mix([104, 100, 88], [74, 64, 72], evil);
      c = mix(c, cliff, smooth(0.35, -0.1, open));
      c = mix(c, top, smooth(-1.9, -2.9, open + wobble * 0.3));
      const grain = (hash(i * 0.913 + j * 7.77) - 0.5) * 8 + wobble * 4;
      const k = (j * size + i) * 4;
      for (let n = 0; n < 3; n++) data[k + n] = c[n] + grain;
      data[k + 3] = 255;
    }
  }
  return data;
}

/** For the hand-painted ground: what lies where, as two pictures after each other. First lane, base, water and tall grass,
 *  then how open it is, whose side it is, bare earth, and how light it is. */
export function planGround(size = PLAN): Uint8Array<ArrayBuffer> {
  const openAt = new Field(openness);
  const [lane, water, base, grass] = (['lane', 'water', 'base', 'grass'] as const).map((k) => new Field(share(k)));
  const data = new Uint8Array(size * size * 8);
  const inner = FORT.radius * Math.cos(Math.PI / 6);
  for (let j = 0, k = 0; j < size; j++) {
    for (let i = 0; i < size; i++, k += 4) {
      const x = ((i + 0.5) / size) * SIZE - HALF;
      const z = ((j + 0.5) / size) * SIZE - HALF;
      const wobble = Math.sin(x * 0.55 + Math.sin(z * 0.4) * 2) * 0.5 + Math.sin(z * 0.7 + x * 0.23) * 0.5;
      const large = Math.sin(x * 0.083 + Math.sin(z * 0.061) * 2.1) * 0.5 + Math.sin(z * 0.097 + Math.sin(x * 0.047) * 1.7) * 0.5;
      data[k] = 255 * lane.at(x, z);
      data[k + 1] = 255 * base.at(x, z);
      data[k + 2] = 255 * water.at(x, z);
      data[k + 3] = 255 * grass.at(x, z);
      const b = k + size * size * 4;
      data[b] = 255 * Math.max(0, Math.min(1, (openAt.at(x, z) + 3) / 8));
      data[b + 1] = 255 * smooth(-7, 7, (x - z) / Math.SQRT2 + wobble * 2);
      // Patches worn bare along the trails, and trampled ground inside the palisades.
      let earth = smooth(0.25, 0.95, large + wobble * 0.3) * 0.75;
      const fort = FORTS.find((f) => Math.abs(f.x - x) < FORT.radius + 2 && Math.abs(f.z - z) < FORT.radius + 2);
      let light = 0.5 + large * 0.12 + wobble * 0.05;
      if (fort) {
        const out = Math.max(...[0, 1, 2, 3, 4, 5].map((n) => (x - fort.x) * Math.cos(fort.facing + (n * Math.PI) / 3) + (z - fort.z) * Math.sin(fort.facing + (n * Math.PI) / 3)));
        earth = Math.max(earth, smooth(inner + 0.9, inner - 1.4, out + wobble * 0.5));
        light -= 0.2 * smooth(2, 0.5, Math.min(...fort.walls.map(([p, q]) => distToLine({ x, z }, p, q))));
      }
      data[b + 2] = 255 * earth;
      data[b + 3] = 255 * light;
    }
  }
  return data;
}

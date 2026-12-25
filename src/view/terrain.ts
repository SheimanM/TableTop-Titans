// Turns the map into a painted board: open ground at table height, and wooded
// high ground everywhere else.

import * as THREE from 'three';
import {
  BASES, FORT, FORTS, GATE_SITES, HALF, HALFWAY_SITES, NODES, PLOTS, TOWER_SITES, dist, distToLine, groundAt, openness, type Ground, type Point,
} from '../sim/map';
import { mat } from './models';
import { fogged } from './sight';

const SIZE = HALF * 2;
/** The board is drawn in square tiles this wide. */
const TILE = 50;
/** Where the sun stands, seen from what it shines on. */
export const SUN = new THREE.Vector3(-45, 85, 30);
const SHADOW_ONLY = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

/** Paved circles: where the bases, towers and plots stand. The fountains bring their own floor. */
const DISCS = [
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
class Field {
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

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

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

export class Terrain {
  /** The painted board. The minimap uses it too. */
  readonly picture: HTMLCanvasElement;
  readonly group = new THREE.Group();
  private pen: CanvasRenderingContext2D | null = null;
  private open = new Field(openness);

  constructor() {
    this.picture = this.paint(2816);
    this.group.add(this.ground(), this.woods(), this.grass(), this.scatter());
  }

  /** The color of the ground at a place. */
  colorAt({ x, z }: Point): THREE.Color {
    this.pen ??= this.picture.getContext('2d')!;
    const at = (v: number) => Math.min(this.picture.width - 3, Math.max(0, Math.round(((v + HALF) / SIZE) * this.picture.width)));
    const { data } = this.pen.getImageData(at(x), at(z), 3, 3);
    const mean = [0, 1, 2].map((k) => data.reduce((sum, v, i) => (i % 4 === k ? sum + v : sum), 0) / (data.length / 4) / 255);
    return new THREE.Color().setRGB(mean[0], mean[1], mean[2], THREE.SRGBColorSpace);
  }

  private height(x: number, z: number): number {
    const rise = smooth(0.4, -1.9, this.open.at(x, z));
    return rise * (4.4 + Math.sin(x * 0.31) * 0.5 + Math.sin(z * 0.37 + x * 0.11) * 0.5);
  }

  private paint(size: number): HTMLCanvasElement {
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
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const x = ((i + 0.5) / size) * SIZE - HALF;
        const z = ((j + 0.5) / size) * SIZE - HALF;
        const wobble = Math.sin(x * 0.55 + Math.sin(z * 0.4) * 2) * 0.5 + Math.sin(z * 0.7 + x * 0.23) * 0.5;
        const evil = smooth(-7, 7, (x - z) / Math.SQRT2 + wobble * 2);
        const open = this.open.at(x, z);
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
        for (let n = 0; n < 3; n++) img.data[k + n] = c[n] + grain;
        img.data[k + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
  }

  /** The board in square tiles, so only the ones in view are drawn. */
  private ground(): THREE.Group {
    const map = new THREE.CanvasTexture(this.picture);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const material = fogged(new THREE.MeshStandardMaterial({ map, roughness: 1, flatShading: true }));
    const group = new THREE.Group();
    // Only slopes that face away from the sun cast a shadow, and most of the board is flat. Those few are one shape.
    const dark: number[] = [];
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let tz = -HALF; tz < HALF; tz += TILE) {
      for (let tx = -HALF; tx < HALF; tx += TILE) {
        const geo = new THREE.PlaneGeometry(TILE, TILE, TILE, TILE).rotateX(-Math.PI / 2).translate(tx + TILE / 2, 0, tz + TILE / 2);
        const p = geo.attributes.position;
        const uv = geo.attributes.uv;
        for (let i = 0; i < p.count; i++) {
          const [x, z] = [p.getX(i), p.getZ(i)];
          p.setY(i, this.height(x, z));
          uv.setXY(i, (x + HALF) / SIZE, 1 - (z + HALF) / SIZE);
        }
        geo.computeBoundingSphere();
        const mesh = new THREE.Mesh(geo, material);
        mesh.receiveShadow = true;
        const { array } = geo.index!;
        for (let i = 0; i < array.length; i += 3) {
          a.fromBufferAttribute(p, array[i]);
          b.fromBufferAttribute(p, array[i + 1]);
          c.fromBufferAttribute(p, array[i + 2]);
          const corners = [...a, ...b, ...c];
          if (b.sub(a).cross(c.sub(a)).dot(SUN) < 0) dark.push(...corners);
        }
        group.add(mesh);
      }
    }
    const caster = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(dark, 3)), SHADOW_ONLY);
    caster.geometry.computeVertexNormals(); // unused, but without them the card needs a shader just for this
    caster.castShadow = true;
    caster.raycast = () => {};
    group.add(caster);
    return group;
  }

  /** Dark thickets on the high ground. They are scenery, so they look unlike the trees you can cut. */
  private woods(): THREE.Group {
    const props: Prop[] = [];
    for (let j = 0, n = 0; j < SIZE; j += 4) {
      for (let i = 0; i < SIZE; i += 4, n++) {
        const x = i - HALF + hash(n) * 4;
        const z = j - HALF + hash(n + 0.5) * 4;
        const size = 1.3 + hash(n + 0.25) * 1.3;
        if (this.open.at(x, z) > -2.2 - size || Math.max(Math.abs(x), Math.abs(z)) > HALF - 2) continue;
        if (hash(n + 0.75) < 0.15 || NODES.some((k) => dist(k, { x, z }) < k.radius + 2)) continue;
        props.push({
          x, z, y: this.height(x, z) + size * 0.35, size, turn: [n, n * 1.7, 0],
          color: shade(x > z ? 0x4a3753 : 0x2f5a30, 0.8 + hash(n + 0.1) * 0.45),
        });
      }
    }
    return scatterTiles(new THREE.IcosahedronGeometry(1, 0), props, true);
  }

  /** Tufts of tall grass. Units walk through them. */
  private grass(): THREE.Group {
    const props: Prop[] = [];
    for (let j = 0, n = 0; j < SIZE; j++) {
      for (let i = 0; i < SIZE; i++, n++) {
        const p = { x: i - HALF + hash(n), z: j - HALF + hash(n + 0.5) };
        if (hash(n + 0.2) < 0.25 || groundAt(p.x, p.z) !== 'grass' || openness(p) < 0.3) continue;
        const size = 0.85 + hash(n + 0.7) * 0.6;
        props.push({
          ...p, y: 0.7 * size, size, turn: [(hash(n + 0.3) - 0.5) * 0.5, n, (hash(n + 0.6) - 0.5) * 0.5],
          color: shade(p.x > p.z ? 0x8a5f9c : 0x6fae3e, 0.8 + hash(n + 0.9) * 0.4),
        });
      }
    }
    return scatterTiles(new THREE.ConeGeometry(0.42, 1.7, 4), props, false);
  }

  /** Pebbles and small flowers that break up the open trails. Nothing here blocks anyone. */
  private scatter(): THREE.Group {
    const stones: Prop[] = [];
    const flowers: Prop[] = [];
    for (let j = 0, n = 7; j < SIZE; j += 3) {
      for (let i = 0; i < SIZE; i += 3, n++) {
        const x = i - HALF + hash(n) * 3;
        const z = j - HALF + hash(n + 0.5) * 3;
        const open = openness({ x, z });
        const kind = groundAt(x, z);
        // Thick along the edges of a trail, thin in the middle of it.
        if (open < 0.3 || hash(n + 0.8) > 0.75 - open * 0.11 || (kind !== 'trail' && kind !== 'water')) continue;
        const evil = x > z;
        if (kind === 'water' || hash(n + 0.4) < 0.4) {
          const size = 0.2 + hash(n + 0.3) * 0.4;
          stones.push({ x, z, y: size * 0.3, size, turn: [n, n * 2, 0], color: shade(evil ? 0x7d6f7a : 0xa09c8c, 0.8 + hash(n + 0.6) * 0.4) });
        } else {
          const color = evil ? [0xc46ad0, 0x7ad0c0, 0xe06a7a][n % 3] : [0xf2e27a, 0xf0f0e6, 0xf09ab0][n % 3];
          for (let k = 0; k < 4; k++) {
            const a = hash(n + k * 0.13) * Math.PI * 2;
            const r = 0.3 + hash(n + k * 0.31) * 0.7;
            flowers.push({ x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, y: 0.22, size: 0.17 + hash(n + k) * 0.1, turn: [0, k, 0], color: shade(color, 1) });
          }
        }
      }
    }
    const group = new THREE.Group();
    group.add(
      scatterTiles(new THREE.DodecahedronGeometry(1, 0), stones, false),
      scatterTiles(new THREE.OctahedronGeometry(1, 0), flowers, false),
    );
    return group;
  }
}

interface Prop extends Point { y: number; size: number; turn: [number, number, number]; color: THREE.Color }
const shade = (hex: number, by: number) => new THREE.Color(hex).multiplyScalar(by);

/** Draws many copies of one shape, grouped by tile so that only those in view are drawn. */
function scatterTiles(geo: THREE.BufferGeometry, props: Prop[], castShadow: boolean): THREE.Group {
  const tiles = new Map<string, Prop[]>();
  for (const p of props) {
    const key = `${Math.floor(p.x / TILE)},${Math.floor(p.z / TILE)}`;
    const tile = tiles.get(key);
    if (tile) tile.push(p);
    else tiles.set(key, [p]);
  }
  const group = new THREE.Group();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  for (const tile of tiles.values()) {
    const mesh = new THREE.InstancedMesh(geo, mat(0xffffff), tile.length);
    tile.forEach((p, i) => {
      q.setFromEuler(new THREE.Euler(...p.turn));
      m.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.size, p.size, p.size));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, p.color);
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

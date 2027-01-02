// Turns the map into a painted board: open ground at table height, and wooded
// high ground everywhere else.

import * as THREE from 'three';
import { HALF, NODES, dist, groundAt, openness, type Point } from '../sim/map';
import { LAND, circleStones, crown, flow, groundPaint, sprite, wrap } from './land';
import { Field, PICTURE, SIZE, hash, paintGround, planGround, smooth } from './paint';
import type { Painted } from './painter';

/** The board is drawn in square tiles this wide. */
const TILE = 50;
/** Where the sun stands, seen from what it shines on. */
export const SUN = new THREE.Vector3(-45, 85, 30);
const SHADOW_ONLY = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

export class Terrain {
  /** The board from above, for the minimap and for the color of a place. */
  readonly picture: HTMLCanvasElement;
  readonly group = new THREE.Group();
  private pen: CanvasRenderingContext2D | null = null;
  private open = new Field(openness);

  /** `painted` is what paintGround() made of it, if someone did that already. It takes a while. */
  constructor(painted: Painted | null = null) {
    this.picture = document.createElement('canvas');
    this.picture.width = this.picture.height = PICTURE;
    this.picture.getContext('2d')!.putImageData(new ImageData(painted?.picture ?? paintGround(), PICTURE, PICTURE), 0, 0);
    this.group.add(this.ground(painted?.plan ?? planGround()), circleStones(), this.woods(), this.grass(), this.scatter());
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

  /** The board in square tiles, so only the ones in view are drawn. */
  private ground(plan: Uint8Array<ArrayBuffer>): THREE.Group {
    const material = groundPaint(plan);
    const group = new THREE.Group();
    // Only slopes that face away from the sun cast a shadow, and most of the board is flat. Those few are one shape.
    const dark: number[] = [];
    const up = new THREE.Vector3();
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let tz = -HALF; tz < HALF; tz += TILE) {
      for (let tx = -HALF; tx < HALF; tx += TILE) {
        const geo = new THREE.PlaneGeometry(TILE, TILE, TILE, TILE).rotateX(-Math.PI / 2).translate(tx + TILE / 2, 0, tz + TILE / 2);
        const p = geo.attributes.position;
        const normal = geo.attributes.normal;
        for (let i = 0; i < p.count; i++) {
          const [x, z] = [p.getX(i), p.getZ(i)];
          p.setY(i, this.height(x, z));
          up.set(this.height(x - 0.5, z) - this.height(x + 0.5, z), 1, this.height(x, z - 0.5) - this.height(x, z + 0.5)).normalize();
          normal.setXYZ(i, up.x, up.y, up.z);
        }
        geo.computeBoundingSphere();
        const mesh = new THREE.Mesh(geo, material);
        mesh.receiveShadow = true;
        mesh.onBeforeRender = flow;
        const { array } = geo.index!;
        for (let i = 0; i < array.length; i += 3) {
          // Flat ground faces the sun.
          const y = p.getY(array[i]);
          if (y === p.getY(array[i + 1]) && y === p.getY(array[i + 2])) continue;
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
          x, z, y: this.height(x, z) + size * 0.35, size, turn: [0, n * 1.7, 0],
          color: shade(x > z ? 0xb0a0c0 : 0x98b898, 0.75 + hash(n + 0.1) * 0.5), evil: x > z,
        });
      }
    }
    return bySide(props, (evil, some) => scatterTiles(wrap(crown(evil ? 5 : 2, 1), 2.4), some, true, LAND.leaves[+evil]));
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
          ...p, y: 0, size, turn: [-0.35, (hash(n + 0.3) - 0.5) * 0.9, (hash(n + 0.6) - 0.5) * 0.25],
          color: shade(p.x > p.z ? 0xffe0ff : 0xe4ffa0, 1.05 + hash(n + 0.9) * 0.5), evil: p.x > p.z,
        });
      }
    }
    return bySide(props, (evil, some) => {
      const group = new THREE.Group();
      for (let k = 0; k < 3; k++) group.add(scatterTiles(sprite(k, +evil, 2, 2.5), some.filter((p) => (Math.floor(p.x / TILE) + Math.floor(p.z / TILE) + 30) % 3 === k), false, LAND.sprites));
      return group;
    });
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
          stones.push({ x, z, y: size * 0.3, size, turn: [n, n * 2, 0], color: shade(0xffffff, 1 + hash(n + 0.6) * 0.5), evil });
        } else {
          const color = evil ? [0xc46ad0, 0x7ad0c0, 0xe06a7a][n % 3] : [0xf2e27a, 0xf0f0e6, 0xf09ab0][n % 3];
          for (let k = 0; k < 4; k++) {
            const a = hash(n + k * 0.13) * Math.PI * 2;
            const r = 0.3 + hash(n + k * 0.31) * 0.7;
            flowers.push({ x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, y: 0.16 + k * 0.02, size: 0.5 + hash(n + k) * 0.25, turn: [0.35, hash(n + k * 0.7) * 6, 0], color: shade(color, 1), evil });
          }
        }
      }
    }
    const group = new THREE.Group();
    group.add(
      bySide(stones, (evil, some) => scatterTiles(wrap(new THREE.DodecahedronGeometry(1, 0), 3), some, false, LAND.rock[+evil])),
      scatterTiles(sprite(3, 0, 1, 1, true), flowers, false, LAND.sprites),
    );
    return group;
  }
}

interface Prop extends Point { y: number; size: number; turn: [number, number, number]; color: THREE.Color; evil: boolean }
const bySide = (props: Prop[], make: (evil: boolean, some: Prop[]) => THREE.Object3D) => {
  const group = new THREE.Group();
  for (const evil of [false, true]) group.add(make(evil, props.filter((p) => p.evil === evil)));
  return group;
};
const shade = (hex: number, by: number) => new THREE.Color(hex).multiplyScalar(by);

/** Draws many copies of one shape, grouped by tile so that only those in view are drawn. */
function scatterTiles(geo: THREE.BufferGeometry, props: Prop[], castShadow: boolean, material: THREE.Material): THREE.Group {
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
    const mesh = new THREE.InstancedMesh(geo, material, tile.length);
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

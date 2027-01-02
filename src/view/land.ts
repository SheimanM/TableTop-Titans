// The hand-painted ground and scenery in the style of Warcraft. The pictures are in src/assets/land.
import * as THREE from 'three';
import { asset } from './assets';
import { DISCS, PLAN } from './paint';
import { fogged } from './sight';

/** The tiles in land-ground.webp, from top to bottom. Evil's stand SIDE further down. */
const TILES = { grass: 0, earth: 1, road: 2, slabs: 3, forest: 4, cliff: 5, water: 12, leaves: 13, leavesEvil: 14, bark: 15 } as const;
const [SIDE, COUNT, PIXELS] = [6, 16, 512];
/** How many board units a tile of ground covers. */
const ACROSS = 16;

const tiles = new THREE.DataArrayTexture(null, PIXELS, PIXELS, COUNT);
tiles.colorSpace = THREE.SRGBColorSpace;
tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping;
tiles.magFilter = THREE.LinearFilter;
tiles.minFilter = THREE.LinearMipmapLinearFilter;
tiles.generateMipmaps = true;
tiles.anisotropy = 2; // the camera looks down steeply

const blank = (repeat: boolean) => {
  const t = new THREE.Texture();
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
};
/** A paint with a tile on it. `across` is how many board units the tile covers, see wrap(). */
function paint(across: number, extra: THREE.MeshStandardMaterialParameters = {}) {
  const m = fogged(new THREE.MeshStandardMaterial({ map: blank(true), roughness: 0.95, ...extra }));
  m.userData.across = across;
  return m;
}
const bright = (by: number) => new THREE.Color().setScalar(by);
/** Paints for scenery. They are empty until loadLand() is done. */
export const LAND = {
  leaves: [paint(5.5), paint(5.5)], fir: [paint(4.5, { color: bright(2.5) }), paint(4.5, { color: bright(2.1) })], rock: [paint(7), paint(7)], bark: paint(4),
  /** The same, but tinted to look ripe, dry or far away. */
  bush: [paint(4.4, { color: 0xc8e0a0 }), paint(4.4, { color: 0xb0c088 })], dry: paint(4.4, { color: 0xb08a5c }),
  sprites: fogged(new THREE.MeshStandardMaterial({ map: blank(false), roughness: 1, alphaTest: 0.45, side: THREE.DoubleSide })),
};
/** One flagstone tile for each side, for the floor of the fountains. */
export const slabs: HTMLCanvasElement[] = [];
const circles = new Map<string, THREE.Texture>();

const decode = async (name: string) => createImageBitmap(new Blob([await asset(name)], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
const fill = (m: THREE.MeshStandardMaterial, image: TexImageSource) => { const t = m.map!; t.dispose(); t.image = image; t.needsUpdate = true; };

async function bring() {
  const names = ['base', 'large', 'small'].flatMap((n) => [n, `${n}-evil`]);
  const [ground, sprites, ...round] = await Promise.all(['ground', 'sprites', ...names].map((n) => decode(`land-${n}.webp`)));
  const cut = (k: number) => {
    const c = document.createElement('canvas');
    c.width = c.height = PIXELS;
    const pen = c.getContext('2d', { willReadFrequently: true })!;
    pen.drawImage(ground, 0, -k * PIXELS);
    return { c, pen };
  };
  const all = new Uint8Array(PIXELS * PIXELS * 4 * COUNT);
  const canvases = Array.from({ length: COUNT }, (_, k) => {
    const { c, pen } = cut(k);
    all.set(pen.getImageData(0, 0, PIXELS, PIXELS).data, k * PIXELS * PIXELS * 4);
    return c;
  });
  tiles.image = { data: all, width: PIXELS, height: PIXELS, depth: COUNT };
  tiles.needsUpdate = true;
  tiles.onUpdate = () => { tiles.image.data = null as never; }; // the card has it now
  for (const side of [0, 1]) {
    fill(LAND.leaves[side], canvases[TILES.leaves + side]);
    fill(LAND.fir[side], canvases[TILES.leaves + side]);
    fill(LAND.bush[side], canvases[TILES.leaves]);
    fill(LAND.rock[side], canvases[TILES.cliff + side * SIDE]);
    slabs.push(canvases[TILES.slabs + side * SIDE]);
  }
  fill(LAND.dry, canvases[TILES.leaves]);
  fill(LAND.bark, canvases[TILES.bark]);
  LAND.sprites.map!.flipY = false;
  fill(LAND.sprites, sprites);
  round.forEach((image, i) => {
    const t = new THREE.Texture(image);
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = false;
    t.anisotropy = 8;
    t.needsUpdate = true;
    circles.set(names[i], t);
  });
}
let all: Promise<void> | null = null;
/** Has to be done before the board or a resource is put together. */
export const loadLand = () => (all ??= bring());

/** Lays a tile around a shape from the six sides of a box. The shape can't share corners. */
export function wrap(g: THREE.BufferGeometry, across: number): THREE.BufferGeometry {
  const p = g.attributes.position;
  const uv = new Float32Array(p.count * 2);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    const [x, y, z] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
    [a, b, c].forEach((v, k) => {
      const at = y > x && y > z ? [v.x, -v.z] : x > z ? [v.z, v.y] : [v.x, v.y];
      uv[(i + k) * 2] = at[0] / across + 0.13;
      uv[(i + k) * 2 + 1] = at[1] / across + 0.31;
    });
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

const plan = (data: Uint8Array<ArrayBuffer>) => {
  const t = new THREE.DataTexture(data, PLAN, PLAN, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
};
const now = { value: 0 };

/** The paint of the board. `lay` is what planGround() made of it. */
export function groundPaint(lay: Uint8Array<ArrayBuffer>): THREE.MeshStandardMaterial {
  const half = lay.length / 2;
  const plans = [plan(lay.subarray(0, half)), plan(lay.subarray(half))];
  const m = fogged(new THREE.MeshStandardMaterial({ roughness: 1 }));
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer);
    Object.assign(shader.uniforms, { tiles: { value: tiles }, planA: { value: plans[0] }, planB: { value: plans[1] }, now });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt, vOut;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position; vOut = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        precision highp sampler2DArray;
        varying vec3 vAt, vOut;
        uniform sampler2DArray tiles;
        uniform sampler2D planA, planB;
        uniform float now;
        vec2 alongX, alongY;
        vec3 tile(float k, vec2 p) { return textureGrad(tiles, vec3(p, k), alongX, alongY).rgb; }
        float tall(vec3 c) { return sqrt(dot(c, vec3(0.3, 0.59, 0.11))); }
        // Where two kinds of ground meet, what stands up in the one covers the other: blades, stones and leaves keep their shape.
        float over(float share, float high, float mid) {
          float s = share + (high - mid) * 5.0 * share * (1.0 - share);
          return smoothstep(0.36, 0.64, s);
        }
        /** A tile of Good's ground, of Evil's, or where they meet, both. */
        vec3 sided(float k, vec2 p, float evil) {
          if (evil < 0.01) return tile(k, p);
          vec3 b = tile(k + ${SIDE}.0, p);
          return evil > 0.99 ? b : mix(tile(k, p), b, over(evil, tall(b), 0.35));
        }`)
      .replace('#include <map_fragment>', `{
        vec4 A = texture2D(planA, vBoard), B = texture2D(planB, vBoard);
        float open = B.r * 8.0 - 3.0, evil = B.g;
        vec2 p = vAt.xz / ${ACROSS}.0;
        alongX = dFdx(p); alongY = dFdy(p);
        vec3 c = vec3(0.0);
        float top = smoothstep(-1.15, -1.95, open + (B.a - 0.5) * 1.6);
        float wall = smoothstep(0.42, 0.05, open + (B.a - 0.5) * 0.8);
        if (wall < 0.99) {
          // Grass, and earth where it is worn away. Nobody sees any of it under deep water.
          if (A.b < 0.97) {
          c = sided(0.0, p, evil);
          if (B.b > 0.02) { vec3 e = sided(1.0, p, evil); c = mix(c, e, over(B.b, 1.0 - tall(c), 0.5)); }
          if (A.a > 0.02) { vec3 f = sided(4.0, p, evil) * 0.8; c = mix(c, f, over(A.a, tall(f), 0.3)); }
          if (A.r > 0.02) { vec3 r = sided(2.0, p, evil); c = mix(c, r, over(A.r, tall(r), mix(0.62, 0.45, evil))); }
          if (A.g > 0.02) { vec3 s = sided(3.0, p, evil); c = mix(c, s, over(A.g, tall(s), mix(0.62, 0.36, evil))); }
          } else c = vec3(0.16, 0.2, 0.1);
          // Darker under the cliffs.
          c *= mix(0.62, 1.0, smoothstep(0.3, 2.4, open));
          if (A.b > 0.02) {
            // Shallow water over the bed, in two layers that drift across each other, with foam along the shore.
            float w = A.b + sin(vAt.x * 1.3 + now * 0.9) * sin(vAt.z * 1.1 - now * 0.7) * 0.05;
            vec3 a = tile(${TILES.water}.0, p * 0.8 + now * vec2(0.008, 0.005));
            vec3 b = tile(${TILES.water}.0, p.yx * 1.1 + vec2(0.37, 0.61) - now * vec2(0.006, 0.009));
            vec3 deep = max(a, b) * 0.7 + a * b * 1.1;
            float rocks = smoothstep(1.5, 0.35, open + (tall(a) - 0.4) * 1.6);
            deep = mix(deep, vec3(0.62, 0.84, 0.86), rocks * 0.45);
            c *= 1.0 - 0.45 * smoothstep(0.16, 0.42, w);
            c = mix(c, deep, smoothstep(0.38, 0.5, w) * mix(0.72, 0.94, smoothstep(0.45, 0.9, w)));
            float foam = smoothstep(0.06, 0.0, abs(w - 0.47 - (tall(b) - 0.42) * 0.25));
            c = mix(c, vec3(0.72, 0.9, 0.9), foam * 0.75);
          }
        }
        if (wall > 0.01) {
          // Seen from the nearest two of eight sides, or from above on a ridge.
          float around = atan(vOut.z, vOut.x) / ${(Math.PI / 4).toFixed(6)};
          float near = floor(around), part = smoothstep(0.35, 0.65, around - near);
          vec3 stepX = dFdx(vAt), stepY = dFdy(vAt), r = vec3(0.0);
          for (int i = 0; i < 2; i++) {
            float much = i == 0 ? 1.0 - part : part;
            if (much < 0.01) continue;
            float a = (near + float(i)) * ${(Math.PI / 4).toFixed(6)};
            vec2 along = vec2(-sin(a), cos(a));
            alongX = vec2(dot(stepX.xz, along), -stepX.y * 1.15) / 10.0;
            alongY = vec2(dot(stepY.xz, along), -stepY.y * 1.15) / 10.0;
            r += sided(5.0, vec2(dot(vAt.xz, along), -vAt.y * 1.15) / 10.0, evil) * much;
          }
          float flatTop = smoothstep(0.78, 0.92, normalize(vOut).y);
          if (flatTop > 0.01) { alongX = stepX.xz / 10.0; alongY = stepY.xz / 10.0; r = mix(r, sided(5.0, vAt.xz / 10.0, evil), flatTop); }
          // Lighter where the sun reaches the ledge, dark at the foot.
          r *= mix(0.6, 1.3, smoothstep(0.0, 3.6, vAt.y));
          c = mix(c, r, over(wall, tall(r), 0.4));
          if (top > 0.01) {
            alongX = dFdx(p); alongY = dFdy(p);
            vec3 f = sided(4.0, p, evil);
            float lip = over(top, tall(f), 0.28);
            c *= 1.0 - 0.5 * smoothstep(0.0, 0.3, top) * (1.0 - lip);
            c = mix(c, f * mix(1.7, 1.0, smoothstep(-1.5, -3.0, open)), lip);
          }
        }
        diffuseColor.rgb *= c * (0.72 + 0.56 * B.a);
      }`);
  };
  m.customProgramCacheKey = () => 'land';
  return m;
}
/** Keeps the water moving. */
export const flow: THREE.Object3D['onBeforeRender'] = () => { now.value = (performance.now() / 1000) % 1000; };

/** The paved circles. Each kind is one shape in many places. */
export function circleStones(): THREE.Group {
  const group = new THREE.Group();
  const flat = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const uv = flat.attributes.uv; // the pictures start at the top
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  const m = new THREE.Matrix4();
  for (const evil of [false, true]) {
    for (const [name, wide] of [['base', 26], ['large', 12.5], ['small', 7.5]] as const) {
      const here = DISCS.filter((d) => d.x > d.z === evil && (d.radius > 20 ? 26 : d.radius > 10 ? 12.5 : 7.5) === wide);
      const material = fogged(new THREE.MeshStandardMaterial({
        map: circles.get(evil ? `${name}-evil` : name), roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
      }));
      const mesh = new THREE.InstancedMesh(flat, material, here.length);
      here.forEach((d, i) => { const r = d.radius + 0.6 * (d.radius / wide); mesh.setMatrixAt(i, m.makeScale(r, 1, r).setPosition(d.x, wide === 7.5 ? 0.045 : 0.03, d.z)); });
      mesh.computeBoundingSphere();
      mesh.receiveShadow = true;
      mesh.renderOrder = wide === 7.5 ? -2 : -3;
      mesh.raycast = () => {};
      group.add(mesh);
    }
  }
  return group;
}

/** One of the pictures in land-sprites.webp, upright on the ground and leaning away from the camera, so that it shows from above. */
export function sprite(col: number, row: number, wide: number, high: number, flat = false): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(wide, high);
  if (flat) g.rotateX(-Math.PI / 2); else g.translate(0, high / 2, 0);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (col + 0.01 + uv.getX(i) * 0.98) / 4, (row + 0.99 - uv.getY(i) * 0.98) / 2);
  // Lit like the ground it grows from.
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

const wild = (n: number) => { const s = Math.sin(n * 91.7) * 43758.5453; return s - Math.floor(s); };
/** A lumpy crown of leaves, about one unit in radius. It darkens towards its foot. */
export function crown(seed = 1, detail = 2): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const lumps = Array.from({ length: 9 }, (_, i) => new THREE.Vector3(wild(seed + i) - 0.5, wild(seed + i * 3.1) * 0.9 - 0.25, wild(seed + i * 7.3) - 0.5).normalize());
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const near = Math.max(...lumps.map((l) => l.dot(v)));
    v.multiplyScalar(0.78 + 0.34 * near ** 6);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return shaded(g, -0.8, 0.7);
}
/** One layer of a fir: a cone with a ragged hem. Radius and height are about one. */
export function skirt(seed = 1, points = 9): THREE.BufferGeometry {
  const at: number[] = [];
  const hem = Array.from({ length: points * 2 }, (_, i) => {
    const a = (i / (points * 2)) * Math.PI * 2;
    const r = i % 2 ? 0.68 : 0.95 + wild(seed + i) * 0.2;
    return [Math.cos(a) * r, i % 2 ? -0.3 : -0.52 - wild(seed + i * 2) * 0.1, Math.sin(a) * r];
  });
  hem.forEach((h, i) => { const k = hem[(i + 1) % hem.length]; at.push(0, 0.5, 0, ...k, ...h, 0, -0.28, 0, ...h, ...k); });
  return shaded(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)), -0.55, 0.3);
}
/** Round normals, and dark at the foot. */
function shaded(g: THREE.BufferGeometry, low: number, high: number) {
  const p = g.attributes.position;
  const color = new Float32Array(p.count * 3);
  const normal = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    color.fill(0.55 + 0.8 * THREE.MathUtils.smoothstep(p.getY(i), low, high), i * 3, i * 3 + 3);
    v.fromBufferAttribute(p, i).setY(p.getY(i) + 0.35).normalize().toArray(normal, i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return g;
}
for (const m of [...LAND.leaves, ...LAND.fir, ...LAND.bush, LAND.dry]) m.vertexColors = true;

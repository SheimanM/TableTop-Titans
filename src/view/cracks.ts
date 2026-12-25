// Ground that splits open: dark cracks that glow for a moment, with slabs of rock pushed up along them.

import * as THREE from 'three';

type Spot = [x: number, z: number];
export type Split = { kind: 'line'; range: number; width: number; /** How far ahead it begins, if not at their feet. */ from?: number } | { kind: 'nova'; radius: number };

const [DARK, GLOW] = [0x1a100b, 0xffa040];
/** Seconds the split takes to run to its far end, and when it begins to close. */
const RUNS = 0.22;
const CLOSES = 1.3;
export const SPLIT_SECONDS = 1.9;

const some = (from: number, to: number) => from + Math.random() * (to - from);

/** A jagged line from a place, widest at its start. It stays where `fits` allows. */
function jagged(at: Spot, turn: number, length: number, fits: (p: Spot) => boolean): Spot[] {
  const path = [at];
  for (let gone = 0, side = Math.random() < 0.5 ? 1 : -1; gone < length; side = -side) {
    const step = Math.min(some(0.9, 1.6), length - gone + 0.05);
    const a = turn + side * some(0.15, 0.6);
    const [x, z] = path[path.length - 1];
    const next: Spot = [x + Math.sin(a) * step, z + Math.cos(a) * step];
    if (!fits(next)) break;
    path.push(next);
    gone += step;
  }
  return path;
}

/** Splits the ground inside a hitbox. +z points ahead for a line, and a nova has its middle at 0. Call `show` with its age in seconds. */
export function splitGround(shape: Split) {
  const long = shape.kind === 'line' ? shape.range : shape.radius;
  const from = shape.kind === 'line' ? shape.from ?? 0 : 0;
  const fits = ([x, z]: Spot) => (shape.kind === 'line' ? Math.abs(x) < shape.width / 2 && z > from && z < long : Math.hypot(x, z) < long);
  const far = ([x, z]: Spot) => shape.kind === 'line' ? Math.max(0, z - from) / (long - from) : Math.hypot(x, z) / long;

  const cracks: { path: Spot[]; wide: number }[] = [];
  const branch = (from: Spot[], turn: number, every: number, length: number) => from.forEach((p, i) => {
    if (i && i % every === 0) for (const side of [-1, 1]) cracks.push({ path: jagged(p, turn + side * some(0.6, 1.1), length * some(0.6, 1), fits), wide: 0.34 });
  });
  if (shape.kind === 'line') {
    const main = jagged([0, from + 0.6], 0, long - from, fits);
    cracks.push({ path: main, wide: 0.85 });
    // The ground bursts all around the blow itself.
    if (from) for (let i = 0; i < 7; i++) {
      const a = 0.7 + ((i + some(-0.2, 0.2)) / 6) * (Math.PI * 2 - 1.4);
      cracks.push({ path: jagged([Math.sin(a) * 0.4, from + 0.6 + Math.cos(a) * 0.4], a, some(1.3, 2.3), ([x, z]) => Math.hypot(x, z - from) < 2.8), wide: 0.5 });
    }
    branch(main, 0, 2, shape.width * 0.75);
  } else {
    for (let i = 0; i < 9; i++) {
      const a = ((i + some(-0.2, 0.2)) / 9) * Math.PI * 2;
      const main = jagged([Math.sin(a) * 0.5, Math.cos(a) * 0.5], a, long, fits);
      cracks.push({ path: main, wide: 0.75 });
      branch(main, a, 3, long * 0.32);
    }
  }

  // Triangles in the order in which the split reaches them, so that showing the first few draws it on its way out.
  const strip = (share: number, y: number, color: number) => {
    const pieces: { far: number; spots: number[] }[] = [];
    for (const { path, wide } of cracks) {
      const edge = path.map((p, i) => {
        const [a, b] = [path[Math.max(0, i - 1)], path[Math.min(path.length - 1, i + 1)]];
        const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const half = (wide * share * (1 - i / Math.max(1, path.length - 1)) ** 0.7 + 0.02) / 2;
        const [sx, sz] = [((b[1] - a[1]) / n) * half, (-(b[0] - a[0]) / n) * half];
        return [p[0] + sx, y, p[1] + sz, p[0] - sx, y, p[1] - sz];
      });
      for (let i = 1; i < path.length; i++) {
        const [a, b] = [edge[i - 1], edge[i]];
        pieces.push({ far: far(path[i]), spots: [...a.slice(0, 3), ...a.slice(3), ...b.slice(0, 3), ...b.slice(0, 3), ...a.slice(3), ...b.slice(3)] });
      }
    }
    pieces.sort((a, b) => a.far - b.far);
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pieces.flatMap((p) => p.spots), 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, forceSinglePass: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    return { mesh, paint: mesh.material, open: (reach: number) => geo.setDrawRange(0, pieces.filter((p) => p.far <= reach).length * 6) };
  };
  const dark = strip(1, 0.2, DARK);
  const glow = strip(0.45, 0.23, GLOW);
  glow.mesh.renderOrder = 1;

  // Slabs along both sides of the wide cracks, tilted away from them.
  const slabs = cracks.filter((c) => c.wide > 0.5).flatMap(({ path }) => path.slice(1).flatMap((p, i) => {
    const turn = Math.atan2(p[0] - path[i][0], p[1] - path[i][1]);
    return [-1, 1].map((side) => {
      const out = some(0.6, 0.95) * side;
      const at: Spot = [p[0] + Math.cos(turn) * out, p[1] - Math.sin(turn) * out];
      return { at, far: far(at), size: some(0.32, 0.68), turn: new THREE.Quaternion().setFromEuler(new THREE.Euler(some(-0.3, 0.3), turn + some(-0.4, 0.4), -side * some(0.4, 0.9), 'YXZ')) };
    }).filter((s) => fits(s.at));
  }));
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0).scale(0.85, 0.6, 1), new THREE.MeshStandardMaterial({ color: 0x8b7a68, roughness: 0.95, flatShading: true }), slabs.length);
  rocks.frustumCulled = false;
  rocks.castShadow = true;
  slabs.forEach((s, i) => rocks.setColorAt(i, new THREE.Color().setScalar(0.65 + ((i * 7) % 10) / 18)));

  const root = new THREE.Group().add(dark.mesh, glow.mesh, rocks);
  const [pose, place, size] = [new THREE.Matrix4(), new THREE.Vector3(), new THREE.Vector3()];
  return {
    root,
    /** Where rock breaks through between two ages, for dust. */
    breaks: (from: number, to: number) => slabs.filter((s) => s.far * RUNS >= from && s.far * RUNS < to).map((s) => s.at),
    show(age: number) {
      const closing = Math.min(1, Math.max(0, (age - CLOSES) / (SPLIT_SECONDS - CLOSES)));
      dark.open(age / RUNS);
      glow.open(age / RUNS);
      dark.paint.opacity = 0.92 * (1 - closing);
      glow.paint.opacity = Math.max(0, 1 - age / 1.1);
      slabs.forEach((s, i) => {
        const up = Math.min(1, Math.max(0, (age - s.far * RUNS) / 0.1));
        // They jump up a little too far, settle, and sink again at the end.
        const high = up < 1 ? up * 1.25 : 1 + 0.25 * Math.max(0, 1 - (age - s.far * RUNS - 0.1) / 0.12);
        place.set(s.at[0], s.size * (high * 0.55 - 0.45) - closing * s.size, s.at[1]);
        rocks.setMatrixAt(i, pose.compose(place, s.turn, size.setScalar(up ? s.size : 0)));
      });
      rocks.instanceMatrix.needsUpdate = true;
    },
  };
}

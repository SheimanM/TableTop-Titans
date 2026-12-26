// Flat shapes with a bright edge that lie on the ground: ranges and hitboxes. They point along +z.

import * as THREE from 'three';

export type Outline = Array<[number, number]>;
const paint = (color: number, opacity: number) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, forceSinglePass: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });

export function outline(points: Outline, color: number, fill = 0.13, wide = 0.16): THREE.Group {
  const root = new THREE.Group();
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  const lay = (geo: THREE.BufferGeometry, opacity: number, order: number) => {
    const m = new THREE.Mesh(geo.rotateX(-Math.PI / 2), paint(color, opacity));
    m.renderOrder = order;
    m.raycast = () => {};
    root.add(m);
  };
  if (fill) lay(new THREE.ShapeGeometry(shape), fill, 1);
  const flat: number[] = [];
  points.forEach(([x, z], i) => {
    const [nx, nz] = points[(i + 1) % points.length];
    const long = Math.hypot(nx - x, nz - z) || 1;
    const [dx, dz] = [((nx - x) / long) * wide, ((nz - z) / long) * wide];
    const a = [x - dx * 0.5 - dz, z - dz * 0.5 + dx], b = [x - dx * 0.5 + dz, z - dz * 0.5 - dx];
    const c = [nx + dx * 0.5 + dz, nz + dz * 0.5 - dx], d = [nx + dx * 0.5 - dz, nz + dz * 0.5 + dx];
    for (const p of [a, b, c, a, c, d]) flat.push(p[0], -p[1], 0);
  });
  const edge = new THREE.BufferGeometry();
  edge.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3));
  lay(edge, 0.95, 2);
  root.position.y = 0.24;
  return root;
}
export const circle = (r: number, n = 56): Outline => Array.from({ length: n }, (_, i) => [Math.sin((i / n) * Math.PI * 2) * r, Math.cos((i / n) * Math.PI * 2) * r]);
export const strip = (long: number, wide: number, from = 0): Outline => [[-wide / 2, from], [wide / 2, from], [wide / 2, long], [-wide / 2, long]];
export const wedge = (range: number, arc: number): Outline => [[0, 0], ...Array.from({ length: 33 }, (_, i): [number, number] => {
  const a = (i / 32 - 0.5) * arc;
  return [Math.sin(a) * range, Math.cos(a) * range];
})];

/** Takes a drawing off the board for good. */
export function erase(root: THREE.Object3D) {
  root.removeFromParent();
  root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
}

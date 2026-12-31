import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from 'three';
import { BUILDINGS, type BuildingKind } from '../src/sim/balance';
import { buildingHeight, buildingShape } from '../src/view/buildings';
import { ball, box, lump, round, slab, tube } from '../src/view/shapes';

/** Below zero for a shape that is inside out. */
function volume(g: BufferGeometry) {
  const p = g.attributes.position;
  let sum = 0;
  for (let i = 0; i < p.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [p.getX(i + k), p.getY(i + k), p.getZ(i + k)]);
    sum += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return sum / 6;
}

describe('building models', () => {
  it('has no piece that is inside out', () => {
    expect(volume(box(2, 3, 4, 0.1))).toBeCloseTo(24, 0);
    expect(volume(box(2, 1, 2, 0.1, 0.5))).toBeGreaterThan(1.5);
    for (const g of [
      ball(1, 1, 1), lump(1, 1, 1), round([[1, 0], [1, 2]]), round([[0, 0], [1, 1], [0, 2]]), round([[1, 0], [0.5, 0.2]], 4),
      slab([[-1, 0], [1, 0], [0, 1]], 0.3), slab([[-1, 0], [0, 1], [1, 0]], 0.3), tube([[0, 0, 0], [1, 0, 0], [1, 1, 0]], [0.3, 0.2, 0.01]), tube([[0, 0, 0], [-1, 0, 0], [-1, 1, 0]], [0.3, 0.2, 0.01]),
    ]) expect(volume(g)).toBeGreaterThan(0.01);
  });

  it('gives every building a shape for each side, on the ground and near its own size', () => {
    for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) for (const side of ['good', 'evil', 'neutral'] as const) {
      const g = buildingShape(kind, side, kind === 'supplies' ? 'wood' : null, 0);
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      expect(min.y, `${side} ${kind}`).toBeGreaterThan(-0.4);
      expect(max.y, `${side} ${kind}`).toBeLessThan(buildingHeight(kind) + 1.2);
      expect(Math.max(-min.x, max.x, -min.z, max.z), `${side} ${kind}`).toBeLessThan(BUILDINGS[kind].radius + 1.6);
      expect(g.attributes.position.count / 3, `${side} ${kind}`).toBeLessThan(11000);
    }
  });
});

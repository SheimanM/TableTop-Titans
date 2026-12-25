// Simpler versions of the wardens and foot soldiers, for when they are small on screen, and for their shadows.
// Made by tools/lod.mjs. They use the points, colors and bones of the full model and only have fewer triangles.

import * as THREE from 'three';

/** From nearly the full shape, to one for a view from far away, to one that is only good for a shadow. */
type Lists = [near: Uint32Array, far: Uint32Array, shadow: Uint32Array];

/** Takes apart what tools/lod.mjs wrote. */
export function readSimpler(file: ArrayBuffer): Map<string, { points: number; lists: Lists }> {
  const bytes = new Uint8Array(file);
  let at = 0;
  const next = () => {
    let [x, by] = [0, 1];
    for (;;) {
      const b = bytes[at++];
      x += (b & 127) * by;
      if (b < 128) return x;
      by *= 128;
    }
  };
  const many = <T>(n: number, f: () => T) => Array.from({ length: n }, f);
  return new Map(many(next(), () => {
    const name = String.fromCharCode(...many(next(), next));
    const points = next();
    const lists = many(next(), () => {
      let was = 0;
      return Uint32Array.from(many(next(), () => { const d = next(); return (was += d % 2 ? -(d + 1) / 2 : d / 2); }));
    });
    return [name, { points, lists: lists as Lists }];
  }));
}

/** One model at every level of detail: 0 is all of it. */
export class Detail {
  private made: THREE.BufferGeometry[] = [];

  constructor(private full: THREE.BufferGeometry, private lists: Lists) {}

  /** The same points with other triangles. Behind those come the ones for the shadow, see castSimply. */
  level(n: 0 | 1 | 2): THREE.BufferGeometry {
    if (this.made[n]) return this.made[n];
    const shown = n ? this.lists[n - 1] : this.full.index!.array;
    const shadow = this.lists[2];
    const all = new Uint32Array(shown.length + shadow.length);
    all.set(shown);
    all.set(shadow, shown.length);
    const g = new THREE.BufferGeometry();
    g.attributes = this.full.attributes; // shared, also with whatever is added later
    g.setIndex(new THREE.BufferAttribute(all, 1));
    split(g, shown.length);
    g.boundingBox = this.full.boundingBox;
    g.boundingSphere = this.full.boundingSphere;
    return (this.made[n] = g);
  }

  has(g: THREE.BufferGeometry) { return g === this.full; }
}

/** The first `shown` corners are what is seen, and the rest is what casts the shadow. */
export function split(g: THREE.BufferGeometry, shown: number) {
  g.setDrawRange(0, shown);
  g.userData.shown = shown;
}
/** Makes a mesh use the second part of a split shape for its shadow. */
export function castSimply(m: THREE.Mesh) {
  m.onBeforeShadow = (_r, _o, _c, _s, g) => { if (g.userData.shown) g.setDrawRange(g.userData.shown, Infinity); };
  m.onAfterShadow = (_r, _o, _c, _s, g) => { if (g.userData.shown) g.setDrawRange(0, g.userData.shown); };
}

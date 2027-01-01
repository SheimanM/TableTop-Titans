// Thousands of joints find their place in every picture. Three.js multiplies all sixteen numbers of two matrices for each, but the
// last row of a place is always 0 0 0 1, so half of that is for nothing. The results are the same to the last digit.

import * as THREE from 'three';

/** Writes a times b to `out`, which may be neither of them. All three are places. */
export function placed(a: ArrayLike<number>, b: ArrayLike<number>, out: number[]) {
  const a0 = a[0], a1 = a[1], a2 = a[2], a4 = a[4], a5 = a[5], a6 = a[6], a8 = a[8], a9 = a[9], a10 = a[10];
  let x = b[0], y = b[1], z = b[2];
  out[0] = a0 * x + a4 * y + a8 * z; out[1] = a1 * x + a5 * y + a9 * z; out[2] = a2 * x + a6 * y + a10 * z;
  x = b[4]; y = b[5]; z = b[6];
  out[4] = a0 * x + a4 * y + a8 * z; out[5] = a1 * x + a5 * y + a9 * z; out[6] = a2 * x + a6 * y + a10 * z;
  x = b[8]; y = b[9]; z = b[10];
  out[8] = a0 * x + a4 * y + a8 * z; out[9] = a1 * x + a5 * y + a9 * z; out[10] = a2 * x + a6 * y + a10 * z;
  x = b[12]; y = b[13]; z = b[14];
  out[12] = a0 * x + a4 * y + a8 * z + a[12]; out[13] = a1 * x + a5 * y + a9 * z + a[13]; out[14] = a2 * x + a6 * y + a10 * z + a[14];
  out[3] = out[7] = out[11] = 0;
  out[15] = 1;
}

/** As in three.js 0.188, but for the multiplication. */
THREE.Object3D.prototype.updateMatrixWorld = function (this: THREE.Object3D, force?: boolean) {
  if (this.matrixAutoUpdate) this.updateMatrix();
  if (this.matrixWorldNeedsUpdate || force) {
    if (this.matrixWorldAutoUpdate) {
      if (this.parent) placed(this.parent.matrixWorld.elements, this.matrix.elements, this.matrixWorld.elements);
      else this.matrixWorld.copy(this.matrix);
    }
    this.matrixWorldNeedsUpdate = false;
    force = true;
  }
  const { children } = this;
  for (let i = 0; i < children.length; i++) children[i].updateMatrixWorld(force);
};

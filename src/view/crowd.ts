// Draws everything that looks alike in one go. Asking the graphics card for something costs a computer about the
// same whether it is one hat or a hundred, so a big army is drawn as a few crowds instead of hundreds of pieces.

import * as THREE from 'three';

const START = 32;

/** One shape, drawn wherever it is needed this frame. */
class Copies {
  mesh: THREE.InstancedMesh;
  n = 0;

  constructor(private scene: THREE.Scene, private like: THREE.Mesh, private tinted: boolean) { this.mesh = this.make(START); }

  private make(room: number) {
    const m = new THREE.InstancedMesh(this.like.geometry, this.like.material, room);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (this.tinted) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(room * 3), 3).setUsage(THREE.DynamicDrawUsage);
    m.castShadow = this.like.castShadow;
    m.renderOrder = this.like.renderOrder;
    m.frustumCulled = false; // the copies are spread all over the picture
    m.matrixAutoUpdate = false;
    m.raycast = () => {};
    this.scene.add(m);
    return m;
  }

  add(at: THREE.Matrix4, tint?: THREE.Color) {
    if (this.n === this.mesh.instanceMatrix.count) {
      const old = this.mesh;
      this.mesh = this.make(this.n * 2);
      this.mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      if (this.tinted) this.mesh.instanceColor!.array.set(old.instanceColor!.array);
      this.scene.remove(old);
      old.dispose();
    }
    at.toArray(this.mesh.instanceMatrix.array, this.n * 16);
    if (tint) tint.toArray(this.mesh.instanceColor!.array, this.n * 3);
    this.n++;
  }

  done(shaded: boolean) {
    const { mesh, n } = this;
    mesh.receiveShadow = this.like.receiveShadow && shaded;
    mesh.count = n;
    mesh.visible = n > 0;
    for (const [list, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]] as const) {
      if (!list || !n) continue;
      list.clearUpdateRanges();
      list.addUpdateRange(0, n * size);
      list.needsUpdate = true;
    }
    this.n = 0;
  }
}

/** Collects what to draw this frame. The meshes themselves stay in the scene, out of sight, so that they can still be clicked. */
export class Crowd {
  private kinds = new Map<number, Copies>();

  constructor(private scene: THREE.Scene) {}

  /** Another one like `mesh`, where `mesh` is now. Its matrix has to be up to date. */
  add(mesh: THREE.Mesh, tint?: THREE.Color) {
    const key = (mesh.geometry.id * 2 ** 24 + (mesh.material as THREE.Material).id) * 32 + mesh.renderOrder;
    let c = this.kinds.get(key);
    if (!c) this.kinds.set(key, (c = new Copies(this.scene, mesh, !!tint)));
    c.add(mesh.matrixWorld, tint);
  }

  /** `shaded` is whether shadows fall on them. */
  done(shaded: boolean) { for (const c of this.kinds.values()) c.done(shaded); }
}

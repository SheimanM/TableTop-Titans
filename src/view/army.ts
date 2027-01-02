// Draws all foot soldiers of a side in one go, each in a pose of their own. The usual way asks the graphics card
// for every single one, twice, and hands over their bones one by one.

import * as THREE from 'three';
import { castSimply } from './lod';
import { placed } from './quick';

const START = 32;
/** A matrix without its last row, which is always 0 0 0 1. */
const TEXELS = 3;

const POSE = /* glsl */`
  attribute vec4 skinIndex;
  attribute vec4 skinWeight;
  uniform highp sampler2D poses;
  mat4 bone(float n) {
    ivec2 at = ivec2(int(n) * ${TEXELS}, gl_InstanceID);
    vec4 x = texelFetch(poses, at, 0), y = texelFetch(poses, at + ivec2(1, 0), 0), z = texelFetch(poses, at + ivec2(2, 0), 0);
    return transpose(mat4(x, y, z, vec4(0.0, 0.0, 0.0, 1.0)));
  }
`;

/** Makes a paint bend whoever wears it by the row of `poses` that is theirs. */
function posed<T extends THREE.Material>(paint: T, poses: { value: THREE.DataTexture }, key = ''): T {
  const before = paint.onBeforeCompile;
  paint.onBeforeCompile = (shader, renderer) => {
    before.call(paint, shader, renderer);
    shader.uniforms.poses = poses;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${POSE}`)
      .replace('#include <skinbase_vertex>', 'mat4 pose = bone(skinIndex.x) * skinWeight.x + bone(skinIndex.y) * skinWeight.y + bone(skinIndex.z) * skinWeight.z + bone(skinIndex.w) * skinWeight.w;')
      .replace('#include <skinnormal_vertex>', 'objectNormal = mat3(pose) * objectNormal;')
      .replace('#include <skinning_vertex>', 'transformed = (pose * vec4(transformed, 1.0)).xyz;');
  };
  paint.customProgramCacheKey = () => `posed ${key} ${before}`;
  return paint;
}

const world = new THREE.Matrix4().elements as number[];

/** Everyone with the same body and paint. */
class Rank {
  private readonly bones: number;
  private room = 0;
  private poses = { value: null as unknown as THREE.DataTexture };
  private rows!: Float32Array;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly mesh: THREE.Mesh;
  private n = 0;
  /** From the body to each bone, as the model was built. Everyone with this body has the same. */
  private readonly inverses: number[][];

  constructor(scene: THREE.Scene, like: THREE.SkinnedMesh) {
    this.inverses = like.skeleton.boneInverses.map((m) => [...m.clone().multiply(like.bindMatrix).elements]);
    this.bones = like.skeleton.bones.length;
    this.grow(START);
    this.geo.attributes = like.geometry.attributes;
    this.geo.setIndex(like.geometry.index);
    this.geo.drawRange = like.geometry.drawRange;
    this.geo.userData = like.geometry.userData;
    const paint = like.material as THREE.Material;
    const mine = paint.clone();
    mine.onBeforeCompile = paint.onBeforeCompile;
    this.mesh = new THREE.Mesh(this.geo, posed(mine, this.poses, paint.customProgramCacheKey()));
    this.mesh.customDepthMaterial = posed(new THREE.MeshDepthMaterial(), this.poses);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.raycast = () => {};
    castSimply(this.mesh);
    scene.add(this.mesh);
  }

  private grow(room: number) {
    const old = this.rows;
    this.poses.value?.dispose();
    this.room = room;
    this.rows = new Float32Array(this.bones * TEXELS * 4 * room);
    if (old) this.rows.set(old);
    this.poses.value = new THREE.DataTexture(this.rows, this.bones * TEXELS, room, THREE.RGBAFormat, THREE.FloatType);
  }

  add(skin: THREE.SkinnedMesh) {
    if (this.n === this.room) this.grow(this.room * 2);
    const { bones } = skin.skeleton;
    const { inverses, rows } = this;
    let at = this.n++ * this.bones * TEXELS * 4;
    for (let i = 0; i < bones.length; i++) {
      const e = world;
      placed(bones[i].matrixWorld.elements, inverses[i], e);
      rows[at] = e[0]; rows[at + 1] = e[4]; rows[at + 2] = e[8]; rows[at + 3] = e[12];
      rows[at + 4] = e[1]; rows[at + 5] = e[5]; rows[at + 6] = e[9]; rows[at + 7] = e[13];
      rows[at + 8] = e[2]; rows[at + 9] = e[6]; rows[at + 10] = e[10]; rows[at + 11] = e[14];
      at += TEXELS * 4;
    }
  }

  done() {
    this.mesh.visible = this.n > 0;
    this.geo.instanceCount = this.n;
    if (this.n) this.poses.value.needsUpdate = true;
    this.n = 0;
  }

  shade(on: boolean) { this.mesh.receiveShadow = on; }
}

export class Army {
  private ranks = new Map<number, Rank>();

  constructor(private scene: THREE.Scene) {}

  /** One more, in the pose they have now. */
  add(skin: THREE.SkinnedMesh) {
    const key = skin.geometry.id * 2 ** 24 + (skin.material as THREE.Material).id;
    let r = this.ranks.get(key);
    if (!r) this.ranks.set(key, (r = new Rank(this.scene, skin)));
    r.add(skin);
  }

  /** `shaded` is whether shadows fall on them. */
  done(shaded: boolean) { for (const r of this.ranks.values()) { r.shade(shaded); r.done(); } }
}

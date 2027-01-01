// The mystic whelp at the center of the map: the specks that come off it, its breath and its end. They are Vesper's, see shadow.ts.
import * as THREE from 'three';
import type { Act } from './captain';
import { GLASS, SMOKE, leftBehind } from './shadow';
import { pick, Swarm } from './swarm';

const round = () => Math.random() * Math.PI * 2;
const near = (n: number) => (Math.random() - 0.5) * 2 * n;
const spot = new THREE.Vector3();
const middle = new THREE.Vector3();
/** Where it sheds: mostly off the tail and the tips of the wings. */
const SHEDS = ['roottail3', 'roottail2', 'wingtipl', 'wingtipr', 'rootbody', 'head'];
/** Seconds after its last blow until it falls apart: it has just come to rest on the ground. */
const PARTS = 1;

export class Mist {
  private specks = new Swarm(420);
  private bones: THREE.Object3D[];
  private since = 0;
  private end: Act | null = null;

  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh) {
    this.bones = SHEDS.map((n) => body.getObjectByName(n)!);
    body.add(this.specks.mesh);
  }

  /** Call each frame after the moves. */
  move(dt: number, down: boolean, moving: boolean) {
    this.body.updateWorldMatrix(true, true);
    this.since = down ? this.since + dt : 0;
    if (!this.end) this.shed(dt, moving);
    if (this.since >= PARTS && !this.end) {
      let board: THREE.Object3D = this.body;
      while (board.parent) board = board.parent;
      this.end = leftBehind(this.skin, this.body.getWorldPosition(new THREE.Vector3()));
      board.add(this.end.root);
      this.skin.visible = false;
    }
    this.end?.move(this.since - PARTS, dt);
    this.specks.move(dt);
  }

  private shed(dt: number, moving: boolean) {
    const { specks } = this;
    for (let n = specks.take('smoke', moving ? 150 : 95, dt); n > 0; n--) {
      pick(this.bones).getWorldPosition(spot);
      const [x, y, z] = [spot.x + near(0.7), spot.y + near(0.6), spot.z + near(0.7)];
      const [a, r, up, turn, flake] = [round(), 0.3 + 0.9 * Math.random(), 0.6 + 1.5 * Math.random(), near(3), Math.random() < 0.6];
      specks.send((k, out) => out.set(x + Math.cos(a + turn * k) * r * k, Math.max(0.25, y - 0.7 * k + up * k * k), z + Math.sin(a + turn * k) * r * k), 0.7 + 0.7 * Math.random(), flake ? 0.13 + 0.17 * Math.random() : 0.06 + 0.09 * Math.random(), pick(flake ? SMOKE : GLASS));
    }
    // Some rise in a slow spiral all around it.
    this.body.getWorldPosition(middle);
    const [mx, mz] = [middle.x, middle.z];
    for (let n = specks.take('spiral', 34, dt); n > 0; n--) {
      const [a, r, y, up, turn] = [round(), 2.6 + 1.6 * Math.random(), 0.3 + 2 * Math.random(), 3 + 4 * Math.random(), 1.6 + 1.2 * Math.random()];
      specks.send((k, out) => out.set(mx + Math.cos(a + turn * k) * r * (1 - 0.35 * k), y + up * k, mz + Math.sin(a + turn * k) * r * (1 - 0.35 * k)), 1.3 + 0.7 * Math.random(), 0.07 + 0.1 * Math.random(), pick(GLASS));
    }
  }

  dispose() {
    this.specks.dispose();
    if (!this.end) return;
    this.end.root.removeFromParent();
    this.end.root.traverse((o) => { if (o instanceof THREE.InstancedMesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); o.dispose(); } });
  }
}

/** How long the whelp breathes, and how long each speck is on its way. */
const [BREATHES, REACHES] = [0.36, 0.26];

/** Its breath: flakes and splinters that wind around each other on their way to whoever it is meant for, and burst there. */
export function arcane(mouth: () => THREE.Vector3 | null, goal: () => THREE.Vector3 | null, arrived: () => void): Act {
  const root = new THREE.Group();
  const specks = new Swarm(460);
  specks.carried = true;
  root.add(specks.mesh);
  const [from, to] = [mouth() ?? new THREE.Vector3(), goal() ?? new THREE.Vector3()];
  let hit = false;
  return { root, life: BREATHES + REACHES + 0.75, move: (age, dt) => {
    if (age < BREATHES) {
      from.copy(mouth() ?? from);
      to.copy(goal() ?? to);
      const [ax, ay, az, bx, by, bz] = [from.x, from.y, from.z, to.x, to.y, to.z];
      const far = Math.hypot(bx - ax, bz - az) || 1;
      const [sx, sz] = [(bz - az) / far, -(bx - ax) / far];
      for (let n = specks.take('breath', 560, dt); n > 0; n--) {
        const [a, r, turn, flake] = [round(), 0.25 + 0.95 * Math.random(), 5 + 3 * Math.random(), Math.random() < 0.5];
        specks.send((k, out) => {
          const w = r * Math.min(1, 0.15 + 1.4 * k);
          const [aside, up] = [Math.cos(a + turn * k) * w, Math.sin(a + turn * k) * w];
          out.set(ax + (bx - ax) * k + sx * aside, ay + (by - ay) * k + up, az + (bz - az) * k + sz * aside);
        }, REACHES * (0.9 + 0.35 * Math.random()), flake ? 0.2 + 0.24 * Math.random() : 0.12 + 0.18 * Math.random(), pick(flake ? SMOKE : GLASS));
      }
    }
    if (!hit && age >= REACHES) {
      hit = true;
      const { x, y, z } = to;
      for (let i = 0; i < 110; i++) {
        const [a, lift, far, flake] = [round(), near(1), 1.2 + 2.6 * Math.random(), i % 2 === 0];
        specks.send((k, out) => { const o = 1 - (1 - k) ** 2.6; out.set(x + Math.cos(a + o) * far * o, Math.max(0.25, y + lift * 1.8 * o + k), z + Math.sin(a + o) * far * o); }, 0.4 + 0.35 * Math.random(), flake ? 0.16 + 0.2 * Math.random() : 0.09 + 0.14 * Math.random(), pick(flake ? SMOKE : GLASS));
      }
      arrived();
    }
    specks.move(dt);
  } };
}

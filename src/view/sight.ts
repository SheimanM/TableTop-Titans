// What this page's player may see: their team's sight now, and enemy buildings as last seen.

import * as THREE from 'three';
import type { BuildingKind } from '../sim/balance';
import type { Building, GameState, Unit } from '../sim/game';
import { HALF, SCALE, NODES, type Point, type Team } from '../sim/map';
import { SIGHT_SIZE, canSee, isWall, seesPoint, viewerSees, viewersOf } from '../sim/sight';

export interface Remembered extends Point { id: number; kind: BuildingKind; team: Building['team']; owner: number | null; built: number; level: number; camp: number | null }

/** Shared by every material that stands on the board, so they all gray out together. */
export const seenMap = { value: null as THREE.DataTexture | null };

/** Nothing is hidden: for a scene that isn't a match. */
const ALL = new THREE.DataTexture(Uint8Array.of(255), 1, 1, THREE.RedFormat);
ALL.unpackAlignment = 1;
ALL.needsUpdate = true;
export const seeAll = () => { seenMap.value = ALL; };

/** Make a material gray out where the team can't see. */
export function fogged<T extends THREE.Material>(m: T): T {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.seenMap = seenMap;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBoard;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 onBoard = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          onBoard = instanceMatrix * onBoard;
        #endif
        vBoard = (modelMatrix * onBoard).xz / ${(HALF * 2).toFixed(1)} + 0.5;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBoard;\nuniform sampler2D seenMap;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        float gray = dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11));
        gl_FragColor.rgb = mix(vec3(0.02 + gray * 0.3), gl_FragColor.rgb, texture2D(seenMap, vBoard).r);`);
  };
  return m;
}

const REFRESH = 4; // ticks between looks at the whole board

export class TeamSight {
  /** Enemy buildings that were seen once stay on the board until someone sees that they are gone. */
  readonly known = new Map<number, Remembered>();
  /** What was left at each resource when it was last in sight. */
  readonly nodes: number[] = NODES.map((n) => n.amount);
  /** Dark where the team can't see. The minimap lays it over the board. */
  readonly shade = document.createElement('canvas');
  private team: Team = 'good';
  private state: GameState | null = null;
  private lastLook = -REFRESH;
  /** Whether any of it still has to change. */
  private fading = true;
  private goal = new Uint8Array(SIGHT_SIZE * SIGHT_SIZE);
  private shown = new Float32Array(SIGHT_SIZE * SIGHT_SIZE);
  private bytes = new Uint8Array(SIGHT_SIZE * SIGHT_SIZE);
  private map = new THREE.DataTexture(this.bytes, SIGHT_SIZE, SIGHT_SIZE, THREE.RedFormat);

  /** Only one of them can gray out the board: the one that is `onBoard`. */
  constructor(private onBoard = true) {
    this.map.minFilter = this.map.magFilter = THREE.LinearFilter;
    this.map.unpackAlignment = 1; // rows aren't padded
    this.map.needsUpdate = true;
    if (onBoard) seenMap.value = this.map;
    this.shade.width = this.shade.height = SIGHT_SIZE;
  }

  /** Forget everything, for a new match. Both teams know where the bases stand. */
  play(state: GameState, team: Team) {
    this.team = team;
    if (this.onBoard) seenMap.value = this.map; // the menu may have shown something else meanwhile
    this.known.clear();
    for (const b of state.buildings) if (b.owner === null) this.remember(b);
    NODES.forEach((n, i) => { this.nodes[i] = n.amount; });
    this.lastLook = -REFRESH;
    this.shown.fill(0);
    this.sync(state);
  }

  private remember(b: Building) {
    this.known.set(b.id, { id: b.id, kind: b.kind, team: b.team, owner: b.owner, x: b.x, z: b.z, built: b.built, level: b.level, camp: b.camp });
  }

  /** Call after each game step. */
  sync(state: GameState) {
    this.state = state;
    const standing = new Set(state.buildings.map((b) => b.id));
    // Everyone hears when a halfway tower or an outpost changes hands.
    for (const b of state.buildings) if (b.claim !== null || this.sees(b)) this.remember(b);
    for (const k of this.known.values()) if (!standing.has(k.id) && (k.team === this.team || this.seesAt(k))) this.known.delete(k.id);
    NODES.forEach((n, i) => { if (this.nodes[i] !== state.nodes[i].amount && this.seesAt(n)) this.nodes[i] = state.nodes[i].amount; });
    if (Math.abs(state.tick - this.lastLook) >= REFRESH) this.look(state);
  }

  sees(t: Unit | Building) { return !!this.state && canSee(this.state, this.team, t); }
  seesAt(p: Point) { return !!this.state && seesPoint(this.state, this.team, p); }

  private look(state: GameState) {
    this.lastLook = state.tick;
    this.fading = true;
    this.goal.fill(0);
    for (const v of viewersOf(state, this.team)) {
      const [cx, cz] = [v.square % SIGHT_SIZE, Math.floor(v.square / SIGHT_SIZE)];
      const r = Math.ceil(v.range / SCALE);
      for (let z = Math.max(0, cz - r); z <= Math.min(SIGHT_SIZE - 1, cz + r); z++) {
        for (let x = Math.max(0, cx - r); x <= Math.min(SIGHT_SIZE - 1, cx + r); x++) {
          const i = z * SIGHT_SIZE + x;
          if (this.goal[i]) continue;
          // The woods hide nothing, so all of them nearby stay in color.
          const near = (x - cx) ** 2 + (z - cz) ** 2 <= r * r;
          if (near && (isWall[i] || viewerSees(v, i))) this.goal[i] = 1;
        }
      }
    }
    const c = this.shade.getContext('2d')!;
    const img = c.createImageData(SIGHT_SIZE, SIGHT_SIZE);
    for (let i = 0; i < this.goal.length; i++) {
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 40;
      img.data[i * 4 + 3] = this.goal[i] ? 0 : 165;
    }
    c.putImageData(img, 0, 0);
  }

  /** Fade towards what is seen now, so the edge of the fog glides. */
  fade(dt: number) {
    if (!this.fading) return;
    const ease = 1 - Math.exp(-dt * 7);
    let most = 0;
    for (let i = 0; i < this.goal.length; i++) {
      const left = this.goal[i] - this.shown[i];
      if (!left) continue;
      most = Math.max(most, Math.abs(left));
      this.shown[i] = Math.abs(left) < 0.004 ? this.goal[i] : this.shown[i] + left * ease;
      this.bytes[i] = this.shown[i] * 255;
    }
    this.map.needsUpdate = true;
    this.fading = most > 0;
  }
}

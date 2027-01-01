// What a worker does and holds: the right tool for each job, the move that goes with it, and the basket that fills up.
// The model has every tool and every load at once, each on a bone of its own. Those not needed are shrunk to nothing.

import type * as THREE from 'three';
import { NODES } from '../sim/map';
import { WORKER, type Resource } from '../sim/balance';
import type { Unit } from '../sim/game';

type Tool = 'axe' | 'pick' | 'sickle' | 'hammer';
const TOOL: Record<Resource, Tool> = { wood: 'axe', gold: 'pick', food: 'sickle' };
/** The move each tool is used with, and how fast. */
const MOVE: Record<Tool, [clip: string, speed: number]> = { axe: ['Fell', 0.95], pick: ['Mine', 1.15], sickle: ['Reap', 1], hammer: ['Build', 1.2] };
const TOOLS = Object.keys(MOVE) as Tool[];
const LOADS: Resource[] = ['wood', 'gold', 'food'];
/** The run with both hands on the straps. */
const HAUL = 'Haul';
/** All moves that only workers have. */
export const TOIL_MOVES = [...Object.values(MOVE).map(([clip]) => clip), HAUL];
/** How quickly they run, so that the feet keep up with the ground. */
export const HURRY = 1.6;
/** Too small to see. */
const GONE = 1e-3;
/** Work is done from a little way off. This is how far they are drawn closer, so that the tool gets there. */
const CLOSER = { gather: 1.3, build: 0.7 };
/** How large the first armful looks next to a full basket. */
const FIRST = 0.55;

export class Toil {
  private tools: Array<[Tool, THREE.Object3D]>;
  private loads: Array<[Resource, THREE.Object3D]>;
  /** What they do right now when they stand, or null if that is nothing. */
  task: [clip: string, speed: number] | null = null;
  private loaded = false;
  /** How far they have stepped up to their work. */
  near = 0;

  constructor(body: THREE.Object3D) {
    this.tools = TOOLS.map((t) => [t, body.getObjectByName(`tool${t}`)!]);
    this.loads = LOADS.map((r) => [r, body.getObjectByName(`load${r}`)!]);
    for (const [, bone] of [...this.tools, ...this.loads]) bone.scale.setScalar(GONE);
  }

  /** The run they need: their own when there is something in the basket. */
  get run(): string | null { return this.loaded ? HAUL : null; }

  see(u: Unit, moving: boolean, dt: number) {
    const o = u.order;
    const goal = u.working ? CLOSER[o.kind === 'build' ? 'build' : 'gather'] : 0;
    this.near += (goal - this.near) * Math.min(1, dt * 7);
    const res = o.kind === 'gather' ? NODES[o.node].res : u.job;
    const tool = o.kind === 'build' ? 'hammer' : res && TOOL[res];
    this.task = u.working && tool ? MOVE[tool] : null;
    const amount = u.carry?.amount ?? 0;
    this.loaded = amount >= 1;
    // Both hands are busy on the way home.
    const held = this.loaded && moving ? null : tool;
    for (const [t, bone] of this.tools) bone.scale.setScalar(t === held ? 1 : GONE);
    for (const [r, bone] of this.loads) bone.scale.setScalar(this.loaded && u.carry!.res === r ? FIRST + (1 - FIRST) * Math.min(1, amount / WORKER.carry) : GONE);
  }
}

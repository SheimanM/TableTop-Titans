// Draws the duel behind the menu, with the same bodies and effects as in a match. All of it is rehearsed out of sight first,
// or the menu would stutter with every ability that is seen for the first time.

import * as THREE from 'three';
import { DT } from '../sim/balance';
import type { WardenId } from '../sim/wardens';
import { Duel, STAGE, type Sweep } from './duel';
import { SceneView, type Ground, type Sight } from './scene';

/** Steps of the game that a rehearsal takes, and how many of them go into one picture. */
const [STEPS, AT_ONCE] = [200, 3];

const isReady = (p: THREE.WebGLProgram) => (p as unknown as { isReady(): boolean }).isReady();

export class Bout {
  /** First everything is announced, so the card can prepare many things side by side, then it is drawn on a single pixel, and then they may come. */
  private part: 'announce' | 'draw' | 'show' = 'announce';
  private duel: Duel;
  private view: SceneView;
  private owed = 0;

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private wardens: readonly [WardenId, WardenId], colorAt: Ground['colorAt']) {
    // Nothing is hidden here.
    const sight: Sight = { sees: () => true, seesAt: () => true, sync() {}, fade() {}, nodes: [], known: new Map() };
    this.view = new SceneView(renderer.domElement, { group: new THREE.Group(), colorAt }, sight, renderer, undefined, scene);
    this.duel = this.begin(true);
    this.view.shown = false;
  }

  private begin(rehearsing: boolean) {
    this.view.play(-1, 'good');
    Object.assign(this.view.focus, STAGE);
    this.owed = 0;
    return (this.duel = new Duel(this.wardens, Math.random, rehearsing));
  }

  get shows() { return this.part === 'show'; }
  /** Where the two of them are, Good's first. */
  get places() { return this.duel.state.units.filter((u) => u.kind === 'hero'); }

  /** Does a little more of what has to be done before anyone sees them. `others` is the rest of the scene, which stays out of it. Call it before the real picture is drawn. */
  rehearse(eye: THREE.PerspectiveCamera, others: THREE.Object3D[]) {
    const { view, renderer, duel } = this;
    if (duel.state.tick >= STEPS) {
      if (this.part === 'announce' && !renderer.info.programs!.every(isReady)) return;
      this.part = this.part === 'announce' ? 'draw' : 'show';
      this.begin(this.part === 'draw');
      view.shown = this.shows;
      return;
    }
    for (let i = 0; i < AT_ONCE; i++) { duel.step(); view.sync(duel.state); }
    view.shown = true;
    const seen = others.filter((o) => o.visible);
    for (const o of seen) o.visible = false;
    view.act(duel.state, 1, DT * AT_ONCE, eye);
    if (this.part === 'announce') view.announce();
    else {
      renderer.setScissorTest(true);
      renderer.setScissor(0, 0, 1, 1);
      renderer.render(this.scene, eye);
      renderer.setScissorTest(false);
    }
    view.rest();
    for (const o of seen) o.visible = true;
    view.shown = false;
  }

  /** Lets them fight on, and tells what the soldiers around them get of it. */
  move(dt: number, eye: THREE.PerspectiveCamera): Sweep[] {
    const felt: Sweep[] = [];
    for (this.owed += dt; this.owed >= DT; this.owed -= DT) {
      felt.push(...this.duel.step());
      this.view.sync(this.duel.state);
    }
    this.view.act(this.duel.state, this.owed / DT, dt, eye);
    return felt;
  }

  /** Call after the picture. */
  rest() { this.view.rest(); }
}

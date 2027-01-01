// Gets everything ready behind the loading screen, a little at a time, so that nothing is drawn for the first time in the match.

import type { Rehearsal } from './rehearse';
import type { SceneView } from './scene';

/** Milliseconds of work at a time. In between, the bars move and messages from friends come in. */
const HELPING = 40;
/** Seconds of rehearsal behind the loading screen, after which a very slow computer does without the rest. */
const PATIENCE = 45;
/** How far the bar is once the models are here, the board is built, the rehearsal is over, and the whole board has been drawn. */
const [MODELS, BUILT, REHEARSED, BOARD] = [0.3, 0.45, 0.85, 0.95];
/** Pictures of the match itself before anyone sees it. */
const OPENING = 12;

interface Steps {
  /** Brings the models, and tells how far that is. */
  models(told: (share: number) => void): Promise<void>;
  /** Builds the board piece by piece. The first match needs it, and later ones find it ready. */
  board(): Iterable<unknown>;
  /** Null if everyone has been rehearsed already. */
  rehearsal(): Rehearsal | null;
  /** Puts the match on the board. */
  open(): void;
  /** Draws a picture of it. */
  draw(): void;
  view(): SceneView;
}

export class Loading {
  /** How much is ready, from 0 to 1. */
  share = 0;
  /** Why it can't go on. */
  problem: string | null = null;
  private steps: Generator<number>;
  private spent = 0;
  private rehearsing = false;

  constructor(private o: Steps) { this.steps = this.prepare(); }

  private *prepare() {
    yield 0; // the loading screen itself comes first
    let [here, all] = [0, false];
    this.o.models((share) => { here = share; }).then(() => { all = true; }, (e: Error) => { this.problem = e.message; });
    while (!all) yield MODELS * here;
    let built = MODELS;
    // Each piece takes a while, so the bar gets to move in between.
    for (const _ of this.o.board()) { built += (BUILT - built) / 3; yield built; yield built; }
    const rehearsal = this.o.rehearsal();
    yield BUILT;
    this.rehearsing = true;
    while (this.spent < PATIENCE && rehearsal?.next()) yield BUILT + (REHEARSED - BUILT) * rehearsal.share;
    this.rehearsing = false;
    rehearsal?.stop();
    this.o.open();
    const view = this.o.view();
    const waiting = view.waiting;
    while (view.waiting) {
      this.o.draw();
      view.settle();
      yield REHEARSED + (BOARD - REHEARSED) * (1 - view.waiting / waiting);
    }
    for (let i = 1; i <= OPENING; i++) {
      this.o.draw();
      view.settle();
      yield BOARD + (0.99 - BOARD) * (i / OPENING);
    }
  }

  /** Does a little more. */
  work() {
    if (this.share === 1 || this.problem) return;
    const from = performance.now();
    for (let now = from; now - from < HELPING; now = performance.now()) {
      const next = this.steps.next();
      if (next.done) { this.share = 1; break; }
      const stuck = next.value <= this.share;
      this.share = Math.max(this.share, next.value);
      if (stuck) break; // waiting for the graphics card, or for a model
    }
    if (!this.rehearsing) return;
    this.o.view().settle();
    this.spent += Math.min(1, (performance.now() - from) / 1000);
  }
}

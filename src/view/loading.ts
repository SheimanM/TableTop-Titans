// Gets everything ready behind the loading screen, a little at a time, so that nothing is drawn for the first time in the match.

import type { Rehearsal } from './rehearse';
import type { SceneView } from './scene';

/** Milliseconds of work at a time. In between, the bars move and messages from friends come in. */
const HELPING = 40;
/** Seconds of rehearsal behind the loading screen, after which a very slow computer does without the rest. */
const PATIENCE = 45;
/** How far the bar is once the rehearsal is over, and once the whole board has been drawn. */
const [REHEARSED, BOARD] = [0.8, 0.95];
/** Pictures of the match itself before anyone sees it. */
const OPENING = 12;

export class Loading {
  /** How much is ready, from 0 to 1. */
  share = 0;
  private steps: Generator<number>;
  private spent = 0;

  /** `open` puts the match on the board and `draw` draws a picture of it. */
  constructor(private view: SceneView, rehearsal: Rehearsal | null, open: () => void, draw: () => void) {
    this.steps = this.prepare(rehearsal, open, draw);
  }

  private *prepare(rehearsal: Rehearsal | null, open: () => void, draw: () => void) {
    yield 0; // the loading screen itself comes first
    // It has been going on since the page opened, so the bar starts from there.
    const from = rehearsal?.share ?? 0;
    while (this.spent < PATIENCE && rehearsal?.next()) yield REHEARSED * (rehearsal.share - from) / (1 - from);
    open();
    const all = this.view.waiting;
    while (this.view.waiting) {
      draw();
      this.view.settle();
      yield REHEARSED + (BOARD - REHEARSED) * (1 - this.view.waiting / all);
    }
    for (let i = 1; i <= OPENING; i++) {
      draw();
      this.view.settle();
      yield BOARD + (0.99 - BOARD) * (i / OPENING);
    }
  }

  /** Does a little more. */
  work() {
    if (this.share === 1) return;
    const from = performance.now();
    for (let now = from; now - from < HELPING; now = performance.now()) {
      const next = this.steps.next();
      if (next.done) { this.share = 1; break; }
      const stuck = next.value <= this.share;
      this.share = Math.max(this.share, next.value);
      if (stuck) break; // waiting for the graphics card
    }
    this.view.settle();
    this.spent += Math.min(1, (performance.now() - from) / 1000);
  }
}

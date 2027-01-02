// Has the ground painted in the background while the menu is open, because that takes a second or more.

import Painter from './paint.worker?worker&inline';

/** Null if it can't be done that way. Then the board paints it itself. */
export interface Painted { picture: Uint8ClampedArray<ArrayBuffer>; plan: Uint8Array<ArrayBuffer> }
export const paintAhead = () => new Promise<Painted | null>((done) => {
  try {
    const painter = new Painter();
    painter.onmessage = (e: MessageEvent<Painted>) => { done(e.data); painter.terminate(); };
    painter.onerror = (e) => { e.preventDefault(); done(null); };
  } catch { done(null); }
});

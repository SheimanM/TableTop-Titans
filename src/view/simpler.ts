// The file with the simpler versions of every model (see lod.ts), cut into one piece for each model, so that a page only takes those it needs.

/** Cuts up what tools/lod.mjs wrote. Each piece is a file of the same kind, with one model in it. */
export function splitSimpler(bytes: Uint8Array): Map<string, Uint8Array> {
  let at = 0;
  const next = () => {
    let [x, by] = [0, 1];
    for (;;) {
      const b = bytes[at++];
      x += (b & 127) * by;
      if (b < 128) return x;
      by *= 128;
    }
  };
  const pieces = new Map<string, Uint8Array>();
  for (let left = next(); left > 0; left--) {
    const from = at;
    const name = String.fromCharCode(...Array.from({ length: next() }, next));
    next(); // how many points it has
    for (let lists = next(); lists > 0; lists--) for (let n = next(); n > 0; n--) next();
    const piece = new Uint8Array(1 + at - from);
    piece[0] = 1;
    piece.set(bytes.subarray(from, at), 1);
    pieces.set(name, piece);
  }
  return pieces;
}

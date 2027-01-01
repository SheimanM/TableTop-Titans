// Makes long messages about eight times smaller on their way. Only the whole match is ever long: it goes to whoever joins, comes back, or has drifted.

/** Characters from which on a message is worth it. */
const LONG = 8000;
/** Squeezed messages that may wait to be unpacked. Honest hosts send one every two seconds at most. */
const MAX_WAITING = 4;

async function through(data: Uint8Array<ArrayBuffer>, by: CompressionStream | DecompressionStream, most: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([data]).stream().pipeThrough(by).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    // A few bytes can be made to unpack into more than a computer can hold.
    if (size > most) { void reader.cancel(); throw new Error('too long'); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/** Everything in turn, also what comes after something that takes a moment. */
function line() {
  let last = Promise.resolve();
  let waiting = 0;
  return {
    /** Runs `go` at once if nothing is under way. */
    next(go: () => void | Promise<void>) {
      if (!waiting) { const p = go(); if (!(p instanceof Promise)) return; waiting++; last = p.catch(() => {}).then(() => { waiting--; }); return; }
      waiting++;
      last = last.then(go).catch(() => {}).then(() => { waiting--; });
    },
  };
}

export interface Squeezer { send(text: string): void; receive(data: unknown): void; /** Bytes of long messages, before and after. */ saved: { from: number; to: number } }

/** `most` is how long an unpacked message may be. With 0, only plain ones are let in. `broken` hears of one that couldn't be unpacked, which an honest page never sends. */
export function squeezer(send: (data: string | ArrayBuffer) => void, receive: (text: string) => void, most: number, broken = () => {}): Squeezer {
  const [out, back] = [line(), line()];
  let packed = 0;
  const saved = { from: 0, to: 0 };
  return {
    saved,
    send(text) {
      out.next(() => {
        if (text.length < LONG || typeof CompressionStream === 'undefined') return send(text);
        const plain = new TextEncoder().encode(text);
        return through(plain, new CompressionStream('gzip'), Infinity).then((small) => { saved.from += plain.length; saved.to += small.length; send(small.buffer); }, () => send(text));
      });
    },
    receive(data) {
      if (typeof data === 'string') return back.next(() => receive(data));
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength) : null;
      // An empty message means nothing, but it still counts for whoever watches how many arrive.
      if (!most || !bytes) return back.next(() => receive(''));
      if (packed >= MAX_WAITING || bytes.length > most) return;
      packed++;
      back.next(() => through(bytes, new DecompressionStream('gzip'), most)
        .then((plain) => { packed--; receive(new TextDecoder().decode(plain)); }, () => { packed--; broken(); }));
    },
  };
}

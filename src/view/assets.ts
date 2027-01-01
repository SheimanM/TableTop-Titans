// Hands out the 3D models one at a time, when they are needed. Nothing here is part of the game's script, so the menu doesn't wait for any of it.
// The published page has them as files next to it. The page for a double-click may not open other files, so there they stand behind the script, as text.
// tools/models.ts puts them in either place.

/** Milliseconds between looks at a page that is still coming in, and before asking again for a file that didn't come. */
const [LOOKS_AGAIN, ASKS_AGAIN] = [30, 1500];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A piece of this page, once all of it is there. Null if there is none by that name. */
async function inside(name: string): Promise<string | null> {
  for (;;) {
    const whole = document.readyState !== 'loading';
    const piece = document.getElementById(name);
    // While the page is coming in, the last piece may still be growing.
    const text = piece?.textContent ?? '';
    if (piece && text.length === Number(piece.dataset.length)) {
      piece.remove(); // it is large, and nobody asks twice
      return text;
    }
    if (whole) return null;
    await wait(LOOKS_AGAIN);
  }
}

/** Where the files are and a mark for each that changes when it does, or null if they are in this page. */
let list: { from: string; files: Record<string, string> } | null | undefined;
function beside() {
  const text = document.getElementById('models')?.textContent;
  return (list ??= text ? JSON.parse(text) as NonNullable<typeof list> : null);
}

async function bring(url: string): Promise<Uint8Array<ArrayBuffer>> {
  for (let tries = 1; ; tries++) {
    try {
      const answer = await fetch(url);
      if (!answer.ok) throw new Error(`${answer.status}`);
      return new Uint8Array(await answer.arrayBuffer());
    } catch {
      if (tries === 4) throw new Error('Part of the game could not be loaded. Check your connection and try again');
      await wait(ASKS_AGAIN * tries);
    }
  }
}

/** A model, such as `footman.glb`, or its simpler versions, such as `footman.lod`. */
export async function asset(name: string): Promise<ArrayBuffer> {
  const files = beside();
  let data: Uint8Array<ArrayBuffer>;
  if (files) data = await bring(`${files.from}${name}.gz?v=${files.files[name]}`);
  else {
    const text = await inside(name);
    if (text === null) throw new Error(`This page has no ${name}`);
    const letters = atob(text);
    data = new Uint8Array(letters.length);
    for (let i = 0; i < letters.length; i++) data[i] = letters.charCodeAt(i);
  }
  // Some servers unpack such files on their own.
  return data[0] === 0x1f && data[1] === 0x8b ? unzip(data) : data.buffer;
}

export const unzip = (zipped: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> =>
  new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();

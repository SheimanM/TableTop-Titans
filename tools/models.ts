// Puts the 3D models of src/assets into a page or next to it, for src/view/assets.ts to find.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Plugin } from 'vite';
import { splitSimpler } from '../src/view/simpler.ts';

const FOLDER = fileURLToPath(new URL('../src/assets/', import.meta.url));
/** Those who march on the menu come first, and the large wardens last, because the page is read from front to back. */
const FIRST = ['footman', 'dreadsworn', 'spearman', 'spearorc', 'archer', 'archorc', 'cavalry', 'cavalorc', 'goblin', 'brute'];

/** Whose file it is: archer.glb and archer-good.webp are both the archer's. */
const owner = (name: string) => name.split(/[.-]/)[0];

function files(): Map<string, Buffer> {
  const all = new Map<string, Buffer>();
  for (const f of readdirSync(FOLDER)) if (f.endsWith('.glb.gz')) all.set(f.slice(0, -3), readFileSync(FOLDER + f));
  for (const [name, piece] of splitSimpler(gunzipSync(readFileSync(`${FOLDER}simpler.bin.gz`)))) all.set(`${name}.lod`, gzipSync(piece, { level: 9 }));
  // The pictures of the ground and the scenery.
  for (const f of readdirSync(`${FOLDER}land`)) all.set(f, gzipSync(readFileSync(`${FOLDER}land/${f}`), { level: 9 }));
  // The hand-painted looks of everyone, and the buildings with theirs.
  for (const f of readdirSync(`${FOLDER}painted`)) all.set(f, gzipSync(readFileSync(`${FOLDER}painted/${f}`), { level: 9 }));
  for (const f of readdirSync(`${FOLDER}buildings`)) {
    const data = readFileSync(`${FOLDER}buildings/${f}`);
    all.set(f.replace(/\.gz$/, ''), f.endsWith('.gz') ? data : gzipSync(data, { level: 9 }));
  }
  const rank = (name: string) => { const i = FIRST.indexOf(owner(name)); return i < 0 ? FIRST.length : i; };
  const whole = (name: string) => all.get(`${owner(name)}.glb`)?.length ?? 0;
  return new Map([...all].sort(([a], [b]) => rank(a) - rank(b) || whole(a) - whole(b) || a.localeCompare(b)));
}

interface Options {
  /** In the page itself, which then works with a double-click. Otherwise they are files next to the page. */
  inside: boolean;
  /** Where those files are, seen from the page. */
  from?: string;
  /** Whether this page brings the files along, or another one does. */
  brings?: boolean;
  /** Only these models, by name. */
  only?: readonly string[];
}

export function models({ inside, from = 'models/', brings = true, only }: Options): Plugin {
  const wanted = () => [...files()].filter(([name]) => !only || only.includes(owner(name)));
  const list = (at: string) => `<script type="application/json" id="models">${JSON.stringify({ from: at, files: Object.fromEntries(wanted().map(([name, data]) => [name, createHash('sha256').update(data).digest('hex').slice(0, 10)])) })}</script>`;
  return {
    name: 'models',
    enforce: 'post',
    configureServer(server) {
      const all = files();
      server.middlewares.use('/models/', (ask, answer, next) => {
        const data = all.get(/^\/([\w.-]+)\.gz/.exec(ask.url ?? '')?.[1] ?? '');
        if (!data) return next();
        answer.end(data);
      });
    },
    transformIndexHtml: { order: 'pre', handler: (html, { server }) => (server ? html.replace('</body>', () => `${list('/models/')}\n</body>`) : html) },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const page = bundle['index.html'];
        if (page?.type !== 'asset') throw new Error('No index.html for the models');
        let html = String(page.source);
        // The script starts as soon as the page has come in as far as itself. Everything large stands behind it.
        const script = /<script type="module"[^>]*>([\s\S]*?)<\/script>/.exec(html);
        if (!script) throw new Error('No script in index.html');
        html = html.slice(0, script.index) + html.slice(script.index + script[0].length);
        const behind = inside ? wanted().map(([name, data]) => { const text = data.toString('base64'); return `<script type="text/plain" id="${name}" data-length="${text.length}">${text}</script>`; }) : [];
        const body = [...(inside ? [] : [list(from)]), `<script type="module" async>${script[1]}</script>`, ...behind].join('\n');
        const end = html.lastIndexOf('</body>');
        page.source = `${html.slice(0, end)}${body}\n${html.slice(end)}`;
        if (!inside && brings) for (const [name, source] of wanted()) this.emitFile({ type: 'asset', fileName: `models/${name}.gz`, source });
      },
    },
  };
}

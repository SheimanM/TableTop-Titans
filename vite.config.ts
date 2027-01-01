import { createHash } from 'node:crypto';
import { defineConfig, type Plugin, type UserConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { models } from './tools/models.ts';

/** Tells the browser to run only the scripts we built, and to contact only the service that connects players, and the page's own server if it has files there. */
const lockDown = (own: boolean): Plugin => ({
  name: 'lock-down',
  enforce: 'post',
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      const page = bundle['index.html'];
      if (page?.type !== 'asset') throw new Error('No index.html to lock down');
      const html = String(page.source);
      // Models and lists are in script tags too, but those with a type like this never run.
      const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter((m) => !/type="(text\/plain|application\/json)"/.test(m[1])).map((m) => `'sha256-${createHash('sha256').update(m[2]).digest('base64')}'`);
      const rules = [
        "default-src 'none'", `script-src ${scripts.join(' ')}`, "style-src 'unsafe-inline'", 'img-src data: blob:', 'font-src data:', 'worker-src blob:',
        `connect-src ${own ? "'self' " : ''}https://0.peerjs.com wss://0.peerjs.com`, "base-uri 'none'", "form-action 'none'",
      ].join('; ');
      page.source = html.replace(/<meta charset[^>]*>/, (m) => `${m}\n<meta http-equiv="Content-Security-Policy" content="${rules}" />\n<meta name="referrer" content="no-referrer" />`);
    },
  },
});

/** `--mode file` makes one page with everything in it, which opens with a double-click. Otherwise the models are files next to the page, so a browser only fetches those it needs. */
export const page = (mode: string, place: { from?: string; brings?: boolean } = {}): UserConfig => ({
  base: './',
  assetsInclude: ['**/*.gz'],
  plugins: [viteSingleFile(), models({ inside: mode === 'file', ...place }), lockDown(mode !== 'file')],
  build: { chunkSizeWarningLimit: 2000, outDir: mode === 'file' ? 'one-file' : 'dist' },
});

export default defineConfig(({ mode }) => page(mode));

import { createHash } from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** Tells the browser to run only the scripts we built, and to contact only the service that connects players. */
const lockDown = (): Plugin => ({
  name: 'lock-down',
  enforce: 'post',
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      const page = bundle['index.html'];
      if (page?.type !== 'asset') throw new Error('No index.html to lock down');
      const html = String(page.source);
      const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
      const rules = [
        "default-src 'none'", `script-src ${scripts.join(' ')}`, "style-src 'unsafe-inline'", 'img-src data: blob:', 'worker-src blob:',
        'connect-src https://0.peerjs.com wss://0.peerjs.com', "base-uri 'none'", "form-action 'none'",
      ].join('; ');
      page.source = html.replace(/<meta charset[^>]*>/, (m) => `${m}\n<meta http-equiv="Content-Security-Policy" content="${rules}" />\n<meta name="referrer" content="no-referrer" />`);
    },
  },
});

// The build is one self-contained index.html, so it opens with a double-click.
export default defineConfig({
  base: './',
  assetsInclude: ['**/*.glb.gz'],
  plugins: [viteSingleFile(), lockDown()],
  build: { chunkSizeWarningLimit: 2000 },
});

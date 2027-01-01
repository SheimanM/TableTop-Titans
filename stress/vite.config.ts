import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { page } from '../vite.config.ts';

// Builds the stress test next to the game, so it is published as <game page>/stress/ and uses the game's models. Build the game first, because that empties the folder.
export default defineConfig(({ mode }) => {
  const base = page(mode, { from: '../models/', brings: false });
  return { ...base, root: fileURLToPath(new URL('.', import.meta.url)), build: { ...base.build, outDir: fileURLToPath(new URL(`../${base.build!.outDir}/stress`, import.meta.url)), emptyOutDir: true } };
});

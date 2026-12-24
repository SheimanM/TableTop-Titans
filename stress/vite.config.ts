import { fileURLToPath } from 'node:url';
import base from '../vite.config';

// Builds the stress test next to the game, so it is published as <game page>/stress/. Build the game first, because that empties dist.
export default { ...base, root: fileURLToPath(new URL('.', import.meta.url)), build: { ...base.build, outDir: fileURLToPath(new URL('../dist/stress', import.meta.url)), emptyOutDir: true } };

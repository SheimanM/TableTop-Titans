// node tools/portraits.mjs: takes the pictures of all wardens and mercenaries for the menu again and puts them in src/assets/portraits.json.
// Run it whenever one of their models or the color charts have changed. Needs Chrome and Playwright: CHROME and PLAYWRIGHT say where, if they aren't found.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { gunzipSync } from 'node:zlib';
import { createServer } from 'vite';

const { chromium } = createRequire(process.env.PLAYWRIGHT ?? import.meta.url)('playwright');
const assets = new URL('../src/assets/', import.meta.url);
const server = await createServer({ logLevel: 'error', server: { port: 5199 } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error(e.message));
await page.goto('http://localhost:5199/tools/portraits/index.html');
await page.waitForFunction(() => window.pictures, null, { timeout: 120_000 });
const pictures = await page.evaluate(() => window.pictures);
const all = {};
for (const [id, url] of Object.entries(pictures)) {
  // `from` marks the model it was taken from. A test compares it, so nobody forgets to come back here.
  all[id] = { from: createHash('sha256').update(gunzipSync(readFileSync(new URL(`${id}.glb.gz`, assets)))).digest('hex').slice(0, 16), picture: url.split(',')[1] };
}
writeFileSync(new URL('portraits.json', assets), JSON.stringify(all, null, 1));
console.log(Object.keys(pictures).length, 'pictures');
await browser.close();
await server.close();

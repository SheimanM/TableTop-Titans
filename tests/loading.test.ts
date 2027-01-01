import { expect, it } from 'vitest';
import { MERCS, draftMercs } from '../src/sim/balance';
import { botCommands } from '../src/sim/bot';
import { createGame, sidesOf, step } from '../src/sim/game';
import { WARDEN_IDS } from '../src/sim/wardens';
import { unzip } from '../src/view/assets';
import { EVERYONE, castOf, looksOf, newcomers } from '../src/view/cast';
import { lookOfUnit } from '../src/view/models';
import taken from '../src/assets/portraits.json';
import { portrait } from '../src/view/portraits';
import { LOOKS } from '../src/view/troops';

it('loads everyone who turns up in a match, and nobody it has no use for', () => {
  const s = createGame(sidesOf(2), ['pim', 'caelia', 'grusk', 'ellewyn'], draftMercs([null, null, null, null]));
  const looks = looksOf(castOf(s));
  expect(looks.filter((l) => (WARDEN_IDS as readonly string[]).includes(l)).sort()).toEqual(['caelia', 'ellewyn', 'grusk', 'pim']);
  expect(looks.length).toBeLessThan(Object.keys(LOOKS).length - 16);
  for (let t = 0; t < 20 * 60 * 6 && !s.winner; t++) {
    step(s, s.players.flatMap((p) => botCommands(s, p.id, 'normal')));
    for (const u of s.units) { const l = lookOfUnit(u); if (l) expect(looks).toContain(l); }
  }
}, 60_000);

it('only rehearses those who are new', () => {
  const known = new Set<string>();
  const first = castOf(createGame(sidesOf(2), ['pim', 'caelia', 'grusk', 'fenra']));
  expect(newcomers(first, known)).toEqual(first);
  for (const k of [...first.wardens, ...first.soldiers, ...first.monsters]) known.add(k);
  expect(newcomers(first, known)).toBeNull();
  const second = castOf(createGame(sidesOf(2), ['pim', 'bram', 'grusk', 'fenra']));
  expect(newcomers(second, known)).toEqual({ wardens: ['bram'], soldiers: [], monsters: [] });
  expect(looksOf(EVERYONE).sort()).toEqual(Object.keys(LOOKS).sort());
});

const files = import.meta.glob<string>('../src/assets/*.glb.gz', { query: '?inline', import: 'default', eager: true });
it('has a picture of every warden and mercenary that was taken from their model as it is now', async () => {
  for (const id of [...WARDEN_IDS, ...MERCS]) {
    expect(portrait(id), id).toMatch(/^data:image\/webp/);
    const model = await unzip(Uint8Array.from(atob(files[`../src/assets/${id}.glb.gz`].split(',')[1]), (c) => c.charCodeAt(0)));
    const mark = [...new Uint8Array(await crypto.subtle.digest('SHA-256', model))].map((b) => b.toString(16).padStart(2, '0')).join('');
    // If this fails, run tools/portraits.mjs.
    expect(taken[id].from, id).toBe(mark.slice(0, 16));
  }
});

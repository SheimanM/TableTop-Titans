import { expect, it } from 'vitest';
import { WARDENS, WARDEN_IDS } from '../src/sim/wardens';
import { unzip } from '../src/view/assets';
import { endingOf } from '../src/view/ruin';
import { TOIL_MOVES } from '../src/view/toil';
import { LOOKS, MEETS } from '../src/view/troops';

const files = import.meta.glob<string>('../src/assets/*.glb.gz', { query: '?inline', import: 'default', eager: true });
const unpack = (name: string) => unzip(Uint8Array.from(atob(files[`../src/assets/${name}.glb.gz`].split(',')[1]), (c) => c.charCodeAt(0)));

it('gives every warden a model that has all the moves they use', async () => {
  expect(Object.keys(LOOKS)).toEqual(expect.arrayContaining([...WARDEN_IDS]));
  const moves = async (model: string) => {
    const glb = await unpack(model);
    const text = new TextDecoder().decode(new Uint8Array(glb, 20, new DataView(glb).getUint32(12, true)));
    return ((JSON.parse(text) as { animations?: Array<{ name: string }> }).animations ?? []).map((a) => a.name);
  };
  // Soldiers borrow what they lack from the footman.
  const shared = await moves('footman');
  // And Evil's workers from Good's.
  const toil = await moves('worker');
  for (const [id, look] of Object.entries(LOOKS)) {
    const has = [...(await moves(id)), ...(id in WARDENS ? [] : shared), ...('toils' in look ? toil : [])];
    const needs = [look.stand, 'floats' in look ? look.floats.clip : 'walks' in look ? look.walks : 'strides' in look ? look.strides.clip : 'Running_A', 'falls' in look ? look.falls : 'Death_A', ...[endingOf(id)?.clip ?? []].flat(), ...look.strikes, ...('toils' in look ? TOIL_MOVES : []), ...('spells' in look ? Object.values(look.spells).map((m) => m.clip) : [])];
    expect(needs.filter((n) => !has.includes(n)), id).toEqual([]);
  }
});

it('knows when every melee swing meets its target', () => {
  for (const [id, look] of Object.entries(LOOKS)) {
    for (const clip of look.strikes) if (/Melee|Gore/.test(clip) || !(id in WARDENS)) expect(MEETS[clip], `${id} ${clip}`).toBeGreaterThan(0);
  }
});

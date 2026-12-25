import { expect, it } from 'vitest';
import { WARDEN_IDS } from '../src/sim/wardens';
import { endingOf } from '../src/view/ruin';
import { LOOKS, MEETS, unpack } from '../src/view/troops';

it('gives every warden a model that has all the moves they use', async () => {
  expect(Object.keys(LOOKS)).toEqual(expect.arrayContaining([...WARDEN_IDS]));
  for (const [id, look] of Object.entries(LOOKS)) {
    const glb = await unpack(look.model);
    const text = new TextDecoder().decode(new Uint8Array(glb, 20, new DataView(glb).getUint32(12, true)));
    const json = JSON.parse(text) as { animations: Array<{ name: string }> };
    const has = json.animations.map((a) => a.name);
    const needs = [look.stand, 'floats' in look ? look.floats.clip : 'walks' in look ? look.walks : 'strides' in look ? look.strides.clip : 'Running_A', 'falls' in look ? look.falls : 'Death_A', ...[endingOf(id)?.clip ?? []].flat(), ...look.strikes, ...('spells' in look ? Object.values(look.spells).map((m) => m.clip) : [])];
    expect(needs.filter((n) => !has.includes(n)), id).toEqual([]);
  }
});

it('knows when every melee swing meets its target', () => {
  for (const [id, look] of Object.entries(LOOKS)) {
    for (const clip of look.strikes) if (/Melee|Gore/.test(clip)) expect(MEETS[clip], `${id} ${clip}`).toBeGreaterThan(0);
  }
});

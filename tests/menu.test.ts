import { expect, it } from 'vitest';
import { heroOf, isAlive } from '../src/sim/game';
import { WARDEN_IDS } from '../src/sim/wardens';
import { Duel, ROOM, STAGE } from '../src/view/duel';
import { ENDS, SIDES, Skirmish, type Kind } from '../src/view/skirmish';

const dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

it('never lets either side win the lane behind the menu', () => {
  const evil: Kind[] = ['footman', 'spearman', 'archer', 'cavalry', 'goblin', 'brute', 'raider', 'wolfrider', 'stalker', 'mauler'];
  const good: Kind[] = ['footman', 'spearman', 'archer', 'cavalry'];
  for (let round = 1; round <= 20; round++) {
    const s = new Skirmish(dice(round * 7919));
    // The most uneven sides there are come first.
    s.here = round <= 4 ? { good: [good[round - 1]], evil: ['mauler', 'brute', 'cavalry'] } : { good: good.slice(round % 2, 3 + (round % 2)), evil: evil.slice(round % 7, (round % 7) + 4) };
    s.begin();
    let [lull, longest, far, alone, most] = [0, 0, 0, 0, 0];
    const dt = 1 / 30;
    for (let t = 0; t < 600; t += dt) {
      s.step(dt);
      s.fighters = s.fighters.filter((f) => f.down === null || f.down < 2);
      const striking = s.fighters.some((f) => f.struck);
      if (t > 5) longest = Math.max(longest, (lull = striking ? 0 : lull + dt));
      for (const f of s.fighters) far = Math.max(far, f.x * (f.side === 'good' ? 1 : -1));
      if (SIDES.some((side) => !s.fighters.some((f) => f.side === side))) alone++;
      most = Math.max(most, s.fighters.length);
    }
    expect(far).toBeLessThan(ENDS / 2);
    expect(longest).toBeLessThan(6);
    expect(alone).toBe(0);
    expect(most).toBeLessThan(60);
  }
}, 60_000);

it.each(WARDEN_IDS.map((id, i) => [id, WARDEN_IDS[(i + 7) % 20]] as const))('lets %s and %s fight for as long as the menu is open', (a, b) => {
  const d = new Duel([a, b], dice(a.length * 104729 + b.charCodeAt(0)));
  const casts = new Set<string>();
  let hits = 0;
  for (let t = 0; t < 20 * 90; t++) {
    d.step();
    const { state } = d;
    expect(state.winner).toBeNull();
    for (const p of state.players) {
      const h = heroOf(state, p.id);
      expect(isAlive(h), `${p.warden} at ${t / 20}`).toBe(true);
      if (t > 200) { expect(Math.abs(h.x - STAGE.x)).toBeLessThanOrEqual(ROOM.x); expect(Math.abs(h.z - STAGE.z)).toBeLessThanOrEqual(ROOM.z); }
    }
    for (const e of state.events) {
      if (e.type === 'cast') casts.add(`${e.player} ${e.spell}`);
      if (e.type === 'hit') hits++;
    }
  }
  expect(casts.size).toBe(8);
  expect(hits).toBeGreaterThan(40);
});

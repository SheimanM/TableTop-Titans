import { describe, expect, it, vi } from 'vitest';

// The shipped map has none until one is placed in the map editor, so these have a map of their own.
vi.mock('../src/sim/layout', async (load) => ({ ...(await load<typeof import('../src/sim/layout')>()), EVIL_BASE: undefined, EVIL_FOUNTAIN: undefined, BOTTOM_LANE: undefined, OGRES: undefined, XP_CAMPS: [[-40, 40, 2, 2, 4, 1], [-44, 44, 1, 3]] }));

import { CAMP_RESPAWN, SOLDIERS, TICK_RATE, XP, XP_CAMP } from '../src/sim/balance';
import { blow, createGame, heroOf, step, type GameState } from '../src/sim/game';
import { CAMPS } from '../src/sim/map';
import { isGameState } from '../src/net/check';

const camps = CAMPS.filter((c) => c.kind === 'xp');
const at = (s: GameState, camp: number) => s.units.filter((u) => u.camp === camp && u.hp > 0);
const start = () => {
  const s = createGame(['good', 'good', 'evil', 'evil']);
  for (const p of s.players) heroOf(s, p.id).maxHp = heroOf(s, p.id).hp = 1e5;
  return s;
};
const put = (s: GameState, player: number, camp: number, off: number) => Object.assign(heroOf(s, player), { x: CAMPS[camp].x + off, z: CAMPS[camp].z, order: { kind: 'idle' } });

describe('experience camps', () => {
  it('hold the enemies the map names, for both sides', () => {
    const s = start();
    expect(camps.map((c) => at(s, c.id).map((u) => u.kind).join())).toEqual([...Array(2).fill('wolfrider,wolfrider,brute'), ...Array(2).fill('raider,raider,raider')]);
    expect(at(s, camps[0].id).every((u) => u.team === 'neutral' && u.owner === null)).toBe(true);
  });
  it('attack wardens, even as raiders, and stay legal for online play', () => {
    for (const c of [camps[0], camps[2]]) {
      const s = start();
      put(s, 0, c.id, 5);
      const before = heroOf(s, 0).hp;
      for (let i = 0; i < 4 * TICK_RATE; i++) step(s);
      expect(at(s, c.id).some((u) => u.order.kind === 'attack')).toBe(true);
      expect(heroOf(s, 0).hp).toBeLessThan(before);
      s.events = []; // never sent along
      expect(isGameState(JSON.parse(JSON.stringify(s)))).toBe(true);
    }
  });
  it('pay the whole team close by when the last one falls, and fill up again', () => {
    const s = start();
    const c = camps[0];
    const worth = 2 * SOLDIERS.wolfrider.xp + XP.brute;
    s.units = s.units.filter((u) => u.kind !== 'worker');
    put(s, 0, c.id, 5);
    put(s, 1, c.id, 7);
    const total = (p: number) => s.players[p].xp + (s.players[p].level - 1) * 1e4;
    const all = at(s, c.id);
    for (const u of all.slice(1)) blow(heroOf(s, 0), u, 1e6);
    step(s);
    expect(total(1)).toBe(0);
    blow(heroOf(s, 0), all[0], 1e6);
    step(s);
    const paid = s.events.filter((e) => e.type === 'xp');
    expect(paid.map((e) => [e.player, e.amount])).toEqual([[0, worth * XP_CAMP.bonus], [1, worth * XP_CAMP.bonus]]);
    expect(total(1)).toBeGreaterThan(0);
    put(s, 0, c.id, 60);
    put(s, 1, c.id, 60);
    for (let i = 0; i < (CAMP_RESPAWN + 2) * TICK_RATE; i++) step(s);
    expect(at(s, c.id)).toHaveLength(3);
  });
});

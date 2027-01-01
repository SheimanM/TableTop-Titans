import { describe, expect, it } from 'vitest';
import { BOSS_CAMP, OGRE, TICK_RATE, isBoss } from '../src/sim/balance';
import { addUnit, blow, createGame, heroOf, step, type GameState } from '../src/sim/game';
import { CAMPS } from '../src/sim/map';
import { checksum } from '../src/net/room';
import { isGameState } from '../src/net/check';

const camp = CAMPS.find((c) => c.kind === 'boss')!;
const bosses = (s: GameState) => s.units.filter((u) => u.camp === camp.id && u.hp > 0);
const match = () => createGame(['good', 'good', 'evil', 'evil']);
/** Plays until the match clock shows this many seconds. */
const until = (s: GameState, seconds: number) => { while (s.tick < seconds * TICK_RATE) step(s); };
const kill = (s: GameState, player: number) => { blow(heroOf(s, player), bosses(s)[0], 1e6); step(s); };

describe('the boss camp', () => {
  it('starts with the ogre in the middle of the map', () => {
    const s = match();
    expect(CAMPS.filter((c) => c.kind === 'boss')).toHaveLength(1);
    expect(bosses(s).map((u) => u.kind)).toEqual(['ogre']);
    expect(Math.hypot(bosses(s)[0].x, bosses(s)[0].z)).toBeLessThan(3);
  });

  it('gets its next boss on every second minute, however recently the last one died', () => {
    const s = match();
    until(s, 5);
    kill(s, 0);
    until(s, BOSS_CAMP.every - 0.1);
    expect(bosses(s)).toHaveLength(0);
    until(s, BOSS_CAMP.every);
    expect(bosses(s)).toHaveLength(1);
    until(s, BOSS_CAMP.every * 2 - 1);
    kill(s, 0);
    until(s, BOSS_CAMP.every * 2);
    expect(bosses(s)).toHaveLength(1);
  });

  it('never holds two, and skips a turn while one is alive', () => {
    const s = match();
    const first = bosses(s)[0].id;
    until(s, BOSS_CAMP.every + 5);
    expect(bosses(s).map((u) => u.id)).toEqual([first]);
    expect(s.bosses).toBe(1);
    kill(s, 0);
    until(s, BOSS_CAMP.every * 2 - 1);
    expect(bosses(s)).toHaveLength(0);
  });

  it('works through the queue in order and then starts again', () => {
    const s = match();
    const seen = [bosses(s)[0].kind];
    for (let i = 1; i < 5; i++) {
      // Whoever it is gives the same, and other players' pages take it for a real match.
      const [gold, gems] = [s.stock.good.gold, s.gems.good];
      expect(isGameState(JSON.parse(JSON.stringify(s)))).toBe(true);
      kill(s, 0);
      expect(s.stock.good.gold - gold).toBeGreaterThanOrEqual(OGRE.bounty);
      expect(s.gems.good).toBe(gems + 1);
      expect(heroOf(s, 1).buffs.ogre).toBeGreaterThan(0);
      until(s, BOSS_CAMP.every * i);
      seen.push(bosses(s)[0].kind);
    }
    expect(seen).toEqual(['ogre', 'whelp', 'dragon', 'ogre', 'whelp']);
  });
});

describe('gems', () => {
  it('go one per kill to the team that killed the boss, with the gold and the buff as before', () => {
    const s = match();
    const gold = s.stock.evil.gold;
    kill(s, 2);
    expect(s.gems).toEqual({ good: 0, evil: BOSS_CAMP.gems });
    expect(BOSS_CAMP.gems).toBe(1);
    expect(s.events.filter((e) => e.type === 'gem')).toMatchObject([{ team: 'evil', amount: 1 }]);
    expect(s.stock.evil.gold).toBe(gold + OGRE.bounty);
    expect([2, 3].map((p) => !!heroOf(s, p).buffs.ogre)).toEqual([true, true]);
  });

  it('come once even when several blows land together, and also when a soldier lands the last one', () => {
    const s = match();
    for (const p of [0, 1, 2]) blow(heroOf(s, p), bosses(s)[0], 1e6);
    step(s);
    expect(s.gems.good + s.gems.evil).toBe(1);
    until(s, BOSS_CAMP.every);
    const before = s.gems.good;
    blow(addUnit(s, 'footman', 'good', 0, { x: 0, z: 8 }), bosses(s)[0], 1e6);
    step(s);
    expect(s.gems.good).toBe(before + 1);
  });

  it('drop from nobody else', () => {
    const s = match();
    for (const u of s.units) if (u.camp !== null && !isBoss(u.kind)) blow(heroOf(s, 0), u, 1e6);
    step(s);
    expect(s.gems).toEqual({ good: 0, evil: 0 });
  });

  it('are checked in online matches', () => {
    const s = match();
    const sum = checksum(s);
    kill(s, 0);
    s.events = [];
    expect(isGameState(structuredClone(s))).toBe(true);
    expect(isGameState({ ...structuredClone(s), gems: { good: -1, evil: 0 } })).toBe(false);
    const other = match();
    other.gems.good = 1;
    expect(checksum(other)).not.toBe(sum);
  });
});

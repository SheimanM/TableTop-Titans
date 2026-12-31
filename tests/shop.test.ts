import { describe, expect, it } from 'vitest';
import { BAG, TOWER_KIT, UPGRADE_MAX, METEOR, upgradeCost } from '../src/sim/balance';
import { armyMax, createGame, damageOf, heroOf, itemOf, maxHpOf, step, type Command, type GameState } from '../src/sim/game';
import { isGameState, cleanCommand } from '../src/net/check';
import { FOUNTAINS, dist, shopOf } from '../src/sim/map';

const rich = (teams: Array<'good' | 'evil'> = ['good', 'evil']) => {
  const s = createGame(teams);
  s.stock.good = { food: 5000, wood: 5000, gold: 5000 };
  s.gems.good = 9;
  return s;
};
const act = (s: GameState, ...list: Command[]) => { step(s, list); return s.events.flatMap((e) => (e.type === 'refused' ? [e.reason] : [])); };
const buy = (item: 'weapon' | 'armor' | 'vigor' | 'boots' | 'kit'): Command => ({ player: 0, type: 'buy', item });
/** A warden beside their own gate tower, with a kit. */
function atTower() {
  const s = rich();
  act(s, buy('kit'));
  const b = s.buildings.find((o) => o.kind === 'wizard' && o.team === 'good')!;
  Object.assign(heroOf(s, 0), { x: b.x + 8, z: b.z });
  return { s, b, use: { player: 0, type: 'use', slot: 0, target: b.id } as Command };
}

describe('the shop', () => {
  it('sells only to those in their fountain, or waiting to return to life', () => {
    const s = rich();
    const h = heroOf(s, 0);
    const home = { x: h.x, z: h.z };
    Object.assign(h, { x: 0, z: 0 });
    expect(act(s, buy('weapon'))).toEqual(['Return to your fountain to buy from the shop']);
    Object.assign(h, FOUNTAINS.evil);
    expect(act(s, buy('weapon'))).toHaveLength(1);
    expect(s.stock.good.gold).toBe(5000);
    Object.assign(h, home);
    expect(act(s, buy('weapon'))).toEqual([]);
    Object.assign(h, { x: 0, z: 0, hp: 0, respawn: 5 });
    expect(act(s, buy('weapon'))).toEqual([]);
    expect(itemOf(s.players[0], 'weapon')).toBe(2);
  });
  it('raises what is already there, in the same slot and at the old prices', () => {
    const s = rich();
    const plain = damageOf(s, heroOf(s, 0));
    let gold = 5000;
    for (let i = 0; i < UPGRADE_MAX; i++) { act(s, buy('weapon')); gold -= upgradeCost('weapon', i).gold; }
    expect(s.stock.good.gold).toBe(gold);
    expect(s.players[0].items).toEqual([{ kind: 'weapon', count: UPGRADE_MAX }, ...Array(BAG - 1).fill(null)]);
    expect(damageOf(s, heroOf(s, 0))).toBeCloseTo(plain * 2);
    expect(act(s, buy('weapon'))).toEqual(['Already at the highest level']);
  });
  it('takes gems for kits, and nothing without them', () => {
    const s = rich();
    s.gems.good = 1;
    act(s, buy('kit'));
    expect(s.gems.good).toBe(0);
    expect(act(s, buy('kit'))[0]).toMatch(/gems/);
    expect(itemOf(s.players[0], 'kit')).toBe(1);
  });
  it('lets items change places', () => {
    const s = rich();
    act(s, buy('weapon'), buy('boots'));
    act(s, { player: 0, type: 'swap', from: 0, to: 5 });
    expect(s.players[0].items.map((i) => i?.kind ?? '')).toEqual(['', 'boots', '', '', '', 'weapon']);
    act(s, { player: 0, type: 'swap', from: 0, to: 6 });
    expect(s.players[0].items).toHaveLength(BAG);
  });
  it('stands inside the fountain, away from where wardens return', () => {
    for (const team of ['good', 'evil'] as const) {
      expect(dist(shopOf(team), FOUNTAINS[team])).toBeLessThan(13);
      const s = createGame(Array(4).fill(team));
      for (const p of s.players) expect(dist(heroOf(s, p.id), shopOf(team))).toBeGreaterThan(5);
    }
  });
});

describe('tower kits', () => {
  it('make a tower tougher at once, and are used up', () => {
    const { s, b, use } = atTower();
    const full = maxHpOf(b);
    b.hp = 500;
    expect(act(s, use)).toEqual([]);
    expect(maxHpOf(b)).toBeCloseTo(full * (1 + TOWER_KIT.health));
    expect(b.hp).toBeCloseTo(500 + full * TOWER_KIT.health);
    expect(s.players[0].items[0]).toBeNull();
    expect(armyMax(s, 0)).toBe(24);
  });
  it('go only on a finished tower of the own team close by, twice at most', () => {
    const { s, b, use } = atTower();
    const h = heroOf(s, 0);
    const theirs = s.buildings.find((o) => o.kind === 'wizard' && o.team === 'evil')!;
    const none = s.buildings.find((o) => o.kind === 'wizard' && o.team === 'neutral')!;
    const keep = s.buildings.find((o) => o.kind === 'keep' && o.team === 'good')!;
    for (const o of [theirs, none, keep]) expect(act(s, { player: 0, type: 'use', slot: 0, target: o.id })).toHaveLength(1);
    h.x += 40;
    expect(act(s, use)).toEqual(['Walk up to the tower first']);
    h.x -= 40;
    s.players[0].items[0]!.count = 3;
    act(s, use, use, use);
    expect(b.level).toBe(TOWER_KIT.most);
    expect(s.players[0].items[0]).toEqual({ kind: 'kit', count: 1 });
  });
  it('make towers hit harder', () => {
    const hurt = (level: number) => {
      const s = rich();
      const b = s.buildings.find((o) => o.kind === 'wizard' && o.team === 'good')!;
      b.level = level;
      const foe = heroOf(s, 1);
      Object.assign(foe, { x: b.x + 6, z: b.z });
      s.meteors.push({ id: s.nextId++, x: foe.x, z: foe.z, team: 'good', by: b.id, left: 0.01 });
      b.cooldown = 9;
      step(s);
      return (foe.maxHp - foe.hp) / foe.maxHp;
    };
    expect(hurt(0)).toBeCloseTo(METEOR.heroShare, 1);
    expect(hurt(2) / hurt(0)).toBeCloseTo(1 + 2 * TOWER_KIT.damage, 1);
  });
  it('are lost when a halfway tower falls', () => {
    const s = rich();
    const b = s.buildings.find((o) => o.kind === 'wizard' && o.claim !== null)!;
    Object.assign(b, { team: 'good', claim: 1, level: 2, hp: 1 });
    const foe = heroOf(s, 1);
    Object.assign(foe, { x: b.x + 4, z: b.z, order: { kind: 'attack', target: b.id } });
    for (let i = 0; i < 100 && b.team === 'good'; i++) step(s);
    expect(b.team).toBe('neutral');
    expect(b.level).toBe(0);
    expect(b.hp).toBe(maxHpOf(b));
  });
});

describe('what others send', () => {
  it('accepts a real inventory and no invented one', () => {
    const s = rich();
    act(s, buy('weapon'), buy('kit'));
    s.events = [];
    const good = () => JSON.parse(JSON.stringify(s)) as GameState;
    expect(isGameState(good())).toBe(true);
    const spoiled: Array<(g: GameState) => void> = [
      (g) => { g.players[0].items.push(null); },
      (g) => { g.players[0].items[0]!.count = 5; },
      (g) => { g.players[0].items[0]!.count = 0; },
      (g) => { g.players[0].items[2] = { kind: 'weapon', count: 1 }; },
      (g) => { g.players[0].items[0]!.kind = 'constructor' as 'kit'; },
      (g) => { g.buildings.find((b) => b.kind === 'keep')!.level = 1; },
    ];
    for (const f of spoiled) { const g = good(); f(g); expect(isGameState(g)).toBe(false); }
  });
  it('rebuilds orders from checked parts', () => {
    expect(cleanCommand({ type: 'buy', item: 'kit', x: 1 }, 1)).toEqual({ player: 1, type: 'buy', item: 'kit' });
    for (const c of [{ type: 'buy', item: 'toString' }, { type: 'use', slot: 6, target: 1 }, { type: 'use', slot: 0 }, { type: 'swap', from: -1, to: 0 }, { type: 'swap', from: 0, to: 1.5 }]) expect(cleanCommand(c, 0)).toBeNull();
  });
});

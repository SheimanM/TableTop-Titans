import { describe, expect, it } from 'vitest';
import { BODY, GEAR, GEAR_KINDS, GEAR_MAX, HERO, POTIONS, TOWER_KIT, METEOR, gearCost, type ItemKind } from '../src/sim/balance';
import { armyMax, createGame, armorOf, damageOf, heroOf, resistOf, itemOf, maxHpOf, step, type Command, type GameState } from '../src/sim/game';
import { isGameState, cleanCommand } from '../src/net/check';
import { FOUNTAINS, dist, shopOf } from '../src/sim/map';

const rich = (teams: Array<'good' | 'evil'> = ['good', 'evil']) => {
  const s = createGame(teams);
  s.stock.good = { food: 5000, wood: 5000, gold: 5000 };
  s.gems.good = 9;
  return s;
};
const act = (s: GameState, ...list: Command[]) => { step(s, list); return s.events.flatMap((e) => (e.type === 'refused' ? [e.reason] : [])); };
const buy = (item: ItemKind): Command => ({ player: 0, type: 'buy', item });
/** A warden beside their own gate tower, with a kit. */
function atTower() {
  const s = rich();
  act(s, buy('kit'));
  const b = s.buildings.find((o) => o.kind === 'wizard' && o.team === 'good')!;
  Object.assign(heroOf(s, 0), { x: b.x + 8, z: b.z });
  return { s, b, use: { player: 0, type: 'use', target: b.id } as Command };
}

describe('the shop', () => {
  it('sells only to those in their fountain, or waiting to return to life', () => {
    const s = rich();
    const h = heroOf(s, 0);
    const home = { x: h.x, z: h.z };
    Object.assign(h, { x: 0, z: 0 });
    expect(act(s, buy('sword'))).toEqual(['Return to your fountain to buy from the shop']);
    Object.assign(h, FOUNTAINS.evil);
    expect(act(s, buy('sword'))).toHaveLength(1);
    expect(s.stock.good.gold).toBe(5000);
    Object.assign(h, home);
    expect(act(s, buy('sword'))).toEqual([]);
    Object.assign(h, { x: 0, z: 0, hp: 0, respawn: 5 });
    expect(act(s, buy('sword'))).toEqual([]);
    expect(itemOf(s.players[0], 'sword')).toBe(2);
  });
  it('raises what is already there, at the old prices', () => {
    const s = rich();
    const plain = damageOf(s, heroOf(s, 0));
    let gold = 5000;
    for (let i = 0; i < GEAR_MAX; i++) { act(s, buy('sword')); gold -= gearCost('sword', i).gold; }
    expect(s.stock.good.gold).toBe(gold);
    expect(s.players[0].gear).toEqual({ head: null, chest: null, legs: null, feet: null, main: { kind: 'sword', level: GEAR_MAX }, off: null });
    expect(damageOf(s, heroOf(s, 0))).toBeCloseTo(plain + GEAR_MAX * 10);
    expect(act(s, buy('sword'))).toEqual(['Already at the highest level']);
  });
  it('puts everything where it belongs, and all six work together', () => {
    const s = rich();
    const [h, p] = [heroOf(s, 0), s.players[0]];
    const [armor, resist, hp] = [armorOf(p), resistOf(p), h.maxHp];
    act(s, ...(['helm', 'armor', 'leggings', 'boots', 'sword', 'shield'] as const).map(buy));
    expect(BODY.map((k) => p.gear[k]?.kind)).toEqual(['helm', 'armor', 'leggings', 'boots', 'sword', 'shield']);
    expect([armorOf(p) - armor, resistOf(p) - resist, h.maxHp - hp]).toEqual([30, 25, 150]);
    for (const k of BODY) expect(GEAR_KINDS.some((g) => GEAR[g].slot === k)).toBe(true);
  });
  it('trades in what something else takes the place of, for half its price', () => {
    const s = rich();
    const p = s.players[0];
    act(s, buy('armor'), buy('armor'));
    const spent = { ...p.spent };
    const [wood, armor] = [s.stock.good.wood, armorOf(p)];
    act(s, buy('cloak'));
    expect(p.gear.chest).toEqual({ kind: 'cloak', level: 1 });
    expect(armorOf(p)).toBe(armor - 40);
    // 65 and 130 were paid for the armor.
    const paid = 65 - Math.floor(195 / 2);
    expect(s.stock.good.wood).toBeCloseTo(wood - paid, 5);
    expect(p.spent.wood).toBe(spent.wood + paid);
    // Without the full price nothing happens, and what would come back doesn't count.
    s.stock.good = { food: 0, wood: 64, gold: 5000 };
    expect(act(s, buy('armor'))).toHaveLength(1);
    expect(p.gear.chest?.kind).toBe('cloak');
  });
  it('takes gems for kits, and nothing without them', () => {
    const s = rich();
    s.gems.good = 1;
    act(s, buy('kit'));
    expect(s.gems.good).toBe(0);
    expect(act(s, buy('kit'))[0]).toMatch(/gems/);
    expect(itemOf(s.players[0], 'kit')).toBe(1);
  });
  it('stands inside the fountain, away from where wardens return', () => {
    for (const team of ['good', 'evil'] as const) {
      expect(dist(shopOf(team), FOUNTAINS[team])).toBeLessThan(13);
      const s = createGame(Array(4).fill(team));
      for (const p of s.players) expect(dist(heroOf(s, p.id), shopOf(team))).toBeGreaterThan(5);
    }
  });
});

describe('potions', () => {
  /** On open ground, away from the fountain. */
  const hurt = () => {
    const s = createGame(['good']);
    const h = heroOf(s, 0);
    Object.assign(h, { x: 0, z: 60, hp: h.maxHp / 2 });
    s.players[0].mana = 50;
    s.camps.forEach((c) => { c.respawn = 1e9; });
    s.units = [h];
    return { s, h, p: s.players[0] };
  };
  const drink = (potion: number): Command => ({ player: 0, type: 'drink', potion });
  const wait = (s: GameState, seconds: number) => { for (let i = 0; i < Math.round(seconds * 20); i++) step(s); };
  it('restore a share over their time, and are full again after a while', () => {
    const [{ s, h, p }, other] = [hurt(), hurt()];
    act(s, drink(0), drink(1));
    step(other.s);
    wait(s, POTIONS[0].seconds + 1); wait(other.s, POTIONS[0].seconds + 1);
    expect(h.hp - other.h.hp).toBeCloseTo(h.maxHp * POTIONS[0].share, -1);
    expect(p.mana - other.p.mana).toBeCloseTo(HERO.mana * POTIONS[1].share, 0);
    expect(act(s, drink(0))[0]).toMatch(/fills up again/);
    wait(s, POTIONS[0].refill - POTIONS[0].seconds);
    expect(p.potions).toEqual([0, 0]);
    h.hp = 100;
    expect(act(s, drink(0))).toEqual([]);
  });
  it('are not wasted on someone who needs nothing, and stop at death', () => {
    const { s, h, p } = hurt();
    h.hp = h.maxHp;
    expect(act(s, drink(0))).toEqual(['Your health is full']);
    h.hp = 100;
    act(s, drink(0));
    Object.assign(h, { hp: 0, respawn: 1 });
    step(s);
    expect(p.potions[0]).toBeLessThanOrEqual(POTIONS[0].refill - POTIONS[0].seconds);
    expect(act(s, drink(1))).toHaveLength(1);
    expect(act(s, drink(7))).toEqual([]);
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
    expect(s.players[0].kits).toBe(0);
    expect(armyMax(s, 0)).toBe(24);
  });
  it('go only on a finished tower of the own team close by, twice at most', () => {
    const { s, b, use } = atTower();
    const h = heroOf(s, 0);
    const theirs = s.buildings.find((o) => o.kind === 'wizard' && o.team === 'evil')!;
    const none = s.buildings.find((o) => o.kind === 'wizard' && o.team === 'neutral')!;
    const keep = s.buildings.find((o) => o.kind === 'keep' && o.team === 'good')!;
    for (const o of [theirs, none, keep]) expect(act(s, { player: 0, type: 'use', target: o.id })).toHaveLength(1);
    h.x += 40;
    expect(act(s, use)).toEqual(['Walk up to the tower first']);
    h.x -= 40;
    s.players[0].kits = 3;
    act(s, use, use, use);
    expect(b.level).toBe(TOWER_KIT.most);
    expect(s.players[0].kits).toBe(1);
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
  it('accepts real equipment and no invented one', () => {
    const s = rich();
    act(s, buy('sword'), buy('kit'));
    s.events = [];
    const good = () => JSON.parse(JSON.stringify(s)) as GameState;
    expect(isGameState(good())).toBe(true);
    const spoiled: Array<(g: GameState) => void> = [
      (g) => { g.players[0].gear.main!.level = 5; },
      (g) => { g.players[0].gear.main!.level = 0; },
      (g) => { g.players[0].gear.head = { kind: 'sword', level: 1 }; },
      (g) => { g.players[0].gear.main!.kind = 'constructor' as 'sword'; },
      (g) => { (g.players[0].gear as Record<string, unknown>).tail = null; },
      (g) => { delete (g.players[0].gear as Partial<GameState['players'][number]['gear']>).off; },
      (g) => { g.players[0].potions.push(0); },
      (g) => { g.players[0].potions[0] = -1; },
      (g) => { g.players[0].potions[0] = 61; },
      (g) => { g.players[0].kits = TOWER_KIT.stack + 1; },
      (g) => { g.buildings.find((b) => b.kind === 'keep')!.level = 1; },
    ];
    for (const f of spoiled) { const g = good(); f(g); expect(isGameState(g)).toBe(false); }
  });
  it('rebuilds orders from checked parts', () => {
    expect(cleanCommand({ type: 'buy', item: 'kit', x: 1 }, 1)).toEqual({ player: 1, type: 'buy', item: 'kit' });
    for (const c of [{ type: 'buy', item: 'toString' }, { type: 'use' }, { type: 'drink', potion: 2 }, { type: 'drink', potion: 0.5 }, { type: 'drink' }, { type: 'swap', from: 0, to: 1 }]) expect(cleanCommand(c, 0)).toBeNull();
  });
});

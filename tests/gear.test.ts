import '../src/sim/today';
import { describe, expect, it } from 'vitest';
import { HERO } from '../src/sim/balance';
import { BODY, CALM, GEAR, GEAR_KINDS, HUNTED, RESTS, TREES, nextFor, traitFacts, type BodySlot, type GearKind, type Trait } from '../src/sim/gear';
import { addUnit, blow, createGame, damageOf, hasteOf, heroOf, mightOf, recallOf, setOrder, speedOf, step, strike, wornOf, type GameState, type Unit } from '../src/sim/game';
import { inTheWay } from '../src/sim/bodies';
import { give, manaFor, abilityOf } from '../src/sim/spells';
import { getsThrough } from '../src/sim/scaling';
import { wardenOf, type WardenId } from '../src/sim/wardens';
import { itemPicture } from '../src/view/items';

/** Two wardens alone on open ground. The first one wears these. */
function pair(items: GearKind[], a: WardenId = 'grusk', b: WardenId = 'torrgar') {
  const s = createGame(['good', 'evil'], [a, b]);
  s.units = s.units.filter((u) => u.kind === 'hero');
  s.buildings = s.buildings.filter((o) => o.kind === 'keep');
  s.camps.forEach((c) => { c.respawn = 1e9; });
  const [me, foe] = [heroOf(s, 0), heroOf(s, 1)];
  Object.assign(me, { x: 0, z: 60, maxHp: 9000, hp: 8000 });
  Object.assign(foe, { x: 0, z: 65, maxHp: 18000, hp: 17000 });
  for (const k of items) s.players[0].gear[GEAR[k].slot] = k;
  return { s, me, foe, p: s.players[0] };
}
const wait = (s: GameState, seconds: number) => { for (let i = 0; i < Math.round(seconds * 20); i++) { for (const u of s.units) setOrder(u, { kind: 'idle' }); step(s); } };
/** What `t` loses while something happens. */
const loses = (s: GameState, t: Unit, what: () => void) => { const hp = t.hp; what(); step(s); return hp - t.hp + HERO.regen / 20; };
/** Runs until the first attack of a warden lands, and says what it did. */
function attack(s: GameState, me: Unit, foe: Unit) {
  me.cooldown = 0;
  for (let i = 0; i < 80; i++) {
    const hp = foe.hp;
    step(s, i ? [] : [{ player: me.owner!, type: 'attack', target: foe.id }]);
    if (s.events.some((e) => e.type === 'hit' && e.by === me.id && e.target === foe.id)) return hp - foe.hp;
  }
  throw new Error('never landed');
}
const strengthOf = (k: GearKind, t: Trait) => GEAR[k].traits[t] ?? 0;

describe('upgrade paths', () => {
  const count = (slot: BodySlot) => TREES[slot].map((t) => t.length);
  it('have as many items as MS asked for', () => {
    expect(count('main')).toEqual([3, 6, 21]);
    expect(count('off')).toEqual([3, 6, 21]);
    for (const k of ['head', 'chest', 'legs'] as const) expect(count(k)).toEqual([2, 3, 6]);
    expect(count('feet')).toEqual([3, 6]);
    expect(GEAR_KINDS).toHaveLength(102);
  });
  it('offer going pure and every merge at each step, and each choice closes others', () => {
    /** Everything at the end of the paths from here. */
    const ends = (slot: BodySlot, k: GearKind): Set<GearKind> => (GEAR[k].into.length ? new Set(GEAR[k].into.flatMap((n) => [...ends(slot, n)])) : new Set([k]));
    for (const slot of BODY) {
      const [a] = TREES[slot];
      expect(nextFor(slot, null)).toEqual(a);
      for (const k of GEAR_KINDS.filter((g) => GEAR[g].slot === slot)) {
        const { tier, into } = GEAR[k];
        expect(into, k).toHaveLength(tier < TREES[slot].length ? TREES[slot][tier - 1].length : 0);
        if (tier === 1) expect(ends(slot, k).size, k).toBe({ main: 15, off: 15, head: 5, chest: 5, legs: 5, feet: 3 }[slot]);
      }
    }
    expect(GEAR.Sword.into).toEqual(['Greatsword', 'Runeblade', 'Sabre']);
    expect(GEAR.Runeblade.into).toEqual(['Runic Claymore', 'Oathblade', 'Stormblade', 'Glyphfang', 'Moonblade', 'Spellthief']);
    expect(GEAR.Moonblade.from).toEqual(['Runeblade', 'Sabre']);
  });
  it('give what the plan says', () => {
    expect(GEAR.Titanblade.gives).toEqual({ ad: 40 });
    expect(GEAR.Runeblade.gives).toEqual({ ad: 11, ap: 28 });
    expect(GEAR.Stormblade.gives).toEqual({ ad: 11, ap: 83 });
    expect(GEAR.Soulreaper.gives).toEqual({ ad: 11, ap: 28, haste: 0.22 });
    expect(GEAR["Ravager's Buckler"].gives).toEqual({ armor: 11, resist: 11, grit: 0.26 });
    expect(GEAR['Helm of Ages'].gives).toEqual({ health: 495, heal: 10, mana: 44, flow: 1 });
    expect(GEAR['Swift Boots'].gives.speed).toBeCloseTo(0.15);
    for (const k of TREES.feet[1]) expect(GEAR[k].gives.speed, k).toBe(0.2);
    expect([GEAR['Winged Boots'].gives.haste, GEAR["Raider's Boots"].gives.haste]).toEqual([0.12, 0.07]);
  });
  it('make no two items alike, and every trait can be told in words', () => {
    expect(new Set(GEAR_KINDS.map((k) => JSON.stringify([GEAR[k].slot, GEAR[k].gives, GEAR[k].traits]))).size).toBe(102);
    const seen = new Set<string>();
    for (const k of GEAR_KINDS) for (const [t, n] of Object.entries(GEAR[k].traits)) { seen.add(t); expect(traitFacts(t as Trait, n)).not.toMatch(/undefined|NaN/); }
    expect(seen.size).toBe(27);
    expect(strengthOf('Titanblade', 'Cleave')).toBe(2);
    expect(GEAR.Reaver.traits).toEqual({ Cleave: 1, Leech: 1 });
  });
  it('have a picture each', () => {
    const all = GEAR_KINDS.map((k) => itemPicture(k));
    for (const svg of all) expect(svg).not.toMatch(/undefined|NaN/);
    expect(new Set(all).size).toBe(102);
  });
});

describe('stats', () => {
  it('of War Boots follow what a warden uses', () => {
    const m = (id: WardenId) => mightOf(pair(['Warpath Boots'], id).p);
    expect(m('grusk')).toEqual({ ad: 10, ap: 0 });
    expect(m('zephon')).toEqual({ ad: 0, ap: 24 });
    expect(m('edric')).toEqual({ ad: 5, ap: 12 });
  });
  it('make attacks faster, and mana and walking', () => {
    const { s, me, p } = pair(['Nightfang', 'Winged Boots', 'Crown of Stars']);
    expect(hasteOf(s, me)).toBeCloseTo(1.52);
    expect(speedOf(s, me)).toBeCloseTo(wardenOf('grusk').speed * 1.2);
    p.mana = 0;
    wait(s, 5);
    expect(p.mana).toBeCloseTo(5 * (HERO.manaRegen + 4), 0);
    const often = (items: GearKind[]) => {
      const f = pair(items);
      let n = 0;
      for (let i = 0; i < 400; i++) { step(f.s, i ? [] : [{ player: 0, type: 'attack', target: f.foe.id }]); setOrder(f.foe, { kind: 'idle' }); f.foe.hp = 17000; n += f.s.events.filter((e) => e.type === 'hit' && e.by === f.me.id).length; }
      return n;
    };
    expect(often(['Nightfang']) / often([])).toBeCloseTo(1.4, 1);
  });
  it('end bad effects sooner, and only those', () => {
    const { s, me } = pair(['Titan Fists']);
    give(s, me, 'stun', 2);
    give(s, me, 'speed', 2, 0.1);
    expect(me.fx.stun!.left).toBeCloseTo(2 * 0.68);
    expect(me.fx.speed!.left).toBe(2);
  });
});

describe('traits in a fight', () => {
  const plain = attackDone([]);
  function attackDone(items: GearKind[], a: WardenId = 'grusk') { const { s, me, foe } = pair(items, a); return attack(s, me, foe); }
  it('Pierce, Leech and Hex', () => {
    const armor = wardenOf('torrgar').armor!;
    expect(attackDone(['Nightfang']) / plain).toBeCloseTo(getsThrough(armor * 0.6) / getsThrough(armor), 1);
    const f = pair(['Crimson Sabre']);
    const hp = f.me.hp;
    const dealt = attack(f.s, f.me, f.foe);
    // The healing comes in the same step, besides the usual.
    expect(f.me.hp - hp).toBeGreaterThan(dealt * 0.16);
    const h = pair(['Soulknife'], 'zephon');
    attack(h.s, h.me, h.foe);
    expect(h.foe.fx.burn!.power * 3).toBeCloseTo(2 * (10 + 0.1 * 55) * getsThrough(wardenOf('torrgar').resist!), 5);
  });
  it('Cleave reaches those beside the target and nobody else', () => {
    const { s, me, foe } = pair(['Titanblade']);
    const near = addUnit(s, 'footman', 'evil', 1, { x: 3, z: 65 });
    const far = addUnit(s, 'footman', 'evil', 1, { x: 14, z: 65 });
    const [a, b] = [near.hp, far.hp];
    const blowOf = damageOf(s, me);
    me.cooldown = 0;
    let done = false;
    for (let i = 0; i < 40 && !done; i++) { near.x = 3; near.z = 65; near.cooldown = far.cooldown = 9; step(s, i ? [] : [{ player: 0, type: 'attack', target: foe.id }]); done = s.events.some((e) => e.type === 'hit' && e.target === near.id); }
    expect(done).toBe(true);
    expect(a - near.hp).toBeGreaterThan(blowOf * 0.4);
    expect(far.hp).toBe(b);
  });
  it('Hunt, Ambush, Guard and Last stand', () => {
    const hit = (items: GearKind[], set: (f: ReturnType<typeof pair>) => void, back = false) => { const f = pair(items); set(f); const [by, t] = back ? [f.foe, f.me] : [f.me, f.foe]; return loses(f.s, t, () => strike(f.s, by, t, 100, false, 0, 'true')); };
    const weak = (f: ReturnType<typeof pair>) => { f.foe.hp = f.foe.maxHp * (HUNTED - 0.01); };
    expect(hit(['Runefists'], () => {})).toBeCloseTo(100, 0);
    expect(hit(['Runefists'], weak)).toBeCloseTo(120, 0);
    expect(hit(['Warpath Boots'], (f) => { f.p.calm = CALM; })).toBeCloseTo(115, 0);
    expect(hit(['Warpath Boots'], () => {})).toBeCloseTo(100, 0);
    expect(hit(['Bulwark'], () => {}, true)).toBeCloseTo(90, 0);
    expect(hit(['Runic Mail'], (f) => { f.me.hp = 3000; }, true)).toBeCloseTo(80, 0);
  });
  it('Veil halves one ability and then rests', () => {
    const { s, me, foe, p } = pair(['Nightcloak']);
    const hit = (how?: 'attack' | 'ability', n = 100) => loses(s, me, () => strike(s, foe, me, n, false, 0, 'true', how));
    expect(hit('attack')).toBeCloseTo(100, 0);
    expect(hit('ability', 20)).toBeCloseTo(20, 0);
    expect(hit('ability')).toBeCloseTo(50, 0);
    expect(p.rests.veil).toBeCloseTo(RESTS.veil / 2, 0);
    expect(hit('ability')).toBeCloseTo(100, 0);
  });
  it('Weighty and Thorns answer attacks', () => {
    const { s, me, foe } = pair(['Dragonplate', 'Ironthorn']);
    const back = loses(s, foe, () => strike(s, foe, me, 100, false, 0, 'true', 'attack'));
    expect(back).toBeCloseTo(30, 0);
    expect(hasteOf(s, foe)).toBeCloseTo(0.8);
    foe.fx = {};
    expect(loses(s, foe, () => strike(s, foe, me, 100, false, 0, 'true', 'ability'))).toBeCloseTo(0, 0);
    expect(foe.fx.heavy).toBeUndefined();
  });
  it('Retaliate, Skirmish and Second wind', () => {
    const { s, me, foe, p } = pair(['Titan Fists', "Charger's Boots", 'Titan Helm']);
    give(s, me, 'slow', 1, 0.2, foe.id);
    expect(me.fx.frenzy!.power).toBeCloseTo(0.3);
    attack(s, me, foe);
    expect(me.fx.bark!.power).toBe(3);
    for (let i = 0; i < 8; i++) attack(s, me, foe);
    expect(me.fx.bark!.power).toBeLessThanOrEqual(15);
    me.hp = 2000;
    wait(s, 6);
    expect(me.hp - 2000).toBeGreaterThan(1800);
    expect(p.rests.wind).toBeGreaterThan(80);
    me.hp = 2000;
    wait(s, 3);
    expect(me.hp).toBeLessThan(2200);
  });
  it('Retaliate never prolongs something stronger', () => {
    const { s, me } = pair(['Titan Fists']);
    give(s, me, 'frenzy', 1, 0.6);
    give(s, me, 'slow', 1, 0.2);
    expect(me.fx.frenzy).toMatchObject({ left: 1, power: 0.6 });
  });
});

describe('traits of abilities', () => {
  const cast = (items: GearKind[]) => { const f = pair(items, 'zephon'); f.p.spells.q = 1; step(f.s, [{ player: 0, type: 'cast', spell: 'q', x: f.foe.x, z: f.foe.z }]); return f; };
  it('Quick mind and Thrift', () => {
    const [a, b] = [cast([]), cast(['Worldstaff', 'Eye of Ages'])];
    expect(b.p.cooldowns.q / a.p.cooldowns.q).toBeCloseTo(0.8, 1);
    expect((200 - b.p.mana) / (200 - a.p.mana)).toBeCloseTo(0.7, 1);
    expect(manaFor(b.p, abilityOf(b.p, 'q'), 1)).toBeCloseTo(manaFor(a.p, abilityOf(a.p, 'q'), 1) * 0.7);
  });
  it('Ward, Momentum and Spellstrike', () => {
    const f = cast(['Runic Claymore', 'Mirror of Dawn', 'Battle Treads']);
    const { ap } = mightOf(f.p);
    expect(f.me.fx.shield!.power).toBeCloseTo(2 * (40 + 0.2 * ap));
    expect(f.p.rests.ward).toBeCloseTo(RESTS.ward, 0);
    expect(f.me.fx.tough!.power).toBeCloseTo(0.1);
    expect(f.me.fx.charged!.power).toBeCloseTo(2 * (20 + 0.2 * ap));
    wait(f.s, 1);
    attack(f.s, f.me, f.foe);
    expect(f.me.fx.charged).toBeUndefined();
  });
});

describe('traits outside a fight', () => {
  it('Recovery, Alchemy, Homeward and Insight', () => {
    const { s, me, p } = pair(["Campaigner's Leggings", 'Winged Boots', "Conqueror's Crown"]);
    p.calm = 0;
    me.hp = 5000;
    const gain = (n: number) => { const hp = me.hp; wait(s, n); return me.hp - hp; };
    const before = gain(3);
    wait(s, 4);
    expect(gain(3) - before).toBeCloseTo(3 * 0.02 * 9000, 0);
    expect(recallOf(p)).toBe(4);
    p.xp = 0;
    const g = addUnit(s, 'footman', 'evil', 1, { x: 5, z: 60 });
    blow(me, g, 1e6);
    step(s);
    const q = pair([]);
    const o = addUnit(q.s, 'footman', 'evil', 1, { x: 5, z: 60 });
    blow(q.me, o, 1e6);
    step(q.s);
    expect(p.xp / q.p.xp).toBeCloseTo(1.2);
    const v = pair(['Spellwoven Leggings']);
    v.p.potions[0] = 60;
    wait(v.s, 15);
    expect(v.p.potions[0]).toBeCloseTo(55 - 10 * 1.4, 0);
  });
  it('Plunder and Clarity pay for a warden', () => {
    const { s, me, foe, p } = pair(["Raider's Boots", 'Crown of Stars']);
    p.mana = 0;
    const gold = s.stock.good.gold;
    blow(me, foe, 1e6);
    step(s);
    expect(s.stock.good.gold - gold).toBeCloseTo(HERO.bounty * 1.1, 0);
    expect(p.mana).toBeGreaterThan(360 * 0.3);
  });
  it('Trample walks through enemies, who still can\'t walk through', () => {
    const { s, me, foe } = pair(['Stone Treads']);
    step(s);
    expect(inTheWay(s, me, { x: 0, z: 70 })).toBeNull();
    setOrder(foe, { kind: 'idle' }); // Whoever they go for isn't in the way.
    foe.target = null;
    me.revealed = 1;
    expect(inTheWay(s, foe, { x: 0, z: 55 })).not.toBeNull();
    step(s, [{ player: 0, type: 'move', x: 0, z: 75 }]);
    for (let i = 0; i < 60; i++) { foe.x = 0; foe.z = 65; setOrder(foe, { kind: 'idle' }); step(s); }
    expect(me.z).toBeGreaterThan(72);
    expect(wornOf(s.players[0], 'armor')).toBe(20);
  });
});

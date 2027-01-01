import '../src/sim/today';
import { describe, expect, it } from 'vitest';
import { HERO, SOLDIERS } from '../src/sim/balance';
import { GEAR, type GearKind } from '../src/sim/gear';
import { addUnit, createGame, damageOf, heroOf, mightOf, setOrder, step, strike, through, type GameState } from '../src/sim/game';
import { NATURES, getsThrough, worthOf } from '../src/sim/scaling';
import { SLOTS, WARDEN_IDS, abilityFacts, wardenOf, type Hit, type Scale, type Slot, type WardenId } from '../src/sim/wardens';

/** Two wardens alone on open ground, the second one hard to kill. */
function pair(a: WardenId, b: WardenId = 'brannoc', items: GearKind[] = []) {
  const s = createGame(['good', 'evil'], [a, b]);
  s.units = s.units.filter((u) => u.kind === 'hero');
  s.buildings = s.buildings.filter((o) => o.kind === 'keep');
  s.camps.forEach((c) => { c.respawn = 1e9; });
  const [me, foe] = [heroOf(s, 0), heroOf(s, 1)];
  Object.assign(me, { x: 0, z: 60, maxHp: 9000, hp: 4000 });
  Object.assign(foe, { x: 0, z: 65, maxHp: 18000, hp: 9000 });
  items.forEach((kind) => { s.players[0].gear[GEAR[kind].slot] = kind; });
  return { s, me, foe };
}
/** What someone loses to one blow. */
function loses(s: GameState, by: Parameters<typeof strike>[1], t: ReturnType<typeof heroOf>, kind?: 'physical' | 'magical' | 'true') {
  strike(s, by, t, 100, false, 0, kind);
  const before = t.hp;
  setOrder(t, { kind: 'idle' });
  step(s);
  return before - t.hp;
}

describe('kinds of damage', () => {
  it('follow the lists MS made', () => {
    const of = (c: string) => WARDEN_IDS.filter((id) => wardenOf(id).class === c).sort();
    expect(of('Physical')).toEqual(['bram', 'caelia', 'fenra', 'grusk', 'kiru', 'pim', 'torrgar', 'vorgath']);
    expect(of('Magical')).toEqual(['ellewyn', 'ignara', 'isolde', 'morwen', 'sythar', 'vesper', 'zephon']);
    expect(of('Hybrid')).toEqual(['brannoc', 'edric', 'hookmaw', 'lyris', 'marrow']);
  });
  it('meet armor, magic resistance or neither', () => {
    expect(getsThrough(0)).toBe(1);
    expect(getsThrough(25)).toBeCloseTo(0.8);
    expect(getsThrough(100)).toBe(0.5);
    const { s, me, foe } = pair('grusk', 'torrgar');
    foe.hp = 5000;
    const regen = HERO.regen / 20;
    expect(loses(s, me, foe, 'true')).toBeCloseTo(100 - regen, 0);
    expect(loses(s, me, foe, 'physical')).toBeCloseTo(100 * getsThrough(wardenOf('torrgar').armor!) - regen, 0);
    expect(loses(s, me, foe, 'magical')).toBeCloseTo(100 * getsThrough(wardenOf('torrgar').resist!) - regen, 0);
    s.players[1].gear.chest = 'Dragonplate';
    expect(loses(s, me, foe, 'physical')).toBeCloseTo(100 * getsThrough(wardenOf('torrgar').armor! + 80) - regen, 0);
    expect(loses(s, me, foe, 'magical')).toBeCloseTo(100 * getsThrough(wardenOf('torrgar').resist!) - regen, 0);
  });
  it('are true for every soldier and mercenary, whatever a warden wears', () => {
    for (const kind of Object.keys(SOLDIERS) as Array<keyof typeof SOLDIERS>) {
      const { s, foe } = pair('grusk', 'torrgar');
      Object.assign(s.players[1].gear, { chest: 'Dragonplate', off: 'Ironthorn' });
      foe.hp = 5000;
      const u = addUnit(s, kind, 'good', 0, { x: 200, z: -200 });
      expect(loses(s, u, foe), kind).toBeGreaterThan(99);
    }
  });
  it('leave soldiers as they were, who have no armor', () => {
    const { s, me } = pair('grusk');
    const u = addUnit(s, 'mauler', 'evil', 1, { x: 30, z: 60 });
    for (const k of ['physical', 'magical', 'true'] as const) expect(through(s, u, k)).toBe(1);
    expect(loses(s, me, u, 'physical')).toBeCloseTo(100, 5);
  });
});

describe('scaling', () => {
  it('gives every part of an ability with a number its share, and nothing else', () => {
    for (const id of WARDEN_IDS) for (const slot of SLOTS) {
      const [a, c, name] = [wardenOf(id).abilities[slot], NATURES[id].spells[slot], `${id} ${slot}`];
      const same = (there: unknown, scale?: Scale) => expect(!!scale, name).toBe(!!there);
      same(a.hit && (a.hit.damage || a.hit.share), c.hit);
      same(a.hit?.burn, c.burn);
      same(a.combo?.bash.hit.damage, c.bash);
      same(a.zone?.hit?.damage, c.zone);
      same(a.zone?.hit?.burn, c.zoneBurn);
      same(a.boost?.heal || a.eats, c.heal);
      same(a.boost?.shield || a.boost?.plate, c.shield);
      same(a.boost?.regen || a.zone?.boost?.regen, c.regen);
      same(a.summon, c.pets);
      same(a.boost?.each, c.each);
      same(a.boost?.next, c.next);
      // Only hybrids use both.
      const kinds = new Set(Object.values(c).flatMap((v) => (typeof v === 'object' ? Object.keys(v) : [])));
      if (kinds.size) expect([...kinds].sort(), name).toEqual({ Physical: ['ad'], Magical: ['ap'], Hybrid: ['ad', 'ap'] }[wardenOf(id).class!]);
    }
  });
  const cast = (id: WardenId, slot: Slot, items: GearKind[], rank = 1) => {
    const { s, me, foe } = pair(id, 'brannoc', items);
    s.players[0].spells[slot] = rank;
    step(s, [{ player: 0, type: 'cast', spell: slot, x: foe.x, z: foe.z }]);
    for (let i = 0; i < 160; i++) { setOrder(foe, { kind: 'idle' }); setOrder(me, { kind: 'idle' }); step(s); }
    return { dealt: 9000 - foe.hp + HERO.regen * 8.05, healed: me.hp - 4000 };
  };
  it('makes each damaging ability stronger with its own item, and leaves it alone with the other', () => {
    const wrong: string[] = [];
    for (const id of WARDEN_IDS) for (const slot of SLOTS) {
      const a = wardenOf(id).abilities[slot];
      const hits = [a.hit, a.zone?.hit].filter((h): h is Hit => !!h?.scale);
      if (!hits.length) continue;
      const plain = cast(id, slot, []).dealt;
      if (plain < 1) { wrong.push(`${id} ${slot} hits nobody`); continue; }
      const m = [cast(id, slot, ['Titanblade']).dealt > plain + 1, cast(id, slot, ['Worldstaff']).dealt > plain + 1];
      const want = [hits.some((h) => h.scale!.ad), hits.some((h) => h.scale!.ap)].map(Boolean);
      if (m[0] !== want[0] || m[1] !== want[1]) wrong.push(`${id} ${slot} ${m} not ${want}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);
  it('adds just the share it says, before armor', () => {
    const more = cast('zephon', 'q', ['Worldstaff']).dealt - cast('zephon', 'q', []).dealt;
    expect(more).toBeCloseTo(0.6 * 100 * getsThrough(wardenOf('brannoc').resist!), 0);
    const cut = cast('kiru', 'r', ['Titanblade']).dealt - cast('kiru', 'r', []).dealt;
    expect(cut).toBeCloseTo(1.5 * 40 * getsThrough(wardenOf('brannoc').armor!), 0);
    // Three draws of blood share it out, and so do three swings.
    const drawn = cast('vorgath', 'q', ['Titanblade']).dealt - cast('vorgath', 'q', []).dealt;
    expect(drawn).toBeCloseTo(0.9 * 40 * getsThrough(wardenOf('brannoc').armor!), 0);
  });
  it('makes healing and shields stronger', () => {
    expect(cast('caelia', 'w', ['Titanblade']).healed - cast('caelia', 'w', []).healed).toBeCloseTo(32, 0);
    expect(cast('sythar', 'q', ['Worldstaff']).healed - cast('sythar', 'q', []).healed).toBeCloseTo(0.3 * 100, 0);
    const shield = (items: GearKind[]) => {
      const { s, me } = pair('isolde', 'brannoc', items);
      s.players[0].spells.e = 1;
      step(s, [{ player: 0, type: 'cast', spell: 'e', x: me.x, z: me.z }]);
      return me.fx.shield!.power;
    };
    expect(shield(['Worldstaff']) - shield([])).toBeCloseTo(0.6 * 100, 5);
  });
  it('reaches attacks and summoned creatures', () => {
    for (const [id, spirit] of [['grusk', 0], ['vesper', 0.4], ['lyris', 0.1]] as const) {
      const { s, me } = pair(id, 'brannoc', ['Runeblade']);
      expect(damageOf(s, me)).toBeCloseTo(wardenOf(id).damage + 11 + 28 * spirit);
    }
    const { s } = pair('fenra', 'brannoc', ['Titanblade']);
    const wolf = addUnit(s, 'wolf', 'good', 0, { x: 0, z: 50 });
    const bare = pair('fenra').s;
    expect(damageOf(s, wolf) - damageOf(bare, addUnit(bare, 'wolf', 'good', 0, { x: 0, z: 50 }))).toBeCloseTo(8);
  });
  describe('the six that only make attacks better', () => {
    /** They use it at a rank, and nothing else happens for `ticks`. */
    const used = (id: WardenId, slot: Slot, rank: number, items: GearKind[] = [], ticks = 1) => {
      const { s, me, foe } = pair(id, 'brannoc', items);
      s.players[0].spells = { q: 1, w: 1, e: 1, r: 1, [slot]: rank };
      step(s, [{ player: 0, type: 'cast', spell: slot, x: me.x, z: me.z - 3 }]);
      for (let i = 1; i < ticks; i++) { setOrder(me, { kind: 'idle' }); setOrder(foe, { kind: 'idle' }); step(s); }
      return { s, me, foe };
    };
    it('last longer for Grusk with each rank', () => {
      for (const [i, seconds] of [4, 5, 6, 7].entries()) {
        const { me } = used('grusk', 'e', i + 1);
        for (const k of ['frenzy', 'leech'] as const) expect(me.fx[k]!.left).toBeCloseTo(seconds, 0);
      }
    });
    it('give Bram bonus AD with each rank, for attacks and abilities', () => {
      for (const [i, more] of [12, 18, 24, 30].entries()) {
        const { s, me } = used('bram', 'e', i + 1, ['Sword']);
        expect(damageOf(s, me)).toBeCloseTo(wardenOf('bram').damage + 10 + more);
        expect(mightOf(s.players[0], me).ad).toBe(10 + more);
      }
      const shot = (primed: boolean) => {
        const { s, me, foe } = used('bram', 'e', 4, [], 22);
        if (!primed) me.fx = {};
        const before = foe.hp;
        step(s, [{ player: 0, type: 'cast', spell: 'r', x: foe.x, z: foe.z }]);
        for (let i = 0; i < 30; i++) { setOrder(me, { kind: 'idle' }); setOrder(foe, { kind: 'idle' }); step(s); }
        return before - foe.hp;
      };
      expect(shot(true) - shot(false)).toBeCloseTo(1.5 * 30 * getsThrough(wardenOf('brannoc').armor!), 0);
    });
    it('cost Vesper less with each rank', () => {
      for (const [i, [mana, wait]] of [[40, 15], [36, 13], [32, 11], [28, 9]].entries()) {
        const { s } = used('vesper', 'e', i + 1);
        expect(200 - s.players[0].mana).toBeCloseTo(mana, 0);
        expect(s.players[0].cooldowns.e).toBeCloseTo(wait, 0);
      }
      const { s, me } = pair('vesper');
      s.players[0].spells.e = 4;
      s.players[0].mana = 28;
      step(s, [{ player: 0, type: 'cast', spell: 'e', x: me.x, z: me.z - 3 }]);
      expect(s.players[0].busy?.slot).toBe('e');
    });
    it('make only the first hit stronger, be it an attack or an ability', () => {
      const m = 100;
      for (const [id, slot, items, more] of [['vesper', 'w', ['Worldstaff'], 70 + 0.2 * m], ['lyris', 'e', ['Runic Claymore'], 65 + 0.4 * 22 + 0.3 * 55]] as const) {
        const start = () => used(id, slot, 4, [...items], 14);
        // An attack, and the one after it.
        const blows = (edge: boolean) => {
          const { s, me, foe } = start();
          expect(me.fx.edge!.power).toBeCloseTo(more);
          if (!edge) delete me.fx.edge;
          me.x = 0; me.z = 61; foe.facing = Math.atan2(me.x - foe.x, me.z - foe.z);
          const out: number[] = [];
          for (let i = 0, hp = foe.hp; i < 80 && out.length < 2; i++) {
            setOrder(foe, { kind: 'idle' });
            step(s, i ? [] : [{ player: 0, type: 'attack', target: foe.id }]);
            if (hp - foe.hp > 5) out.push(hp - foe.hp);
            hp = foe.hp;
          }
          return out;
        };
        const [a, b] = [blows(true), blows(false)];
        const kept = getsThrough(id === 'vesper' ? wardenOf('brannoc').resist! : wardenOf('brannoc').armor!);
        expect(a[0] - b[0], id).toBeCloseTo(more * kept, 0);
        expect(a[1] - b[1], id).toBeCloseTo(0, 0);
        const thrown = (edge: boolean) => {
          const { s, me, foe } = start();
          if (!edge) delete me.fx.edge;
          me.x = 0; me.z = 58; foe.facing = Math.atan2(me.x - foe.x, me.z - foe.z);
          const before = foe.hp;
          step(s, [{ player: 0, type: 'cast', spell: 'q', x: foe.x, z: foe.z }]);
          for (let i = 0; i < 24; i++) { setOrder(me, { kind: 'idle' }); setOrder(foe, { kind: 'idle' }); step(s); }
          expect(me.fx.edge).toBeUndefined();
          return before - foe.hp;
        };
        expect(thrown(true) - thrown(false), id).toBeCloseTo(more * getsThrough(wardenOf('brannoc').resist!), 0);
      }
    });
    it('make every fireball hotter while Ignara burns', () => {
      const { s, me } = used('ignara', 'e', 4, ['Worldstaff']);
      const m = 100;
      expect(damageOf(s, me)).toBeCloseTo(wardenOf('ignara').damage + 0.4 * m + 16 + 0.15 * m);
      me.fx = {};
      expect(damageOf(s, me)).toBeCloseTo(wardenOf('ignara').damage + 0.4 * m);
    });
    it('say so', () => {
      const said = (id: WardenId, slot: Slot) => abilityFacts(wardenOf(id).abilities[slot]);
      expect(said('grusk', 'e')).toContain('for 4 / 5 / 6 / 7 s');
      expect(said('bram', 'e')).toContain('12 / 18 / 24 / 30 bonus AD');
      expect(said('vesper', 'e')).toContain('40 / 36 / 32 / 28 mana, 15 / 13 / 11 / 9 s wait');
      expect(said('vesper', 'w')).toContain('25 / 40 / 55 / 70 (+20% AP) more to the first enemy it hits');
    });
  });
  it('is written on every ability, with what it adds now', () => {
    const { s } = pair('grusk', 'brannoc', ['Oathblade']);
    const m = mightOf(s.players[0]);
    expect(worthOf({ ad: 1, ap: 1 }, m)).toBe(61);
    expect(abilityFacts(wardenOf('grusk').abilities.q)).toContain('Physical damage 55 / 90 / 125 / 160 (+100% bonus AD)');
    expect(abilityFacts(wardenOf('grusk').abilities.q, m)).toContain('(+100% bonus AD, now +33)');
    for (const id of WARDEN_IDS) for (const slot of SLOTS) {
      const facts = abilityFacts(wardenOf(id).abilities[slot]);
      expect(facts).not.toMatch(/undefined|NaN|\(\)/);
      if (Object.keys(NATURES[id].spells[slot]).some((k) => k !== 'deals')) expect(facts, `${id} ${slot}`).toMatch(/bonus AD|% AP/);
    }
  });
});

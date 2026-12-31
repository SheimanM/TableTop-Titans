import { describe, expect, it } from 'vitest';
import { cleanCommand, isGameState } from '../src/net/check';
import { checksum } from '../src/net/room';
import { DT, HERO, TICK_RATE } from '../src/sim/balance';
import { botCommands } from '../src/sim/bot';
import { addUnit, createGame, heroOf, isPet, step, workersOf, type Command, type GameState, type Unit } from '../src/sim/game';
import { FOUNTAINS, dist, openness } from '../src/sim/map';
import { nearestFree } from '../src/sim/nav';
import { has } from '../src/sim/spells';
import { SLOTS, WARDENS, WARDEN_IDS, abilityFacts, manaOf, wardenOf, type Slot, type WardenId } from '../src/sim/wardens';

const OPEN = { x: 57, z: 83 };
const run = (s: GameState, seconds: number, first: Command[] = []) => {
  step(s, first);
  for (let i = 1; i < seconds * TICK_RATE; i++) step(s);
};
/** Two wardens facing each other on open ground, with a friend beside the first and everything learned. */
function arena(id: WardenId, rank = 1, gap = 6) {
  const s = createGame(['good', 'good', 'evil', 'evil'], [id, 'edric', 'grusk', 'bram']);
  const [me, friend, foe, far] = s.players.map((p) => heroOf(s, p.id));
  s.units = [me, friend, foe, far];
  s.buildings = [];
  Object.assign(me, { x: OPEN.x - 4, z: OPEN.z });
  Object.assign(friend, { x: OPEN.x - 6, z: OPEN.z + 5, hp: 300 });
  Object.assign(foe, { x: OPEN.x - 4 + gap, z: OPEN.z, maxHp: 5000, hp: 4000 });
  Object.assign(far, { x: FOUNTAINS.evil.x, z: FOUNTAINS.evil.z });
  for (const p of s.players) { p.spells = { q: rank, w: rank, e: rank, r: rank }; p.level = 16; p.mana = 200; }
  // Nobody strikes by themselves, so only the ability counts.
  for (const u of s.units) u.cooldown = 99;
  return { s, me, friend, foe };
}
const cast = (spell: Slot, to: { x: number; z: number }, player = 0): Command => ({ player, type: 'cast', spell, x: to.x, z: to.z });

describe('wardens', () => {
  it('are twenty, with names and abilities of their own', () => {
    expect(WARDEN_IDS).toHaveLength(20);
    expect(new Set(WARDEN_IDS.map((id) => wardenOf(id).name)).size).toBe(20);
    const all = WARDEN_IDS.flatMap((id) => SLOTS.map((k) => wardenOf(id).abilities[k]));
    expect(new Set(all.map((a) => a.name)).size).toBe(80);
    for (const a of all) expect(abilityFacts(a)).not.toMatch(/undefined|NaN/);
  });

  it.each(WARDEN_IDS.flatMap((id) => SLOTS.map((k) => [id, k, wardenOf(id).abilities[k].name] as const)))('%s %s: %s does what it says', (id, slot) => {
    const a = wardenOf(id).abilities[slot];
    for (const rank of [1, 4]) {
      const { s, me, friend, foe } = arena(id, rank);
      const [mine, theirs, near] = [{ ...me }, foe.hp, friend.hp];
      me.hp = me.maxHp / 2;
      const helps = typeof a.gives === 'object' && 'friend' in a.gives;
      step(s, [cast(slot, helps ? friend : foe)]);
      expect(s.events.find((e) => e.type === 'refused')).toBeUndefined();
      expect(s.players[0].mana).toBeCloseTo(200 - manaOf(a, rank), 0);
      expect(s.players[0].cooldowns[slot]).toBeGreaterThan(a.cooldown[rank - 1] - 0.1);
      const who = helps ? friend : me;
      if (a.boost?.hidden) expect(has(me, 'hidden')).toBe(true);
      if (a.boost?.shield) expect(who.fx.shield!.power).toBe(a.boost.shield[rank - 1]);
      if (a.boost?.immune) expect(has(who, 'immune')).toBe(true);
      if (a.boost?.heal && helps) expect(friend.hp - near).toBeGreaterThan(Math.min(friend.maxHp - near, a.boost.heal[rank - 1]) - 1);
      if (a.summon) expect(s.units.filter(isPet)).toHaveLength(a.summon.count[rank - 1]);
      // What guests are sent must pass their checks at every moment of it.
      const seen = new Set<string>();
      for (let i = 0; i < 2.5 * TICK_RATE; i++) {
        if (i % 3 === 0) expect(isGameState(JSON.parse(JSON.stringify({ ...s, events: [] })))).toBe(true);
        for (const k of Object.keys(foe.fx)) seen.add(k);
        step(s);
      }
      const hit = a.hit ?? a.zone?.hit;
      if (hit) expect(theirs - foe.hp + HERO.regen * 2.6).toBeGreaterThan(((hit.damage?.[rank - 1] ?? 0) + (hit.share ?? 0) * 5000) * 0.95);
      for (const k of ['stun', 'root', 'silence', 'slow', 'weak', 'burn'] as const) if (hit?.[k]) expect(seen).toContain(k);
      if (a.dash) expect(dist(me, mine)).toBeGreaterThan(a.rams ? 2 : 4); // a ram ends at the enemy
      if (a.blink) expect(dist(me, mine)).toBeGreaterThan(3);
      if (a.zone?.boost?.tough) expect(has(me, 'tough')).toBe(true);
    }
  });

  it('lob a bottle that leaves a burning puddle, and leap over walls to where they come down', () => {
    const { s, me, foe } = arena('pim', 1);
    const full = foe.hp;
    step(s, [cast('e', foe)]);
    run(s, 0.8);
    expect(foe.hp).toBeGreaterThanOrEqual(full); // the bottle is still in the air
    run(s, 0.2);
    const broken = foe.hp;
    expect(full - broken).toBeGreaterThan(24);
    run(s, 3);
    expect(broken - foe.hp).toBeGreaterThan(35);
    foe.x += 30; // out of the fire
    const safe = foe.hp;
    run(s, 1);
    expect(foe.hp).toBeGreaterThanOrEqual(safe);
    expect(s.zones).toHaveLength(1);
    run(s, 2.2);
    expect(s.zones).toHaveLength(0);
    s.players[0].busy = null;
    const far = nearestFree({ x: me.x + 14, z: me.z });
    const from = { x: me.x, z: me.z };
    step(s, [cast('r', far)]);
    run(s, 0.35);
    expect(dist(me, from)).toBeLessThan(0.01); // still pressing the button
    run(s, 1.1);
    expect(dist(me, far)).toBeLessThan(1);
    expect(me.dash).toBeNull();
  });

  it('are never cut short by another ability or the way home', () => {
    for (const id of WARDEN_IDS) {
      for (const slot of SLOTS) {
        const a = wardenOf(id).abilities[slot];
        expect(a.takes, a.name).toBeGreaterThanOrEqual(a.windup ?? 0);
        if (a.kind === 'channeled' && a.zone && !a.zone.range) expect(a.takes, a.name).toBe(a.zone.seconds);
        const { s, foe, friend } = arena(id);
        const helps = typeof a.gives === 'object' && 'friend' in a.gives;
        step(s, [cast(slot, helps ? friend : foe)]);
        const p = s.players[0];
        expect(p.busy?.slot, a.name).toBe(slot);
        const other = SLOTS.find((k) => k !== slot)!;
        for (let t = 2; t < a.takes * TICK_RATE - 0.5; t++) {
          step(s, [cast(other, foe), { player: 0, type: 'recall' }]);
          expect(p.busy?.slot, a.name).toBe(slot);
          expect(p.cooldowns[other], a.name).toBe(0);
          expect(heroOf(s, 0).recall).toBe(0);
        }
        run(s, 0.15);
        expect(p.busy, a.name).toBeNull();
      }
    }
  });

  it('keep going for their whole time, even through a stun', () => {
    const { s, me, foe } = arena('grusk', 1, 4);
    const before = foe.hp;
    step(s, [cast('w', foe)]);
    me.fx.stun = { left: 1, power: 1, by: 0 };
    run(s, WARDENS.grusk.abilities.w.zone.seconds);
    expect(before - foe.hp).toBeGreaterThan(WARDENS.grusk.abilities.w.zone.hit.damage[0] * 6 - 10);
  });

  it('call lightning down on everyone close, once, however far they get before it strikes', () => {
    const { s, me, foe } = arena('zephon', 1, 14);
    const hp = foe.hp;
    step(s, [cast('r', foe)]);
    expect(has(foe, 'doom')).toBe(true);
    expect(has(heroOf(s, 3), 'doom')).toBe(false); // far away
    const far = nearestFree({ x: me.x + 30, z: me.z });
    Object.assign(foe, { x: far.x, z: far.z });
    run(s, 1);
    expect(foe.hp).toBeGreaterThan(hp - 1);
    run(s, 1);
    expect(hp - foe.hp).toBeGreaterThan(100);
    expect(hp - foe.hp).toBeLessThan(170);
    expect(has(foe, 'doom')).toBe(false);
  });

  it('refuse to call a storm down on nobody', () => {
    const { s, foe } = arena('zephon', 1, 40);
    step(s, [cast('r', foe)]);
    expect(s.events.some((e) => e.type === 'refused')).toBe(true);
    expect(s.players[0].mana).toBeGreaterThan(199);
  });

  it('roll faster as a ball of lightning, which shocks whoever is near', () => {
    const way = (ball: boolean) => {
      const { s, me, foe } = arena('zephon', 1, 4);
      const [x, z, hp] = [me.x, me.z, foe.hp];
      step(s, ball ? [cast('e', foe)] : []);
      run(s, 1);
      const hurt = hp - foe.hp;
      step(s, [{ player: 0, type: 'move', x: x - 20, z }]);
      run(s, 1);
      return { far: Math.abs(me.x - x), hurt };
    };
    const [walks, rolls] = [way(false), way(true)];
    expect(rolls.far).toBeGreaterThan(walks.far * 1.3);
    expect(rolls.hurt).toBeGreaterThan(5);
    expect(walks.hurt).toBeLessThan(1);
  });

  it('send a skull that hunts one enemy down and then bounces to another', () => {
    const { s, me, foe } = arena('marrow', 1, 10);
    const other = heroOf(s, 3);
    Object.assign(other, { x: foe.x - 2, z: foe.z + 4, maxHp: 5000, hp: 4000 });
    const when = new Map<number, number>();
    step(s, [cast('e', foe)]);
    for (let i = 1; i < 3 * TICK_RATE; i++) {
      for (const u of [foe, other]) if (!when.has(u.id) && u.hp < 3990) when.set(u.id, i / TICK_RATE);
      step(s);
    }
    expect(when.get(foe.id)).toBeGreaterThan(0.8);
    expect(when.get(other.id)).toBeGreaterThan(when.get(foe.id)!);
    expect(s.shots).toHaveLength(0);
    expect(me.hp).toBe(me.maxHp);
  });

  it('let a totem and a serpent arrive before they do anything', () => {
    const heal = arena('marrow');
    run(heal.s, 0.4, [cast('w', heal.friend)]);
    expect(heal.friend.hp).toBeLessThan(304); // wardens mend a little by themselves
    run(heal.s, 3);
    expect(heal.friend.hp).toBeGreaterThan(330);
    const rain = arena('marrow');
    run(rain.s, 1.1, [cast('r', rain.foe)]);
    expect(rain.foe.hp).toBeGreaterThanOrEqual(4000);
    run(rain.s, 3);
    expect(rain.foe.hp).toBeLessThan(3950);
  });

  it('let Vorgath drink in sips and call his bat down first', () => {
    const { s, foe } = arena('vorgath');
    run(s, 0.3, [cast('q', foe)]);
    expect(foe.hp).toBeGreaterThanOrEqual(4000);
    run(s, 0.15);
    const once = 4000 - foe.hp;
    expect(once).toBeGreaterThan(10);
    run(s, 0.5);
    expect(4000 - foe.hp).toBeGreaterThan(once * 2.5);
    const bat = arena('vorgath');
    run(bat.s, 0.35, [cast('e', bat.foe)]);
    expect(bat.foe.hp).toBeGreaterThanOrEqual(4000);
    run(bat.s, 0.6);
    expect(bat.foe.hp).toBeLessThan(3960);
  });

  it('let Vorgath leap to a warden rather than to a nearer soldier, and drain everyone around', () => {
    const { s, me, foe } = arena('vorgath', 1, 13);
    const pawn = addUnit(s, 'footman', 'evil', 2, { x: me.x - 3, z: me.z });
    const close = addUnit(s, 'footman', 'evil', 2, { x: foe.x, z: foe.z + 4 });
    for (const u of [pawn, close]) Object.assign(u, { hp: 900, maxHp: 900, cooldown: 99 });
    me.hp = 200;
    run(s, 0.55, [cast('r', pawn)]);
    expect(dist(me, foe)).toBeLessThan(5);
    expect(foe.hp).toBeGreaterThanOrEqual(4000);
    run(s, 0.1);
    expect(has(foe, 'stun')).toBe(true);
    run(s, 1);
    expect(foe.hp).toBeLessThan(3900);
    expect(close.hp).toBeLessThan(870);
    expect(pawn.hp).toBe(900);
    expect(me.hp).toBeGreaterThan(260);
    expect(isGameState(s)).toBe(true);
  });

  it('refuse Vorgath a feast with nobody in reach, and let him feast on when his prey dies', () => {
    const none = arena('vorgath', 1, 30);
    step(none.s, [cast('r', none.foe)]);
    expect(none.s.events).toContainEqual({ type: 'refused', player: 0, reason: 'No enemy close enough' });
    const { s, me, foe } = arena('vorgath', 1, 8);
    const close = addUnit(s, 'footman', 'evil', 2, { x: me.x + 8, z: me.z + 4 });
    Object.assign(close, { hp: 900, maxHp: 900, cooldown: 99 });
    foe.hp = 10;
    run(s, 0.7, [cast('r', foe)]);
    expect(foe.hp).toBeLessThanOrEqual(0);
    const left = close.hp;
    run(s, 1);
    expect(close.hp).toBeLessThan(left - 30);
  });

  it('are left by their wolves, but not by their flowers, when they fall', () => {
    for (const [id, slot, stay] of [['fenra', 'w', 0], ['ellewyn', 'w', 1]] as const) {
      const { s, me, foe } = arena(id);
      const kind = wardenOf(id).abilities[slot].summon?.kind ?? 'carnation';
      addUnit(s, kind, me.team, me.owner, { x: me.x - 4, z: me.z });
      me.hp = 1;
      foe.cooldown = 0;
      run(s, 1.5, [{ player: 2, type: 'attack', target: me.id }]);
      expect(me.hp).toBe(0);
      expect(s.units.filter((u) => u.kind === kind)).toHaveLength(stay);
    }
  });

  it('summon creatures that fight and leave again', () => {
    const { s, foe } = arena('fenra');
    const before = foe.hp;
    run(s, 6, [cast('w', foe)]);
    expect(foe.hp).toBeLessThan(before);
    run(s, WARDENS.fenra.abilities.w.summon.seconds);
    expect(s.units.filter(isPet)).toHaveLength(0);
  });
});

describe('effects', () => {
  const put = (u: Unit, kind: keyof Unit['fx'], left: number, power = 1) => { u.fx[kind] = { left, power, by: 0 }; };
  it('stun, roots and silence each stop what they should', () => {
    const { s, foe } = arena('brannoc');
    const at = { x: foe.x, z: foe.z };
    put(foe, 'stun', 1);
    step(s, [cast('e', { x: foe.x, z: foe.z + 9 }, 2)]);
    expect(s.events).toContainEqual({ type: 'refused', player: 2, reason: 'Stunned' });
    run(s, 0.8, [{ player: 2, type: 'move', x: foe.x + 9, z: foe.z }]);
    expect(dist(foe, at)).toBeLessThan(0.01);
    run(s, 1, [{ player: 2, type: 'move', x: foe.x + 9, z: foe.z }]);
    expect(dist(foe, at)).toBeGreaterThan(3);
    const { s: t, me } = arena('brannoc');
    put(me, 'root', 1);
    step(t, [cast('e', { x: me.x, z: me.z + 9 })]);
    expect(me.dash).toBeNull();
    step(t, [cast('w', { x: me.x + 9, z: me.z })]);
    expect(t.players[0].cooldowns.w).toBeGreaterThan(0);
    delete me.fx.root;
    put(me, 'silence', 1);
    step(t, [cast('q', { x: me.x + 9, z: me.z })]);
    expect(t.players[0].cooldowns.q).toBe(0);
  });
  it('a shield takes the damage first, and what is immune cannot be held', () => {
    const { s, me, foe } = arena('ignara');
    put(foe, 'shield', 9, 100);
    put(foe, 'immune', 9);
    const hp = foe.hp;
    step(s, [cast('w', foe)]);
    run(s, 1);
    expect(foe.hp).toBeGreaterThanOrEqual(hp);
    expect(foe.fx.shield!.power).toBeCloseTo(40, 0);
    expect(has(foe, 'stun')).toBe(false);
    expect(me.hp).toBeGreaterThan(0);
  });
  it('someone invisible is safe from attacks until they strike', () => {
    const { s, me, foe } = arena('vesper', 1, 3);
    foe.cooldown = 0;
    step(s, [cast('w', me)]);
    const hp = me.hp;
    run(s, 1.5, [{ player: 2, type: 'attack', target: me.id }]);
    expect(me.hp).toBeGreaterThanOrEqual(hp);
    me.cooldown = 0;
    step(s, [{ player: 0, type: 'attack', target: foe.id }]);
    run(s, 0.6);
    expect(has(me, 'hidden')).toBe(false);
  });
  it('Kiru sends a blade of wind through everyone ahead, and only once the slash has come down', () => {
    const { s, me, foe } = arena('kiru', 1, 9);
    const start = foe.hp;
    run(s, 0.25, [{ type: 'cast', player: 0, spell: 'q', x: foe.x, z: foe.z }]);
    expect(foe.hp).toBeGreaterThanOrEqual(start);
    run(s, 0.5);
    expect(foe.hp).toBeLessThan(start);
    expect(s.shots.filter((m) => m.by === me.id)).toHaveLength(0);
  });
  it('Vesper steps out of the dark behind someone, and both daggers land a moment later', () => {
    const { s, me, foe } = arena('vesper', 1, 7);
    foe.hp = foe.maxHp * 0.6;
    const [hp, was] = [foe.hp, { x: me.x, z: me.z }];
    step(s, [cast('r', foe)]);
    expect(dist(me, foe)).toBeLessThan(6);
    expect((me.x - foe.x) * (was.x - foe.x) + (me.z - foe.z) * (was.z - foe.z)).toBeLessThan(0);
    run(s, 0.2);
    expect(foe.hp).toBeGreaterThanOrEqual(hp);
    run(s, 0.25);
    expect(hp - foe.hp).toBeGreaterThan(110);
    expect(has(foe, 'weak')).toBe(true);
  });
  it('the glass knife leaves the hand a moment after the press', () => {
    const { s, foe } = arena('vesper', 1, 4);
    step(s, [cast('q', foe)]);
    const hp = foe.hp;
    run(s, 0.1);
    expect(foe.hp).toBeGreaterThanOrEqual(hp);
    run(s, 0.4);
    expect(foe.hp).toBeLessThan(hp);
    expect(has(foe, 'slow')).toBe(true);
  });
  it('a hook drags its catch back, and nothing is pushed into a wall', () => {
    const { s, me, foe } = arena('hookmaw', 1, 14);
    run(s, 1.2, [cast('q', foe)]);
    expect(dist(me, foe)).toBeLessThan(6);
    for (const id of WARDEN_IDS) {
      const { s: t, foe: f } = arena(id, 4, 5);
      for (const slot of SLOTS) for (let i = 0; i < 30; i++) {
        t.players[0].mana = 200;
        step(t, i ? [] : [cast(slot, f)]);
        for (const u of t.units) expect(openness(u)).toBeGreaterThan(-0.5);
      }
    }
  });
  it('a hook stays in the hand until it is thrown', () => {
    const { s, foe } = arena('hookmaw', 1, 14);
    const before = foe.x;
    run(s, WARDENS.hookmaw.abilities.q.windup - DT, [cast('q', foe)]);
    expect(s.shots[0].wait).toBeGreaterThan(0);
    run(s, 0.2);
    expect(foe.x).toBe(before);
  });
  it('a meal is held close, eaten in bites that add up, and eating keeps both in place', () => {
    const { s, me, foe } = arena('hookmaw', 4, 9);
    const a = WARDENS.hookmaw.abilities.r;
    me.hp = 100;
    const [hp, x] = [foe.hp, me.x];
    const marks: number[] = [];
    step(s, [cast('r', foe), { player: 0, type: 'move', x: me.x - 20, z: me.z }]);
    for (let i = 1, last = foe.hp; i < a.takes * TICK_RATE; i++) {
      step(s);
      if (foe.hp < last - 20) marks.push(Math.round(i * DT * 100) / 100);
      last = foe.hp;
      expect(has(foe, 'stun')).toBe(true);
    }
    expect(Math.abs(me.x - x)).toBeLessThan(1);
    expect(dist(me, foe)).toBeLessThan(5);
    expect(marks).toHaveLength(4);
    marks.forEach((at, i) => expect(Math.abs(at - a.bites[i])).toBeLessThan(0.11));
    expect(hp - foe.hp).toBeGreaterThan(a.hit.damage[3] - 15);
    expect(hp - foe.hp).toBeLessThan(a.hit.damage[3] + 5);
    expect(me.hp).toBeGreaterThan(100 + a.hit.damage[3] * 0.6);
    // Once the one who eats falls, it is over.
    s.players[0].cooldowns.r = 0;
    run(s, 0.5);
    step(s, [cast('r', foe)]);
    me.hp = 0;
    const left = foe.hp;
    run(s, 1.5);
    expect(foe.hp).toBeGreaterThanOrEqual(left);
  });
  it('a combo swings three times, then bashes only who is close', () => {
    const { combo, hit, shape } = WARDENS.brannoc.abilities.q;
    for (const gap of [5, 9]) {
      const { s, me, foe } = arena('brannoc', 1, gap);
      const marks: number[] = [];
      let stunned = false;
      step(s, [cast('q', foe)]);
      for (let i = 1, last = foe.hp; i < 1.5 * TICK_RATE; i++) {
        Object.assign(foe, { x: OPEN.x - 4 + gap, z: OPEN.z, dash: null });
        Object.assign(me, { x: OPEN.x - 4, z: OPEN.z });
        step(s);
        if (foe.hp < last - 3) marks.push(i * DT);
        last = foe.hp;
        stunned ||= has(foe, 'stun');
      }
      const due = gap === 5 ? [...combo.at, combo.bash.at] : combo.at;
      expect(marks).toHaveLength(due.length);
      marks.forEach((at, i) => expect(Math.abs(at - due[i])).toBeLessThan(0.11));
      expect(stunned).toBe(gap === 5);
      expect(4000 - foe.hp).toBeGreaterThan(hit.damage[0] * 0.8);
    }
    expect(shape.range).toBeGreaterThan(combo.bash.range);
  });
  it('Shield Charge stops at the first enemy warden and stuns them', () => {
    const { s, me, foe } = arena('brannoc', 4, 8);
    step(s, [cast('e', { x: OPEN.x + 20, z: OPEN.z })]);
    let stunned = false;
    for (let i = 0; i < 0.7 * TICK_RATE; i++) { step(s); stunned ||= has(foe, 'stun'); }
    expect(stunned).toBe(true);
    expect(me.x).toBeLessThan(foe.x);
    expect(foe.hp).toBeLessThan(4000);
  });
  it('Rend strikes at the end of its windup, wide around him, and burns', () => {
    const { windup, shape } = WARDENS.fenra.abilities.q;
    const { s, foe } = arena('fenra', 1, shape.range - 1);
    run(s, windup - DT, [cast('q', foe)]);
    expect(foe.hp).toBeGreaterThanOrEqual(4000);
    run(s, 2 * DT);
    expect(foe.hp).toBeLessThan(4000);
    expect(has(foe, 'burn')).toBe(true);
  });
  it('Pounce stops at the first enemy warden and knocks them down', () => {
    const { s, me, foe } = arena('fenra', 1, 8);
    step(s, [cast('e', { x: OPEN.x + 20, z: OPEN.z })]);
    run(s, 0.5);
    expect(has(foe, 'stun')).toBe(true);
    expect(foe.fx.stun!.by).toBe(me.id);
    expect(me.x).toBeLessThan(foe.x);
  });
  it('Execute lands with the sword from the earth, and is ready again only if it ends a warden', () => {
    const a = WARDENS.brannoc.abilities.r;
    for (const share of [0.9, 0.3]) {
      const { s, foe } = arena('brannoc');
      foe.hp = foe.maxHp * share;
      let resets = 0;
      step(s, [cast('r', foe)]);
      run(s, a.bites[0] - 0.15);
      expect(foe.hp).toBeGreaterThan(foe.maxHp * share - 5);
      for (let i = 0; i < 0.4 * TICK_RATE; i++) { step(s); resets += s.events.filter((e) => e.type === 'reset' && e.target === foe.id).length; }
      expect(foe.hp > 0).toBe(share === 0.9);
      expect(resets).toBe(share === 0.9 ? 0 : 1);
      expect(s.players[0].cooldowns.r > 0).toBe(share === 0.9);
    }
  });
  it('a burn goes on after the fire, and pays whoever lit it', () => {
    const { s, foe } = arena('ignara');
    run(s, WARDENS.ignara.abilities.q.windup + 0.1, [cast('q', foe)]);
    expect(has(foe, 'burn')).toBe(true);
    foe.hp = 5;
    foe.maxHp = 600;
    run(s, 3);
    expect(s.players[2].deaths).toBe(1);
    expect(s.players[0].kills).toBe(1);
  });
});

describe('Ignara', () => {
  const windup = WARDENS.ignara.abilities.r.windup;
  it('stands still while she gathers an ability, and it is lost if she falls', () => {
    const { s, me, foe } = arena('ignara');
    const [at, hp] = [{ x: me.x, z: me.z }, foe.hp];
    run(s, windup - 0.1, [cast('r', foe), { player: 0, type: 'move', x: me.x - 9, z: me.z }]);
    expect(dist(me, at)).toBeLessThan(0.3); // a friend may nudge her a little
    expect(foe.hp).toBeGreaterThanOrEqual(hp);
    run(s, 0.5);
    expect(dist(me, at)).toBeGreaterThan(1);
    expect(foe.hp).toBeLessThan(hp);
    const { s: t, me: she, foe: he } = arena('ignara');
    step(t, [cast('r', he)]);
    she.hp = 0;
    run(t, 2);
    expect(he.hp).toBeGreaterThanOrEqual(4000);
  });
  it('sends a crescent over everyone until it meets an enemy warden, however far', () => {
    const { s, me, friend, foe } = arena('ignara', 1, 60);
    const soldier = { ...structuredClone(foe), id: s.nextId++, kind: 'ram' as const, owner: null, warden: null, x: me.x + 12, hp: 500, maxHp: 500 };
    s.units.push(soldier);
    Object.assign(friend, { x: me.x + 6, z: me.z });
    const hp = friend.hp;
    run(s, windup + 0.8, [cast('r', foe)]);
    expect(soldier.hp).toBe(500);
    expect(friend.hp).toBeGreaterThanOrEqual(hp);
    expect(s.shots).toHaveLength(1);
    const before = foe.hp;
    run(s, 1.5);
    expect(before - foe.hp).toBeGreaterThan(200);
    expect(s.shots).toHaveLength(0);
  });
  it('loses a crescent that meets nobody at the edge of the map', () => {
    const { s, me } = arena('ignara', 1, 30);
    run(s, windup + 0.5, [cast('r', { x: me.x, z: me.z + 9 })]);
    expect(s.shots).toHaveLength(1);
    run(s, 8);
    expect(s.shots).toHaveLength(0);
  });
});

describe('Torrgar', () => {
  it('stuns everyone ahead with Rift, and only once the hammer lands', () => {
    const { windup, shape } = WARDENS.torrgar.abilities.q;
    const { s, me, foe } = arena('torrgar', 1, shape.range - 2);
    const hp = foe.hp;
    run(s, windup - 0.1, [cast('q', foe), { player: 0, type: 'move', x: me.x - 9, z: me.z }]);
    expect(foe.hp).toBeGreaterThanOrEqual(hp);
    expect(isGameState(structuredClone(s))).toBe(true);
    run(s, 0.15);
    expect(foe.hp).toBeLessThan(hp);
    expect(has(foe, 'stun')).toBe(true);
    expect(s.shots).toHaveLength(0);
  });
  it('hits all around him with Worldbreaker once he lands, and nobody outside', () => {
    const { windup, shape } = WARDENS.torrgar.abilities.r;
    for (const [far, hit] of [[shape.radius - 1, true], [shape.radius + 6, false]] as const) {
      const { s, me, foe } = arena('torrgar', 1, far);
      const hp = foe.hp;
      // Aimed the other way, because it goes all around.
      run(s, windup - 0.1, [cast('r', { x: me.x - 5, z: me.z })]);
      expect(foe.hp).toBeGreaterThanOrEqual(hp);
      expect(isGameState(structuredClone(s))).toBe(true);
      run(s, 0.15);
      expect(has(foe, 'stun')).toBe(hit);
    }
  });
});

describe('Caelia', () => {
  it('rises first and then swoops onto the place aimed at', () => {
    const { windup } = WARDENS.caelia.abilities.e;
    const { s, me, foe } = arena('caelia', 1, 9);
    const [hp, x] = [foe.hp, me.x];
    run(s, windup - 0.1, [cast('e', foe), { player: 0, type: 'move', x: me.x - 9, z: me.z }]);
    expect(me.x).toBeCloseTo(x, 1); // nothing carries them off while they rise
    expect(foe.hp).toBeGreaterThanOrEqual(hp);
    expect(isGameState(structuredClone(s))).toBe(true);
    run(s, 0.4);
    expect(me.x - x).toBeGreaterThan(5);
    expect(foe.hp).toBeLessThan(hp);
    expect(has(foe, 'weak')).toBe(true);
  });
  it('never sets off after falling', () => {
    const { s, me, foe } = arena('caelia', 1, 9);
    const hp = foe.hp;
    run(s, 0.2, [cast('e', foe)]);
    me.hp = 0;
    run(s, 1);
    expect(foe.hp).toBeGreaterThanOrEqual(hp);
    expect(s.shots).toHaveLength(0);
  });
});

describe('a match of wardens', () => {
  it('stays the same in every copy, whoever plays', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let round = 0; round < 5; round++) {
      const picks = WARDEN_IDS.slice(round * 4, round * 4 + 4);
      const s = createGame(['good', 'good', 'evil', 'evil'], picks);
      let copy: GameState | null = null;
      // All four start together in the open, so a lot happens at once.
      s.players.forEach((p, i) => {
        Object.assign(heroOf(s, i), { x: OPEN.x + (i < 2 ? -7 : 7), z: OPEN.z + (i % 2 ? 4 : -4) });
        Object.assign(p, { level: 16, spells: { q: 3, w: 3, e: 3, r: 3 } });
      });
      for (let i = 0; i < 25 * TICK_RATE; i++) {
        for (const p of s.players) p.mana = HERO.mana;
        if (copy) for (const p of copy.players) p.mana = HERO.mana;
        const list = s.players.flatMap((p) => [
          ...botCommands(s, p.id),
          ...(rnd() < 0.05 ? [cast(SLOTS[Math.floor(rnd() * 4)], { x: OPEN.x + rnd() * 30 - 15, z: OPEN.z + rnd() * 30 - 15 }, p.id)] : []),
        ]).flatMap((c) => cleanCommand(c, c.player) ?? []);
        step(s, list);
        if (copy) step(copy, structuredClone(list));
        if (i % 60 === 59) {
          if (copy) expect(checksum(copy)).toBe(checksum(s));
          const sent = JSON.parse(JSON.stringify({ ...s, events: [] }));
          expect(isGameState(sent)).toBe(true);
          copy = sent;
        }
        for (const u of s.units) expect(Number.isFinite(u.x + u.z + u.hp)).toBe(true);
      }
      expect(workersOf(s, 0).length).toBeGreaterThan(0);
    }
  }, 60_000);
  it('refuses made-up wardens and shots', () => {
    const s = JSON.parse(JSON.stringify(createGame(['good', 'evil'], ['pim', 'isolde'])));
    expect(isGameState(s)).toBe(true);
    const spoil = (f: (t: GameState) => void) => { const t = structuredClone(s); f(t); return isGameState(t); };
    expect(spoil((t) => { t.players[0].warden = 'constructor' as WardenId; })).toBe(false);
    expect(spoil((t) => { t.players[0].warden = 'kiru'; })).toBe(false);
    const shot = { id: 1, x: 0, z: 0, by: 1, player: 0, slot: 'q' as Slot, rank: 1, dx: 1, dz: 0, left: 5, wait: 0, hit: [], extra: 0 };
    expect(spoil((t) => { t.shots.push({ ...shot, id: t.nextId - 1 }); })).toBe(false);
    expect(DT).toBe(0.05);
  });
});

describe('Lyris', () => {
  it('looses seven arrows that each hurt whoever they strike', () => {
    const { s, me, foe } = arena('lyris', 1, 9);
    const { windup, shape, hit } = WARDENS.lyris.abilities.w;
    const other = { ...structuredClone(foe), id: s.nextId++, kind: 'ram' as const, owner: null, warden: null, x: me.x + 7, z: me.z + 5, hp: 900, maxHp: 900 };
    s.units.push(other);
    const hp = foe.hp;
    step(s, [cast('w', foe)]);
    expect(s.shots).toHaveLength(shape.fan.count);
    // A state with all of them in it can be sent to the others.
    const online = createGame(['good', 'good', 'evil', 'evil'], ['lyris', 'edric', 'grusk', 'bram']);
    online.players[0].spells.w = 1;
    step(online, [cast('w', { x: 0, z: 0 })]);
    expect(online.shots).toHaveLength(shape.fan.count);
    expect(isGameState({ ...JSON.parse(JSON.stringify(online)), events: [] })).toBe(true);
    run(s, windup - 0.1);
    expect(foe.hp).toBeGreaterThanOrEqual(hp);
    run(s, 0.6);
    // More than one of them meets a warden at this distance, and someone beside is struck by others.
    expect(hp - foe.hp).toBeGreaterThan(hit.damage[0] * 1.5);
    expect(hp - foe.hp).toBeLessThan(hit.damage[0] * shape.fan.count);
    expect(other.hp).toBeLessThan(900);
    expect(s.shots).toHaveLength(0);
  });
  it('steps to any side without turning', () => {
    for (const [x, z] of [[0, 9], [0, -9], [9, 0], [-9, 0]]) {
      const { s, me } = arena('lyris', 1, 14);
      me.facing = Math.PI / 2;
      const from = { x: me.x, z: me.z };
      step(s, [cast('e', { x: me.x + x, z: me.z + z })]);
      expect(me.facing).toBeCloseTo(Math.PI / 2);
      run(s, 0.3);
      expect((me.x - from.x) * Math.sign(x) + (me.z - from.z) * Math.sign(z)).toBeGreaterThan(6);
    }
  });
});

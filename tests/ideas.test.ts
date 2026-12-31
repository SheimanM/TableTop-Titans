import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isGameState } from '../src/net/check';
import { TICK_RATE } from '../src/sim/balance';
import { botCommands } from '../src/sim/bot';
import { addUnit, createGame, heroOf, isAlive, step, strike, type Command, type GameState, type Unit } from '../src/sim/game';
import { EVERYTHING, NATURE, useIdeas } from '../src/sim/ideas';
import { FOUNTAINS, dist } from '../src/sim/map';
import { has } from '../src/sim/spells';
import { WARDENS, WARDEN_IDS, fromAfar, type Ability, type Slot, type WardenId } from '../src/sim/wardens';

const before = JSON.stringify(WARDENS);
const OPEN = { x: 57, z: 83 };
const run = (s: GameState, seconds: number, first: Command[] = []) => { step(s, first); for (let i = 1; i < seconds * TICK_RATE; i++) { step(s); expect(isGameState(JSON.parse(JSON.stringify({ ...s, events: [] })))).toBe(true); } };
function duel(id: WardenId, against: WardenId = 'grusk', gap = 6) {
  const s = createGame(['good', 'evil', 'evil'], [id, against, 'bram']);
  const [me, foe, far] = s.players.map((p) => heroOf(s, p.id));
  s.units = [me, foe, far]; s.buildings = [];
  Object.assign(me, { x: OPEN.x - 4, z: OPEN.z });
  Object.assign(foe, { x: OPEN.x - 4 + gap, z: OPEN.z, maxHp: 5000, hp: 4000, facing: -Math.PI / 2 });
  Object.assign(far, { x: FOUNTAINS.evil.x, z: FOUNTAINS.evil.z, maxHp: 5000, hp: 4000 });
  for (const p of s.players) { p.spells = { q: 1, w: 1, e: 1, r: 1 }; p.level = 10; }
  for (const u of s.units) u.cooldown = 99;
  return { s, me, foe, far };
}
const cast = (spell: Slot, to: { x: number; z: number }, player = 0): Command => ({ player, type: 'cast', spell, x: to.x, z: to.z });
const refused = (s: GameState) => s.events.find((e) => e.type === 'refused');
/** Health lost between two moments, without what grows back. */
const lost = (u: Unit, f: () => void) => { const was = u.hp; f(); return was - u.hp; };
const soldier = (s: GameState, at: { x: number; z: number }) => { const u = addUnit(s, 'footman', 'evil', 1, at); u.cooldown = 99; return u; };

// Armor and kinds of damage have tests of their own, in scaling.test.ts. Without them the numbers here are the plain ones.
beforeEach(() => useIdeas(EVERYTHING.filter((i) => i !== NATURE)));
afterEach(() => useIdeas([]));

describe('ideas', () => {
  it('turn off without a trace', () => {
    const on = JSON.stringify(WARDENS);
    useIdeas([]);
    expect(JSON.stringify(WARDENS) === before).toBe(true);
    expect(on === before).toBe(false);
  });
  it('1 Vorgath pays in health', () => {
    const { s, me, foe } = duel('vorgath');
    expect(lost(me, () => step(s, [cast('e', foe)]))).toBeCloseTo(35, 0);
    expect(s.players[0].mana).toBe(200);
    me.hp = 30; s.players[0].busy = null; s.shots = [];
    step(s, [cast('w', me)]);
    expect(refused(s)).toBeTruthy();
  });
  it('2 Slows stop movement abilities', () => {
    const { s, me, foe } = duel('zephon');
    step(s, [cast('w', foe)]);
    expect(has(foe, 'stun')).toBe(false);
    const p = s.players[1]; p.warden = 'brannoc'; foe.warden = 'brannoc';
    step(s, [cast('e', me, 1)]);
    expect(refused(s)).toBeTruthy();
    step(s, [cast('q', me, 1)]);
    expect(refused(s)).toBeUndefined();
  });
  it('3 Ellewyn\'s seed waits for the first to step on it', () => {
    const { s, foe } = duel('ellewyn', 'grusk', 12);
    run(s, 3, [cast('q', { x: foe.x - 6, z: foe.z })]);
    expect(has(foe, 'root')).toBe(false);
    step(s, [{ player: 1, type: 'move', x: foe.x - 8, z: foe.z }]);
    for (let i = 0; i < 20 && !has(foe, 'root'); i++) step(s);
    expect(has(foe, 'root')).toBe(true);
    expect(s.zones).toHaveLength(0);
  });
  it('4 Hookmaw eats soldiers of his own team', () => {
    const { s, me } = duel('hookmaw');
    me.hp = 300;
    run(s, 1, [cast('e', me)]);
    expect(me.hp).toBeLessThan(310);
    const enemy = soldier(s, { x: me.x, z: me.z + 4 });
    const f = soldier(s, { x: me.x, z: me.z + 5 }); f.team = 'good'; f.owner = 0;
    s.players[0].cooldowns.e = 0;
    const [xp, gold] = [s.players[0].xp, s.stock.good.gold];
    step(s, [cast('e', me)]);
    expect(isAlive(f)).toBe(false);
    expect(isAlive(enemy)).toBe(true);
    expect(me.hp).toBeGreaterThan(410);
    expect([s.players[0].xp, s.stock.good.gold]).toEqual([xp, gold]);
  });
  it('5 Sythar halves healing', () => {
    const { s, foe } = duel('sythar');
    foe.hp = 300; foe.maxHp = 1000;
    step(s, [cast('w', foe)]);
    expect(foe.fx.blight!.power).toBe(0.5);
  });
  it('6 Bram hurts most up close', () => {
    const hit = (gap: number) => { const { s, foe } = duel('bram', 'grusk', gap); foe.fx.root = { left: 5, power: 1, by: 0 }; return lost(foe, () => run(s, 0.6, [cast('q', foe)])); };
    expect(hit(3.8)).toBeGreaterThan(hit(15) * 1.6);
  });
  it('7 Morwen\'s two enemies share damage', () => {
    const { s, me, foe } = duel('morwen');
    const f = soldier(s, { x: foe.x + 4, z: foe.z }); f.hp = f.maxHp = 5000;
    run(s, 0.8, [cast('q', foe)]);
    expect(has(foe, 'tie') && has(f, 'tie')).toBe(true);
    const was = foe.hp;
    expect(lost(f, () => { strike(s, me, foe, 100, false); step(s); })).toBeCloseTo((was - foe.hp) * 0.4, 0);
  });
  it('8 Fenra stuns only the burning', () => {
    for (const burning of [false, true]) {
      const { s, me, foe } = duel('fenra');
      if (burning) run(s, 1, [cast('q', foe)]);
      run(s, 0.4, [cast('e', foe)]);
      expect(has(foe, 'stun')).toBe(burning);
      expect(dist(me, foe)).toBeLessThan(6);
    }
  });
  it('9 Isolde freezes who strikes the shield up close', () => {
    for (const gap of [4, 12]) {
      const { s, me, foe } = duel('isolde', 'grusk', gap);
      step(s, [cast('e', me)]);
      strike(s, foe, me, 20, false); step(s);
      expect(has(foe, 'root')).toBe(gap === 4);
    }
  });
  it('10 Grusk picks his axe up', () => {
    const { s, me, foe } = duel('grusk', 'bram', 6);
    run(s, 1.2, [cast('q', foe)]);
    expect(s.zones).toHaveLength(1);
    expect(s.players[0].cooldowns.q).toBeGreaterThan(5);
    const z = s.zones[0];
    run(s, 2.4, [{ player: 0, type: 'move', x: z.x, z: z.z }]);
    expect(s.zones).toHaveLength(0);
    expect(s.players[0].cooldowns.q).toBe(0);
    Object.assign(foe, { x: me.x + 6, z: me.z, dash: null }); foe.fx = {};
    expect(lost(foe, () => run(s, 1, [cast('q', foe)]))).toBeGreaterThan(65);
    expect(has(me, 'honed')).toBe(false);
  });
  it('11 Lyris hits harder from afar', () => {
    const hit = (gap: number, k: Slot | null) => { const { s, me, foe } = duel('lyris', 'grusk', gap); if (!k) me.cooldown = 0; return lost(foe, () => run(s, k ? 0.9 : 0.1, [k ? cast(k, foe) : { player: 0, type: 'attack', target: foe.id }])); };
    expect(hit(18, 'q')).toBeGreaterThan(hit(4, 'q') * 1.4);
    expect(hit(15, null)).toBeGreaterThan(hit(4, null) * 1.4);
  });
  it('12 Brannoc\'s thrust readies his swings', () => {
    const { s, me, foe } = duel('brannoc', 'grusk', 4);
    run(s, 1.5, [cast('q', foe)]);
    expect(has(foe, 'stun')).toBe(false);
    expect(has(foe, 'silence')).toBe(true);
    expect(s.players[0].cooldowns.q).toBeGreaterThan(4);
    me.hp = me.maxHp;
    run(s, 0.5, [cast('w', foe)]);
    expect(s.players[0].cooldowns.q).toBe(0);
  });
  it('14 Kiru blows shots away', () => {
    for (const wind of [false, true]) {
      const { s, me, foe } = duel('kiru', 'lyris', 12);
      if (wind) step(s, [cast('w', me)]);
      foe.cooldown = 0; delete me.fx.shield;
      const hurt = lost(me, () => run(s, 1, [cast('q', me, 1)]));
      if (wind) expect(hurt).toBeLessThan(1); else expect(hurt).toBeGreaterThan(40);
    }
  });
  it('15 Torrgar\'s wall blocks the way, and people walk round it', () => {
    const { s, me } = duel('torrgar');
    const u = soldier(s, { x: me.x + 10, z: me.z + 6 }); u.team = 'evil';
    const foe = heroOf(s, 1);
    Object.assign(foe, { x: me.x + 11, z: me.z + 5 });
    run(s, 0.6, [cast('q', { x: me.x + 10, z: me.z })]);
    expect(s.zones).toHaveLength(1);
    delete foe.fx.stun;
    let crossed = Infinity;
    step(s, [{ player: 1, type: 'move', x: me.x + 11, z: me.z - 5 }]);
    for (let i = 0; i < 60; i++) { step(s); if (foe.z < me.z && i < crossed) { crossed = i; const along = foe.x - me.x; if (s.zones.length) expect(along < 4 || along > 18).toBe(true); } }
    expect(crossed).toBeGreaterThan(12);
    expect(crossed).toBeLessThan(60);
  });
  it('16 Ignara\'s third hit erupts', () => {
    const { s, me, foe } = duel('ignara');
    me.cooldown = 0;
    run(s, 0.75, [{ player: 0, type: 'attack', target: foe.id }]);
    expect(foe.fx.ember!.power).toBe(1);
    for (let n = 0; n < 2; n++) { me.cooldown = 0; me.swing = { target: foe.id, left: 0.01, struck: false }; const e = lost(foe, () => step(s)); if (n) { expect(e).toBeGreaterThan(60); expect(s.events.some((x) => x.type === 'erupt')).toBe(true); } }
    expect(has(foe, 'ember')).toBe(false);
  });
  it('17 Vesper hits harder from behind', () => {
    const { s, me, foe } = duel('vesper');
    const front = lost(foe, () => { strike(s, me, foe, 100, false); step(s); });
    foe.facing = Math.PI / 2;
    expect(lost(foe, () => { strike(s, me, foe, 100, false); step(s); })).toBeGreaterThan(front + 28);
  });
  it('18 Edric throws back what he blocks', () => {
    const { s, me, foe } = duel('edric');
    run(s, 1.1, [cast('e', me)]);
    strike(s, foe, me, 60, false); step(s);
    expect(s.players[0].kept).toBeCloseTo(60, 0);
    expect(lost(foe, () => run(s, 0.8, [cast('q', foe)]))).toBeGreaterThan(115);
    expect(s.players[0].kept).toBe(0);
  });
  it('19 Pim\'s dynamite is bigger in fire', () => {
    const { s, foe } = duel('pim', 'grusk', 10);
    run(s, 1, [cast('e', { x: foe.x + 6, z: foe.z })]);
    expect(lost(foe, () => run(s, 0.8, [cast('q', { x: foe.x + 6, z: foe.z })]))).toBeGreaterThan(70);
  });
  it('20 Each of Caelia\'s blessings adds a third to her lance', () => {
    const hits = [0, 1, 2, 3, 4].map((n) => {
      const { s, me, foe } = duel('caelia', 'grusk', 8);
      for (let i = 0; i < n; i++) { s.players[0].cooldowns.w = 0; run(s, 1.1, [cast('w', me)]); }
      expect(s.players[0].kept).toBe(Math.min(3, n));
      return lost(foe, () => run(s, 0.8, [cast('q', foe)]));
    });
    expect(hits[1] - hits[0]).toBeCloseTo(70 / 3, 0);
    expect(hits[3] - hits[0]).toBeCloseTo(70, 0);
    expect(hits[4]).toBeCloseTo(hits[3], 0);
  });
  // Each match by itself, because all five together can take longer than a slow computer is given.
  it.each([0, 1, 2, 3, 4])('hold up in a whole match between computer players, wardens of row %i', (g) => {
    const s = createGame([...Array(2).fill('good'), ...Array(2).fill('evil')], WARDEN_IDS.slice(g * 4, g * 4 + 4));
    for (const p of s.players) { p.spells = { q: 2, w: 2, e: 2, r: 1 }; p.level = 7; }
    for (let i = 0; i < 6000 && !s.winner; i++) {
      step(s, s.players.flatMap((p) => botCommands(s, p.id)));
      if (i % 50 === 0) expect(isGameState(JSON.parse(JSON.stringify({ ...s, events: [] })))).toBe(true);
    }
    for (const u of s.units) expect(Number.isFinite(u.x + u.z + u.hp)).toBe(true);
  }, 60_000);
});

describe('general changes', () => {
  it('casting holds everyone\'s feet, except in what is made for moving', () => {
    for (const [id, slot, walks] of [['sythar', 'q', false], ['grusk', 'w', true], ['vorgath', 'w', true]] as const) {
      const { s, me } = duel(id, 'bram', 40);
      step(s, [cast(slot, me), { player: 0, type: 'move', x: me.x, z: me.z + 10 }]);
      const from = { x: me.x, z: me.z };
      for (let i = 0; i < 8; i++) step(s);
      expect(dist(me, from) > 2).toBe(walks);
      run(s, 1.5);
      expect(dist(me, from)).toBeGreaterThan(5); // the order still counts afterwards
    }
  });
  it('Torrgar\'s armor stays, adds up to twice its size and takes damage at full strength', () => {
    const { s, me, foe } = duel('torrgar', 'grusk', 20);
    for (let i = 0; i < 3; i++) { s.players[0].cooldowns.w = 0; run(s, 1, [cast('w', me)]); }
    expect(me.fx.plate!.power).toBe(180);
    run(s, 20);
    expect(me.fx.plate!.power).toBe(180);
    me.hp = me.maxHp;
    strike(s, foe, me, 100, false); step(s);
    expect(me.fx.plate!.power).toBeCloseTo(80, 5);
    expect(me.hp).toBe(me.maxHp);
    strike(s, foe, me, 100, false); step(s);
    expect(has(me, 'plate')).toBe(false);
    expect(me.maxHp - me.hp).toBeCloseTo(20, 0);
  });
  it('Torrgar stops at the first warden', () => {
    const { s, me, foe } = duel('torrgar', 'grusk', 7);
    run(s, 0.3, [cast('e', { x: me.x + 30, z: me.z })]);
    expect(me.x).toBeLessThan(foe.x);
  });
  it('Pim\'s ultimate can end him: alone it pays nobody, together it pays the one he took along', () => {
    for (const both of [false, true]) {
      const { s, me, foe } = duel('pim', 'grusk', 10);
      me.hp = 40; if (both) foe.hp = 100;
      const [mine, theirs] = s.players;
      const before = { gold: s.stock.evil.gold, xp: theirs.xp + theirs.level * 1e4 };
      run(s, 1.6, [cast('r', foe)]);
      expect(isAlive(me)).toBe(false);
      expect(isAlive(foe)).toBe(!both);
      expect(mine.deaths).toBe(1);
      expect([mine.kills, theirs.kills]).toEqual(both ? [1, 1] : [0, 0]);
      expect(s.stock.evil.gold > before.gold).toBe(both);
      expect(theirs.xp + theirs.level * 1e4 > before.xp).toBe(both);
    }
  });
  it('Hookmaw leaves smog where he has been, and nobody is hurt twice at once', () => {
    const { s, me, foe } = duel('hookmaw', 'grusk', 12);
    foe.hp = foe.maxHp = 10000;
    run(s, 1, [cast('w', me)]);
    const from = { x: me.x, z: me.z };
    run(s, 2.2, [{ player: 0, type: 'move', x: me.x + 30, z: me.z }]);
    expect(s.zones.filter((z) => z.tail).length).toBeGreaterThan(5);
    // Behind him, out of the cloud, the ground still hurts.
    const last = s.zones.filter((z) => z.tail).sort((a, b) => dist(b, me) - dist(a, me))[0];
    expect(dist(last, me)).toBeGreaterThan(9);
    foe.x = last.x; foe.z = last.z; foe.path = []; foe.order = { kind: 'idle' };
    const hp = foe.hp; let hits = 0;
    for (let i = 0; i < 10; i++) { step(s); hits += s.events.filter((e) => e.type === 'hit' && e.target === foe.id && e.by === me.id).length; }
    expect(foe.hp).toBeLessThan(hp);
    expect(hits).toBeLessThanOrEqual(2);
    expect(dist(from, me)).toBeGreaterThan(15);
    run(s, 9);
    expect(s.zones.length).toBe(0);
  });
  it('what burns goes on burning', () => {
    for (const [id, slot] of [['fenra', 'q'], ['ignara', 'q'], ['ignara', 'r'], ['bram', 'w'], ['pim', 'e']] as const) {
      const { s, foe } = duel(id);
      run(s, 1.4, [cast(slot, foe)]);
      expect(has(foe, 'burn')).toBe(true);
    }
  });
  it('has everyone walk equally fast', () => {
    for (const id of WARDEN_IDS) {
      const { s, me } = duel(id);
      expect(WARDENS[id].speed).toBe(12);
      const z = me.z;
      run(s, 1, [{ player: 0, type: 'move', x: me.x, z: me.z + 20 }]);
      expect(me.z - z, id).toBeCloseTo(12, 0);
    }
  });
  it('attacks as far as MS asked', () => {
    const at = (r: number) => WARDEN_IDS.filter((id) => WARDENS[id].range === r).sort();
    expect(at(4.8)).toEqual(['brannoc', 'edric', 'fenra', 'grusk', 'hookmaw', 'kiru', 'torrgar', 'vesper']);
    expect(at(7)).toEqual(['caelia', 'vorgath']);
    // Her lance is no shot: she stands for all of it, and wind doesn't stop it.
    expect([fromAfar('caelia'), fromAfar('vorgath')]).toEqual([false, true]);
    for (const [id, gap] of [['kiru', 4.8], ['caelia', 7]] as const) {
      const { s, me, foe } = duel(id, 'grusk', gap + 3.5);
      me.cooldown = 0;
      const x = me.x;
      expect(lost(foe, () => run(s, 0.8, [{ player: 0, type: 'attack', target: foe.id }]))).toBeGreaterThan(5);
      expect(me.x).toBe(x);
    }
  });
  it('reaches as MS asked', () => {
    const { torrgar, grusk, vesper, brannoc, kiru, ignara, lyris, morwen, pim } = WARDENS;
    const range = (a: { shape: { range: number } }) => a.shape.range;
    expect([torrgar.abilities.q, grusk.abilities.q, vesper.abilities.q].map(range)).toEqual([23.4, 24.7, 22.1]);
    expect([brannoc.abilities.w, kiru.abilities.q, ignara.abilities.q].map(range)).toEqual([18, 18, 18]);
    expect(vesper.abilities.e.blink[0]).toBe(14.3);
    expect(lyris.abilities.e.dash[0]).toBe(8);
    expect([WARDENS.bram.abilities.q.shape.range, grusk.abilities.w.zone.radius, WARDENS.marrow.abilities.r.zone.radius]).toEqual([16.2, 9.4, 10.8]);
    expect([morwen.abilities.r.zone.range, pim.abilities.r.shape.range, lyris.abilities.r.shape.range]).toEqual([21, 27, 90]);
  });
});

describe('casting', () => {
  const walks = (s: GameState, u: Unit, seconds = 1) => { const at = { x: u.x, z: u.z }; run(s, seconds); return dist(u, at); };
  const go = (u: Unit): Command => ({ player: 0, type: 'move', x: u.x, z: u.z + 12 });

  it('instants are used while walking', () => {
    const instants = WARDEN_IDS.flatMap((id) => (['q', 'w', 'e', 'r'] as const).filter((k) => WARDENS[id].abilities[k].kind === 'instant').map((k) => `${id} ${k}`));
    expect(instants.sort()).toEqual(['edric e', 'edric w', 'grusk e', 'grusk r', 'hookmaw e', 'kiru r', 'torrgar w', 'vesper w', 'vorgath e', 'vorgath q']);
    for (const one of instants) {
      const [id, k] = one.split(' ') as [WardenId, Slot];
      const { s, me, foe } = duel(id);
      step(s, [go(me)]);
      const { facing } = me;
      step(s, [cast(k, foe)]);
      expect(s.players[0].busy?.slot, one).toBe(k);
      expect(walks(s, me, 0.3), one).toBeGreaterThan(2);
      expect(me.facing, one).toBeCloseTo(facing, 1);
    }
  });
  it('the feet are free once the shot has left, and not before', () => {
    for (const one of ['grusk q', 'edric q', 'vesper q', 'kiru q', 'lyris q', 'lyris w', 'morwen q']) {
      const [id, k] = one.split(' ') as [WardenId, Slot];
      const { s, me, foe } = duel(id);
      const a: Ability = WARDENS[id].abilities[k];
      step(s, [cast(k, foe)]);
      step(s, [go(me)]);
      expect(walks(s, me, a.windup! - 0.15), one).toBe(0);
      expect(walks(s, me, a.takes - a.windup!), one).toBeGreaterThan(1);
    }
  });
  it('a regular cast holds them to its end', () => {
    const { s, me, foe } = duel('isolde');
    step(s, [cast('q', foe)]);
    step(s, [go(me)]);
    expect(walks(s, me, WARDENS.isolde.abilities.q.takes - 0.15)).toBe(0);
    expect(walks(s, me)).toBeGreaterThan(5);
  });
  it('some are quicker than they were', () => {
    const now = structuredClone(WARDENS);
    useIdeas([]);
    const times = { edric: { r: 1.5 }, fenra: { w: 1.5 }, ellewyn: { q: 1.5, w: 1.5, e: 1.5, r: 1.5 }, marrow: { w: 1.3, e: 1.3 }, caelia: { q: 1.1, w: 1.2, r: 1.2 } };
    for (const [id, slots] of Object.entries(times)) for (const [k, by] of Object.entries(slots)) expect(WARDENS[id as WardenId].abilities[k as Slot].takes / now[id as WardenId].abilities[k as Slot].takes, `${id} ${k}`).toBeCloseTo(by, 1);
  });
});

describe('attacks', () => {
  const fights = (id: WardenId, gap: number) => {
    const all = duel(id, 'grusk', gap);
    all.me.cooldown = 0;
    step(all.s, [{ player: 0, type: 'attack', target: all.foe.id }]);
    expect(all.me.swing, id).toBeTruthy();
    return all;
  };
  const away = (u: Unit): Command => ({ player: 0, type: 'move', x: u.x, z: u.z + 12 });
  it('hold everyone still and always land, whatever is clicked', () => {
    for (const id of WARDEN_IDS) {
      const { s, me, foe } = fights(id, 4.2);
      const [x, hp] = [me.x, foe.hp];
      step(s, [away(me)]);
      let hit = -1; let left = -1;
      for (let i = 0; i < 30 && left < 0; i++) { step(s); if (hit < 0 && foe.hp < hp - 5) hit = i; if (me.z !== OPEN.z) left = i; }
      expect(me.x, id).toBeCloseTo(x, 0);
      expect(hit, id).toBeGreaterThan(2);
      // Shots may be left to fly. The others follow through first.
      if (fromAfar(id) && id !== 'vorgath') expect(left - hit, id).toBeLessThanOrEqual(1);
      else expect(left - hit, id).toBeGreaterThan(2);
    }
  });
  it('and abilities wait for each other', () => {
    const { s, me, foe } = fights('grusk', 4.2);
    const hp = foe.hp;
    step(s, [cast('q', foe)]);
    expect(s.players[0].busy).toBeNull();
    let hit = false;
    for (let i = 0; i < 30 && !s.players[0].busy; i++) { step(s); hit ||= foe.hp < hp - 5; }
    expect(hit).toBe(true);
    expect(s.players[0].busy!.slot).toBe('q');
    me.cooldown = 0;
    step(s, [{ player: 0, type: 'attack', target: foe.id }]);
    while (s.players[0].busy) { expect(me.swing).toBeNull(); me.cooldown = 0; step(s); }
  });
  it('only start by themselves when that is turned on', () => {
    const { s, me, foe } = duel('kiru', 'grusk', 8);
    me.cooldown = 0;
    run(s, 1, [{ player: 0, type: 'move', x: me.x, z: me.z + 2 }]);
    expect([me.order.kind, s.players[0].auto]).toEqual(['idle', false]);
    run(s, 0.2, [{ player: 0, type: 'auto', on: true }]);
    expect(me.order).toEqual({ kind: 'attack', target: foe.id });
    run(s, 0.2, [{ player: 0, type: 'auto', on: false }, { player: 0, type: 'stop' }]);
    expect(me.order.kind).toBe('idle');
    // An order is an order.
    run(s, 0.2, [{ player: 0, type: 'attack', target: foe.id }]);
    expect(me.order.kind).toBe('attack');
    expect(Array.from({ length: 20 }, (_, i) => botCommands({ ...s, tick: s.tick + i }, 1)).flat()).toContainEqual({ player: 1, type: 'auto', on: true });
  });
  it('are as frequent as before, and break off when stunned', () => {
    const count = () => { const { s, me, foe } = duel('kiru', 'grusk', 4.2); me.cooldown = 0; let n = 0; step(s, [{ player: 0, type: 'attack', target: foe.id }]); for (let i = 0; i < 200; i++) { foe.hp = 4000; foe.x = me.x + 4; foe.z = me.z; step(s); n += s.events.filter((e) => e.type === 'hit' && e.by === me.id).length; } return n; };
    const now = count();
    useIdeas([]);
    expect(Math.abs(now - count())).toBeLessThanOrEqual(1);
    useIdeas(EVERYTHING);
    const { s, me, foe } = fights('kiru', 4.2);
    me.fx.stun = { left: 0.5, power: 1, by: foe.id };
    expect(lost(foe, () => step(s))).toBeLessThan(5);
    expect(me.swing).toBeNull();
  });
});

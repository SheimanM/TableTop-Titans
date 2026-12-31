import { describe, expect, it } from 'vitest';
import { FIRST_MERCS, KNACKS, LOADOUT, MERCS, SOLDIERS, TICK_RATE, draftMercs, isLoadout, type MercKind, type SoldierKind } from '../src/sim/balance';
import { botCommands } from '../src/sim/bot';
import { addUnit, createGame, damageOf, heroOf, reaches, setOrder, speedOf, step, strike, type GameState, waitingOf } from '../src/sim/game';
import { shapeHits } from '../src/sim/spells';
import { WARDEN_IDS, fromAfar } from '../src/sim/wardens';
import { LANES, type Team } from '../src/sim/map';
import { isGameState } from '../src/net/check';
import { GuestRoom, HostRoom, type Link } from '../src/net/room';

/** Two wardens far away in their corners, no camps, and the middle of a lane to fight on. */
function field() {
  const s = createGame(['good', 'evil']);
  s.units = s.units.filter((u) => u.kind === 'hero');
  s.buildings = s.buildings.filter((b) => b.kind === 'keep');
  s.camps.forEach((c) => { c.respawn = 1e9; });
  return s;
}
const MID = LANES.top[6];
const put = (s: GameState, kind: SoldierKind, team: Team, dx: number, dz = 0) => {
  const u = addUnit(s, kind, team, team === 'good' ? 0 : 1, { x: MID.x + dx, z: MID.z + dz });
  setOrder(u, { kind: 'march', lane: 'top', next: team === 'good' ? 7 : 5, wave: false });
  return u;
};
/** Someone to be hit, who does nothing. */
const dummy = (s: GameState, team: Team, dx: number, dz = 0, kind: SoldierKind = 'footman') => {
  const u = put(s, kind, team, dx, dz);
  setOrder(u, { kind: 'idle' });
  u.hp = u.maxHp = 1e5;
  return u;
};
const run = (s: GameState, seconds: number) => { for (let i = 0; i < seconds * TICK_RATE; i++) step(s); };
const lost = (u: { hp: number; maxHp: number }) => u.maxHp - u.hp;

describe('loadouts', () => {
  it('are three different mercenaries', () => {
    expect(MERCS).toHaveLength(12);
    expect(isLoadout(FIRST_MERCS)).toBe(true);
    for (const bad of [null, 'golem', ['golem', 'drake'], ['golem', 'golem', 'drake'], ['golem', 'drake', 'footman'], ['golem', 'drake', 'toString'], ['golem', 'drake', 'sapper', 'hurler'], { length: 3 }]) expect(isLoadout(bad)).toBe(false);
  });
  it('are drawn at random for whoever has not chosen', () => {
    const [mine, theirs] = draftMercs([['golem', 'drake', 'sapper'], null], () => 0.999);
    expect(mine).toEqual(['golem', 'drake', 'sapper']);
    expect(isLoadout(theirs)).toBe(true);
    expect(theirs).toHaveLength(LOADOUT);
  });
  it('decide what each player can hire, teammates apart', () => {
    const s = createGame(['good', 'good', 'evil', 'evil'], [], [['golem', 'drake', 'sapper'], ['bogwitch', 'drummer', 'hurler']]);
    const b = s.buildings.find((o) => o.kind === 'mercs')!;
    b.team = 'good';
    s.stock.good.gold = 5000;
    const hire = (player: number, unit: MercKind) => { step(s, [{ player, type: 'hire', building: b.id, unit }]); return waitingOf(s, player).filter((u) => u.kind === unit).length; };
    expect(hire(0, 'wolfrider')).toBe(0);
    expect(hire(0, 'bogwitch')).toBe(0);
    expect(b.charges).toBe(3);
    expect(hire(0, 'sapper')).toBe(SOLDIERS.sapper.squad);
    expect(hire(1, 'bogwitch')).toBe(1);
    expect(b.charges).toBe(1);
  });
  it('are what computer players hire from', () => {
    const s = createGame(['good', 'evil'], [], [['golem', 'drummer', 'frostmage']]);
    const b = s.buildings.find((o) => o.kind === 'mercs')!;
    b.team = 'good';
    for (let i = 0; i < 4; i++) addUnit(s, 'footman', 'good', 0, heroOf(s, 0));
    s.players[0].gathered.gold = 1e6; // it only spends what it earned
    const seen = new Set<string>();
    for (let i = 0; i < 600; i++) {
      s.stock.good.gold = 3000;
      b.charges = 3;
      const orders = botCommands(s, 0, 'normal');
      for (const c of orders) if (c.type === 'hire') seen.add(c.unit);
      step(s, orders);
    }
    expect([...seen].sort()).toEqual(['drummer', 'frostmage', 'golem']);
  });
  it('travel to friends, who can only send real ones', () => {
    const make = (): Link => ({ send: () => {}, close: () => {}, onMessage: () => {}, onClose: () => {} });
    const [h, g] = [make(), make()];
    h.send = (t) => g.onMessage(t);
    g.send = (t) => h.onMessage(t);
    const host = new HostRoom('ABCDE', 'Ann');
    host.addLink(h);
    const guest = new GuestRoom(g, 'Bo', 'Bo-0123456789abcdef');
    host.chooseMercs(['golem', 'drake', 'sapper']);
    guest.chooseMercs(['stalker', 'drummer', 'hurler']);
    guest.chooseMercs(['stalker', 'stalker', 'hurler']); // a changed page
    expect(guest.lobby!.seats[0]!.mercs).toEqual(['golem', 'drake', 'sapper']);
    expect(host.lobby.seats[2]!.mercs).toEqual(['stalker', 'drummer', 'hurler']);
    host.start();
    expect(host.match!.state.players[2].mercs).toEqual(['stalker', 'drummer', 'hurler']);
    expect(guest.match!.state.players.every((p, i) => p.mercs.join() === host.match!.state.players[i].mercs.join())).toBe(true);
    const copy = structuredClone(host.match!.state);
    copy.events = [];
    expect(isGameState(copy)).toBe(true);
    copy.players[0].mercs = ['golem', 'golem', 'drake'];
    expect(isGameState(copy)).toBe(false);
  });
});

describe('what each mercenary does', () => {
  it('a bog witch heals friends around her, wardens too, and nobody else', () => {
    const s = field();
    const [near, far, foe] = [dummy(s, 'good', 5), dummy(s, 'good', 40), dummy(s, 'evil', -9, 8, 'ram')];
    const hero = Object.assign(heroOf(s, 0), { x: MID.x, z: MID.z + 4 });
    put(s, 'bogwitch', 'good', 0).order = { kind: 'idle' };
    for (const u of [near, far, foe]) u.hp = 5e4;
    hero.hp = 1;
    run(s, 2);
    expect(near.hp).toBeGreaterThan(5e4 + KNACKS.bogwitch!.aura!.regen!);
    expect(hero.hp).toBeGreaterThan(1 + KNACKS.bogwitch!.aura!.regen!);
    expect(far.hp).toBe(5e4);
    expect(foe.hp).toBeLessThanOrEqual(5e4);
  });
  it('a frost mage slows its target and those beside it', () => {
    const s = field();
    const [target, beside, away] = [dummy(s, 'evil', 9), dummy(s, 'evil', 11), dummy(s, 'evil', 22)];
    put(s, 'frostmage', 'good', 0);
    run(s, 1);
    expect(target.fx.slow).toBeDefined();
    expect(beside.fx.slow).toBeDefined();
    expect(away.fx.slow).toBeUndefined();
    expect(lost(beside)).toBeGreaterThan(0);
    expect(lost(beside)).toBeLessThan(lost(target));
    expect(speedOf(s, target)).toBeLessThan(SOLDIERS.footman.speed);
  });
  it('a goblin sapper runs past soldiers and blows up at the first building, along with whoever is beside it', () => {
    const s = field();
    const wall = s.buildings.find((b) => b.team === 'evil')!;
    const goblin = Object.assign(put(s, 'sapper', 'good', 0), { x: wall.x - 16, z: wall.z });
    // One in its way, and one at the wall.
    const [met, beside] = [Object.assign(dummy(s, 'evil', 0), { x: wall.x - 13, z: wall.z + 4 }), Object.assign(dummy(s, 'evil', 0), { x: wall.x - 11, z: wall.z + 4 })];
    const { xp } = s.players[1];
    run(s, 0.3);
    expect(goblin.target).toBe(wall.id);
    run(s, 3);
    expect(s.units).not.toContain(goblin);
    expect(5000 - wall.hp).toBeCloseTo(SOLDIERS.sapper.damage * KNACKS.sapper!.siege!, 5);
    expect(lost(met)).toBe(0);
    expect(lost(beside)).toBeCloseTo(SOLDIERS.sapper.damage * KNACKS.sapper!.splash!.share, 5);
    expect(s.players[1].xp).toBe(xp);
  });
  it('a goblin sapper never blows up at a soldier or a warden', () => {
    const s = field();
    const foe = dummy(s, 'evil', 3);
    Object.assign(heroOf(s, 1), { x: MID.x + 3, z: MID.z + 3 });
    const goblin = put(s, 'sapper', 'good', 0);
    run(s, 0.5);
    expect(goblin.target).toBe(null);
    expect(goblin.x).not.toBe(MID.x);
    expect(lost(foe)).toBe(0);
  });
  it('sappers and boulder hurlers hit buildings harder', () => {
    for (const kind of ['sapper', 'hurler'] as const) {
      const s = field();
      const wall = s.buildings.find((b) => b.team === 'evil')!;
      Object.assign(heroOf(s, 1), { x: MID.x, z: MID.z });
      const u = put(s, kind, 'good', 0);
      Object.assign(u, { x: wall.x - 14, z: wall.z });
      while (!s.events.some((e) => e.type === 'hit' && e.by === u.id)) step(s);
      expect(5000 - wall.hp).toBeCloseTo(SOLDIERS[kind].damage * KNACKS[kind]!.siege!, 5);
    }
  });
  it('a stone golem strikes and stuns everyone around it', () => {
    const s = field();
    const around = [dummy(s, 'evil', 3), dummy(s, 'evil', -3), dummy(s, 'evil', 0, 4)];
    const mate = dummy(s, 'good', 0, -3);
    put(s, 'golem', 'good', 0);
    while (!s.events.some((e) => e.type === 'splash')) step(s);
    for (const u of around) { expect(lost(u)).toBeGreaterThan(0); expect(u.fx.stun).toBeDefined(); }
    expect([lost(mate), mate.fx.stun]).toEqual([0, undefined]);
  });
  it('a night stalker leaves soldiers alone when it sees a warden', () => {
    const s = field();
    const soldier = dummy(s, 'evil', 4);
    const hero = Object.assign(heroOf(s, 1), { x: MID.x + 12, z: MID.z, maxHp: 1e5, hp: 1e5 });
    const u = put(s, 'stalker', 'good', 0);
    run(s, 1);
    expect(u.target).toBe(hero.id);
    run(s, 2);
    expect(lost(soldier)).toBeLessThanOrEqual(SOLDIERS.stalker.damage);
    expect(lost(hero)).toBeGreaterThan(0);
  });
  it('a war drummer makes soldiers around it stronger and faster, once, but not wardens', () => {
    const s = field();
    const mate = dummy(s, 'good', 4);
    const hero = Object.assign(heroOf(s, 0), { x: MID.x, z: MID.z + 4 });
    const [before, pace] = [damageOf(s, mate), speedOf(s, mate)];
    for (const dz of [0, 3]) put(s, 'drummer', 'good', 0, dz).order = { kind: 'idle' };
    run(s, 1);
    const { rage, speed } = KNACKS.drummer!.aura!;
    expect(damageOf(s, mate)).toBeCloseTo(before * (1 + rage!), 5);
    expect(speedOf(s, mate)).toBeCloseTo(pace * (1 + speed!), 5);
    expect(hero.fx.rage).toBeUndefined();
    s.units = s.units.filter((u) => u.kind !== 'drummer');
    run(s, 1);
    expect(damageOf(s, mate)).toBeCloseTo(before, 5);
  });
  it('a shieldbearer takes half of what flies, and all of a blow', () => {
    const s = field();
    const u = dummy(s, 'good', 0, 0, 'shieldbearer');
    const foe = dummy(s, 'evil', 30, 0, 'ram');
    strike(s, foe, u, 100, true);
    step(s);
    expect(lost(u)).toBeCloseTo(100 * (1 - KNACKS.shieldbearer!.wards!), 5);
    strike(s, foe, u, 100, false);
    step(s);
    expect(lost(u)).toBeCloseTo(150, 5);
  });
  it('a fire drake sets everyone near its target on fire', () => {
    const s = field();
    const [target, beside] = [dummy(s, 'evil', 6), dummy(s, 'evil', 9)];
    put(s, 'drake', 'good', 0);
    while (!s.events.some((e) => e.type === 'splash')) step(s);
    expect(target.fx.burn && beside.fx.burn).toBeTruthy();
    const was = lost(beside);
    run(s, 1);
    expect(lost(beside)).toBeGreaterThan(was + KNACKS.drake!.burn!.each * 0.9);
  });
});

describe('flying and Flak', () => {
  const FLAK = ['axethrower', 'frostmage', 'drake'];
  it('only those with Flak, towers and wardens who fight from afar can hurt a fire drake', () => {
    const s = field();
    const drake = dummy(s, 'evil', 5, 0, 'drake');
    for (const kind of Object.keys(SOLDIERS) as SoldierKind[]) expect(reaches(s, put(s, kind, 'good', 0), drake), kind).toBe(FLAK.includes(kind));
    for (const id of WARDEN_IDS) expect(reaches(s, { ...heroOf(s, 0), warden: id }, drake), id).toBe(fromAfar(id));
    expect(reaches(s, s.buildings[0], drake)).toBe(true);
    expect(reaches(s, drake, heroOf(s, 0))).toBe(true);
  });
  it('soldiers without Flak march on under it, and those with Flak shoot it down', () => {
    for (const [kind, hits] of [['footman', false], ['archer', false], ['mauler', false], ['axethrower', true], ['frostmage', true], ['drake', true]] as const) {
      const s = field();
      const drake = dummy(s, 'evil', 6, 0, 'drake');
      const u = put(s, kind, 'good', 0);
      run(s, 2);
      expect(lost(drake) > 0, kind).toBe(hits);
      if (!hits) expect([kind, u.target]).toEqual([kind, null]);
    }
  });
  it('blows that reach several on the ground pass under it', () => {
    for (const kind of ['golem', 'hurler', 'frostmage'] as const) {
      const s = field();
      const [foot, drake] = [dummy(s, 'evil', 3), dummy(s, 'evil', 4.5, 1, 'drake')];
      put(s, kind, 'good', 0).order = { kind: 'march', lane: 'top', next: 7, wave: false };
      for (let i = 0; i < 100 && !lost(foot); i++) step(s);
      if (kind !== 'frostmage') expect([kind, lost(drake), drake.fx.stun]).toEqual([kind, 0, undefined]);
      else expect(lost(drake)).toBeGreaterThan(0);
    }
  });
  it('towers and wizards hit it', () => {
    const s = field();
    const keep = s.buildings.find((b) => b.team === 'good')!;
    const drake = Object.assign(dummy(s, 'evil', 0, 0, 'drake'), { x: keep.x + 16, z: keep.z });
    run(s, 2);
    expect(lost(drake)).toBeGreaterThan(0);
  });
  it('a warden without Flak is told so and does not chase it, and their abilities miss it', () => {
    for (const [id, hits] of [['brannoc', false], ['ignara', true]] as const) {
      const s = createGame(['good', 'evil'], [id, 'grusk']);
      s.units = s.units.filter((u) => u.kind === 'hero');
      const me = Object.assign(heroOf(s, 0), { x: MID.x, z: MID.z });
      const drake = dummy(s, 'evil', 4, 0, 'drake');
      step(s);
      step(s, [{ player: 0, type: 'attack', target: drake.id }]);
      expect(me.order.kind, id).toBe(hits ? 'attack' : 'idle');
      expect(s.events.some((e) => e.type === 'refused' && e.reason.includes('Flak'))).toBe(!hits);
      expect(shapeHits(s, me, { kind: 'nova', radius: 12 }, drake).includes(drake)).toBe(hits);
      s.players[0].auto = true;
      run(s, 2);
      expect(lost(drake) > 0, id).toBe(hits);
    }
  });
  it('it flies over buildings and does not push anyone on the ground', () => {
    const s = field();
    s.buildings.push({ ...s.buildings[0], id: s.nextId++, kind: 'tower', team: 'good', x: MID.x + 5, z: MID.z });
    const [drake, foot] = [put(s, 'drake', 'good', 5), dummy(s, 'good', 5.2, 3.2)];
    drake.order = { kind: 'idle' };
    const was = { x: foot.x, z: foot.z };
    foot.z += 1.5; was.z += 1.5;
    Object.assign(drake, { x: foot.x, z: foot.z });
    run(s, 0.5);
    expect({ x: foot.x, z: foot.z }).toEqual(was);
    Object.assign(drake, { x: MID.x + 5, z: MID.z });
    run(s, 0.5);
    expect([drake.x, drake.z]).toEqual([MID.x + 5, MID.z]);
  });
});

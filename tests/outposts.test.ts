import type { WardenId } from '../src/sim/wardens';
import { describe, expect, it } from 'vitest';
import { ARMY_MAX, BUILDINGS, CAMP_RESPAWN, CAPTURE, FORT_GOLD, GUARDS_RETURN, HIRES, LOOKOUT, MERCS, RAID_WAIT, SOLDIERS, SUPPLIES, SUPPLIES_RETURN, TICK_RATE, WILD } from '../src/sim/balance';
import { addUnit, armyOf, armySize, blow, createGame, heroOf, isHired, statsOf, step, type Building, type Command, type GameState, waitingOf } from '../src/sim/game';
import { botCommands } from '../src/sim/bot';
import { BASES, CAMPS, FORT, FORTS, LANES, distToLine, type Outpost, type Team } from '../src/sim/map';
import { findPath, isBlocked } from '../src/sim/nav';
import { cleanCommand, isGameState } from '../src/net/check';

const run = (s: GameState, seconds: number, first: Command[] = []) => {
  step(s, first);
  for (let i = 1; i < seconds * TICK_RATE; i++) step(s);
};
const garrison = (s: GameState, b: Building) => s.units.filter((u) => u.camp === b.camp && u.hp > 0);
const post = (s: GameState, kind: Outpost, nth = 0) => s.buildings.filter((b) => b.kind === kind)[nth];
/** A match with nobody but the four wardens and the camps. */
const quiet = () => {
  const s = createGame(['good', 'good', 'evil', 'evil']);
  s.units = s.units.filter((u) => u.kind !== 'worker');
  for (const p of s.players) heroOf(s, p.id).maxHp = heroOf(s, p.id).hp = 1e5;
  return s;
};
const slay = (s: GameState, b: Building) => { s.units = s.units.filter((u) => u.camp !== b.camp); };
const put = (s: GameState, player: number, at: { x: number; z: number }, off = 6) => Object.assign(heroOf(s, player), { x: at.x + off, z: at.z, order: { kind: 'idle' } });
const take = (s: GameState, b: Building, player: number) => {
  slay(s, b);
  put(s, player, b);
  run(s, CAPTURE.seconds + 0.5);
  expect(b.team).toBe(s.players[player].team);
};
const smash = (s: GameState, b: Building, by: number) => { blow(heroOf(s, by), b, 1e6); step(s); };

describe('mercenary camps', () => {
  it('start neutral, and their guards attack everyone', () => {
    const s = quiet();
    const b = post(s, 'mercs');
    expect(b.team).toBe('neutral');
    expect(garrison(s, b)).toHaveLength(CAMPS[b.camp!].size);
    const worker = addUnit(s, 'worker', 'good', 0, { x: b.x + 9, z: b.z });
    run(s, 12);
    expect(worker.hp).toBeLessThanOrEqual(0);
  });
  it('can only be captured once the guards are dead', () => {
    const s = quiet();
    const b = post(s, 'mercs');
    put(s, 0, b);
    for (const g of garrison(s, b)) g.hp = g.maxHp = 1e6;
    run(s, CAPTURE.seconds + 2);
    expect(b.team).toBe('neutral');
    take(s, b, 0);
    run(s, CAMP_RESPAWN + 5);
    expect(garrison(s, b)).toHaveLength(0); // held, so no guards come back
  });
  it('sell stronger soldiers than the wild ones at experience camps', () => {
    const s = quiet();
    const [hired, wild] = (['good', 'neutral'] as const).map((team) => addUnit(s, 'mauler', team, team === 'good' ? 0 : null, BASES.good));
    expect([hired.maxHp, wild.maxHp]).toEqual([SOLDIERS.mauler.hp, WILD.mauler!.hp]);
    expect(statsOf(hired).damage).toBeGreaterThan(statsOf(wild).damage);
  });
  it('fill up again when nobody captures them', () => {
    const s = quiet();
    const b = post(s, 'mercs');
    slay(s, b);
    run(s, CAMP_RESPAWN - 2);
    expect(garrison(s, b)).toHaveLength(0);
    run(s, 3);
    expect(garrison(s, b)).toHaveLength(CAMPS[b.camp!].size);
  });
  it('sell soldiers for gold to either teammate', () => {
    const s = quiet();
    const b = post(s, 'mercs');
    s.stock.good.gold = 1000;
    const hire = (player: number): Command => ({ player, type: 'hire', building: b.id, unit: 'wolfrider' });
    step(s, [hire(0)]);
    const hired = (player: number) => [...armyOf(s, player), ...waitingOf(s, player)].filter(isHired).length;
    expect(hired(0)).toBe(0); // not theirs yet
    take(s, b, 0);
    const gold = s.stock.good.gold;
    step(s, [hire(1), hire(0), hire(2)]);
    expect([0, 1, 2].map(hired)).toEqual([SOLDIERS.wolfrider.squad, SOLDIERS.wolfrider.squad, 0]);
    expect(s.stock.good.gold).toBe(gold - 2 * SOLDIERS.wolfrider.cost.gold);
    step(s, [{ player: 0, type: 'hire', building: b.id, unit: 'footman' }]);
    expect([hired(0), b.charges]).toEqual([SOLDIERS.wolfrider.squad, HIRES.charges - 2]);
    // They come on top of a full army, and take none of its room.
    expect(armySize(s, 0)).toBe(0);
    for (let i = 0; i < ARMY_MAX; i++) addUnit(s, 'footman', 'good', 0, BASES.good);
    step(s, [hire(0)]);
    expect([armySize(s, 0), hired(0), b.charges]).toEqual([ARMY_MAX, 2 * SOLDIERS.wolfrider.squad, HIRES.charges - 3]);
  });
  it('share their hires between all kinds and both teammates, and get all of them back at once', () => {
    const s = quiet();
    const b = post(s, 'mercs');
    take(s, b, 0);
    s.stock.good.gold = 5000;
    const hire = (player: number, unit: (typeof MERCS)[number]): Command => ({ player, type: 'hire', building: b.id, unit });
    expect(b.charges).toBe(HIRES.charges);
    step(s, [hire(0, 'wolfrider')]);
    run(s, 20);
    step(s, [hire(1, 'axethrower'), hire(0, 'mauler')]);
    expect(b.charges).toBe(0);
    const gold = s.stock.good.gold;
    step(s, [hire(0, 'wolfrider'), hire(1, 'mauler')]);
    expect(s.stock.good.gold).toBe(gold);
    expect(s.events.filter((e) => e.type === 'refused')).toHaveLength(2);
    run(s, HIRES.seconds - 22); // counted from the first hire, not the last
    expect(b.charges).toBe(0);
    run(s, 3);
    expect([b.charges, b.cooldown]).toEqual([HIRES.charges, 0]);
  });
  it('bring nobody back sooner when they change hands', () => {
    const s = quiet();
    const b = post(s, 'mercs');
    take(s, b, 0);
    s.stock.good.gold = 5000;
    const hire: Command = { player: 0, type: 'hire', building: b.id, unit: 'mauler' };
    step(s, [hire, hire, hire]);
    const wait = b.cooldown;
    smash(s, b, 2);
    expect([b.team, b.charges]).toEqual(['neutral', 0]);
    expect(b.cooldown).toBeCloseTo(wait - 1 / TICK_RATE, 5);
    run(s, HIRES.seconds);
    expect(b.charges).toBe(HIRES.charges); // it fills up while nobody holds it, too
  });
  it('turn neutral when broken, and the guards return before anyone can capture them', () => {
    const s = quiet();
    const b = post(s, 'mercs');
    take(s, b, 0);
    put(s, 0, BASES.good, 12);
    smash(s, b, 2);
    expect(b.team).toBe('neutral');
    put(s, 2, b, 7);
    run(s, GUARDS_RETURN - 2);
    expect([b.team, garrison(s, b).length]).toEqual(['neutral', 0]);
    run(s, 3);
    expect(garrison(s, b).length).toBeGreaterThan(0);
  });
});

describe('raider camps', () => {
  it('leave everyone alone until struck', () => {
    const s = quiet();
    const b = post(s, 'raiders');
    const h = put(s, 0, b, 40);
    addUnit(s, 'worker', 'good', 0, { x: b.x + 8, z: b.z });
    run(s, 5);
    expect(garrison(s, b).every((g) => g.order.kind === 'idle')).toBe(true);
    Object.assign(h, { x: b.x - 9, z: b.z }); // in the open: on the other side is high ground
    run(s, 3);
    expect(h.order.kind).toBe('idle');
    const nearest = garrison(s, b).sort((p, q) => Math.hypot(p.x - h.x, p.z - h.z) - Math.hypot(q.x - h.x, q.z - h.z))[0];
    step(s, [{ player: 0, type: 'attack', target: nearest.id }]);
    run(s, 2);
    expect(garrison(s, b).every((g) => g.order.kind === 'attack')).toBe(true);
  });
  it('send a party that turns an enemy camp neutral, and then goes home', () => {
    const s = quiet();
    const b = post(s, 'raiders');
    const target = post(s, 'mercs', 1);
    const raid: Command = { player: 0, type: 'raid', building: b.id, target: target.id };
    take(s, b, 0);
    step(s, [raid]);
    expect(s.units.some((u) => u.kind === 'raider' && u.team === 'good')).toBe(false); // nobody holds the target
    take(s, target, 2);
    put(s, 2, BASES.evil, 12);
    step(s, [raid, raid]);
    expect(s.units.filter((u) => u.kind === 'raider' && u.team === 'good')).toHaveLength(SOLDIERS.raider.squad);
    expect(armySize(s, 0)).toBe(0);
    expect(b.cooldown).toBeGreaterThan(RAID_WAIT - 1);
    expect(isGameState(JSON.parse(JSON.stringify({ ...s, events: [] })))).toBe(true);
    let left = 120 * TICK_RATE;
    while (target.team !== 'neutral' && left-- > 0) step(s);
    expect(target.team).toBe('neutral');
    left = 120 * TICK_RATE;
    while (s.units.some((u) => u.kind === 'raider' && u.team === 'good') && left-- > 0) step(s);
    expect(left).toBeGreaterThan(0);
    expect(b.team).toBe('good');
  });
});

describe('resource camps', () => {
  it('pay the team once when captured, and again only after they are broken and new guards beaten', () => {
    const s = quiet();
    for (const b of s.buildings.filter((o) => o.kind === 'supplies' && o.x < o.z)) {
      const res = CAMPS[b.camp!].holds!;
      const had = { ...s.stock.good };
      take(s, b, 0);
      expect(s.stock.good).toEqual({ ...had, [res]: had[res] + SUPPLIES[res] });
      run(s, 5);
      expect(s.stock.good[res]).toBe(had[res] + SUPPLIES[res]);
    }
    const b = post(s, 'supplies');
    const res = CAMPS[b.camp!].holds!;
    put(s, 0, BASES.good, 12);
    const evil = s.stock.evil[res];
    smash(s, b, 2);
    put(s, 2, b);
    run(s, SUPPLIES_RETURN - 2);
    expect([b.team, s.stock.evil[res]]).toEqual(['neutral', evil]);
    run(s, 3);
    expect(garrison(s, b)).toHaveLength(CAMPS[b.camp!].size);
    take(s, b, 2);
    expect(s.stock.evil[res]).toBe(evil + SUPPLIES[res]);
    expect(isGameState(JSON.parse(JSON.stringify({ ...s, events: [] })))).toBe(true);
  }, 20_000);
});

describe('gold forts', () => {
  it('can be walked into through the gates only', () => {
    for (const f of FORTS) {
      const at = (a: number, r: number) => ({ x: f.x + Math.cos(f.facing + a) * r, z: f.z + Math.sin(f.facing + a) * r });
      for (const side of [0, Math.PI]) {
        const path = findPath(at(side, 27), at(side, 11));
        expect(path).toHaveLength(1);
      }
      const inside = findPath(at(Math.PI / 3, 26), at(Math.PI / 3, 12));
      expect(inside.length).toBeGreaterThan(1);
      let from = at(Math.PI / 3, 26);
      for (const p of inside) { // no step of the way crosses a wall
        for (let t = 0; t <= 1; t += 0.02) {
          const q = { x: from.x + (p.x - from.x) * t, z: from.z + (p.z - from.z) * t };
          expect(Math.min(...f.walls.map(([a, b]) => distToLine(q, a, b)))).toBeGreaterThan(1);
        }
        from = p;
      }
      expect(isBlocked(f)).toBe(true);
      expect(isBlocked({ x: f.guardhouse.x, z: f.guardhouse.z })).toBe(false);
      for (const lane of Object.values(LANES)) for (let i = 1; i < lane.length; i++) for (const l of f.lookouts) expect(distToLine(l, lane[i - 1], lane[i])).toBeGreaterThan(LOOKOUT.range);
    }
    expect(FORT.clearing).toBeGreaterThan(FORT.radius);
  });
  it('are defended by brutes and archers who stay on the wall', () => {
    const s = quiet();
    const b = post(s, 'guardhouse');
    const before = garrison(s, b).filter((u) => u.kind === 'lookout').map((u) => [u.x, u.z]);
    expect(before).toHaveLength(4);
    const h = put(s, 0, b, 0);
    run(s, 4);
    expect(h.hp).toBeLessThan(1e5 - 100);
    expect(garrison(s, b).filter((u) => u.kind === 'lookout').map((u) => [u.x, u.z])).toEqual(before);
  });
  it('go over to whoever breaks the guardhouse, pay a stream of gold, and shoot at the other side', () => {
    const s = quiet();
    const b = post(s, 'guardhouse');
    const owns = (team: Team) => {
      expect(b.team).toBe(team);
      expect(b.hp).toBe(BUILDINGS.guardhouse.hp);
      expect(garrison(s, b).map((u) => [u.kind, u.team])).toEqual(Array(4).fill(['lookout', team]));
    };
    smash(s, b, 0);
    owns('good');
    const gold = s.stock.good.gold;
    run(s, FORT_GOLD.seconds * 4 + 0.5);
    expect(s.stock.good.gold).toBe(gold + FORT_GOLD.amount * 4);
    expect(isGameState(JSON.parse(JSON.stringify({ ...s, events: [] })))).toBe(true);
    const foe = put(s, 2, CAMPS[b.camp!], 12);
    run(s, 3);
    expect(foe.hp).toBeLessThan(1e5);
    smash(s, b, 2);
    owns('evil');
  });
  it('mend a neutral guardhouse that is left alone', () => {
    const s = quiet();
    const b = post(s, 'guardhouse');
    b.hp = 100;
    run(s, 25);
    expect(b.hp).toBe(BUILDINGS.guardhouse.hp);
  });
});

it('computer players capture camps and hire from them', () => {
  // When they get to it differs a lot from one line-up to the next, so any of these will do.
  const seen = new Set<string>();
  for (const wardens of [['torrgar', 'fenra', 'isolde', 'marrow'], ['fenra', 'isolde', 'marrow', 'torrgar']] as WardenId[][]) {
    const s = createGame(['good', 'good', 'evil', 'evil'], wardens);
    for (let i = 0; i < 8 * 60 * TICK_RATE && !s.winner && seen.size < 2; i++) {
      const orders = s.players.flatMap((p) => botCommands(s, p.id));
      if (orders.some((c) => c.type === 'hire')) seen.add('hire');
      step(s, orders);
      if (s.events.some((e) => e.type === 'claimed' && e.kind === 'mercs')) seen.add('capture');
    }
  }
  expect([...seen].sort()).toEqual(['capture', 'hire']);
}, 20_000);

it('checks hire and raid orders from other browsers', () => {
  const [hire, raid] = [{ player: 1, type: 'hire', building: 3, unit: 'mauler' }, { player: 1, type: 'raid', building: 3, target: 4 }];
  expect(cleanCommand({ ...hire, player: 0, extra: 1 }, 1)).toEqual(hire);
  expect(cleanCommand(raid, 1)).toEqual(raid);
  expect(cleanCommand({ ...hire, unit: 'dragon' }, 1)).toBe(null);
  expect(cleanCommand({ ...raid, target: 'x' }, 1)).toBe(null);
});

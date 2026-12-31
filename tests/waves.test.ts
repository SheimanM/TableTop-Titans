import { describe, expect, it } from 'vitest';
import { cleanCommand, isGameState } from '../src/net/check';
import { ARMY_MAX, HIRES, INCOME, LEVELS, SOLDIERS, TICK_RATE, WAVE, rushCost, type SoldierKind } from '../src/sim/balance';
import { addUnit, armyMax, armyOf, armySize, incomeOf, keepOf, createGame, nextWave, setOrder, speedOf, step, waitingOf, type Command, type GameState } from '../src/sim/game';
import { BASES, PLOTS, dist } from '../src/sim/map';

/** A match without camps and workers, where Good holds a mercenary camp. */
function start() {
  const s = createGame(['good', 'good', 'evil', 'evil']);
  s.units = s.units.filter((u) => u.kind === 'hero');
  const camp = s.buildings.find((b) => b.kind === 'mercs')!;
  camp.team = 'good';
  s.stock.good.gold = 5000;
  return { s, camp };
}
const ready = (s: GameState, player: number, lane: 'top' | 'bottom', ...units: SoldierKind[]) => s.players[player].ready.push(...units.map((unit) => ({ unit, count: SOLDIERS[unit].squad, from: 1, lane })));
const untilWave = (s: GameState) => { do step(s); while (s.tick % (WAVE.every * TICK_RATE) !== 0); };

describe('waves', () => {
  it('set out for both teams and lanes at the same moment', () => {
    const { s } = start();
    ready(s, 0, 'top', 'footman');
    ready(s, 1, 'bottom', 'archer');
    ready(s, 2, 'top', 'spearman');
    step(s);
    expect(nextWave(s)).toBeCloseTo(WAVE.every - 1 / TICK_RATE, 5);
    for (let i = 0; i < WAVE.every * TICK_RATE - 2; i++) step(s);
    expect(s.players.map((p) => armyOf(s, p.id).length)).toEqual([0, 0, 0, 0]);
    step(s);
    expect(s.players.map((p) => armyOf(s, p.id).length)).toEqual([4, 4, 4, 0]);
    expect(s.players.map((p) => waitingOf(s, p.id).length)).toEqual([0, 0, 0, 0]);
    expect(armyOf(s, 1)[0].order).toMatchObject({ kind: 'march', lane: 'bottom', wave: true });
    expect(dist(armyOf(s, 0)[0], BASES.good)).toBeLessThan(25);
  });
  it('come more often once the match is ten minutes old', () => {
    const { s } = start();
    const sent = (from: number, to: number) => {
      const at: number[] = [];
      for (s.tick = from * TICK_RATE; s.tick < to * TICK_RATE;) {
        s.players[0].ready = [{ unit: 'ram', count: 1, from: 1, lane: 'top' }];
        const left = nextWave(s);
        step(s);
        if (!s.players[0].ready.length) { at.push(s.tick / TICK_RATE); expect(left).toBeCloseTo(1 / TICK_RATE, 5); }
      }
      return at;
    };
    expect(sent(0, 65)).toEqual([30, 60]);
    expect(sent(565, 645)).toEqual([570, 600, 620, 640]);
  });
  it('stay together however fast each of them is', () => {
    const { s } = start();
    ready(s, 0, 'top', 'ram', 'cavalry', 'footman', 'archer', 'mauler');
    untilWave(s);
    for (let i = 0; i < 20 * TICK_RATE; i++) step(s);
    const out = armyOf(s, 0).map((u) => dist(u, BASES.good));
    expect(Math.min(...out)).toBeGreaterThan(80);
    expect(Math.max(...out) - Math.min(...out)).toBeLessThan(25);
    // In a fight everyone is as fast as they are.
    const rider = armyOf(s, 0).find((u) => u.kind === 'cavalry')!;
    expect(speedOf(s, rider)).toBe(WAVE.pace);
    rider.target = 1;
    expect(speedOf(s, rider)).toBe(SOLDIERS.cavalry.speed);
  });
  it('take hired mercenaries along, who march at once only for more gold', () => {
    const { s, camp } = start();
    const hire = (now?: true): Command => ({ player: 0, type: 'hire', building: camp.id, unit: 'wolfrider', ...(now && { now }) });
    step(s, [hire()]);
    expect([armyOf(s, 0).length, waitingOf(s, 0).length, 5000 - s.stock.good.gold]).toEqual([0, 2, SOLDIERS.wolfrider.cost.gold]);
    const gold = s.stock.good.gold;
    step(s, [hire(true)]);
    expect([armyOf(s, 0).length, waitingOf(s, 0).length, gold - s.stock.good.gold]).toEqual([2, 2, rushCost('wolfrider').gold]);
    expect(rushCost('wolfrider').gold).toBeGreaterThan(SOLDIERS.wolfrider.cost.gold);
    expect(camp.charges).toBe(HIRES.charges - 2);
    const u = armyOf(s, 0)[0];
    expect([dist(u, camp) < 20, speedOf(s, u)]).toEqual([true, SOLDIERS.wolfrider.speed]);
    // Too little gold for that buys nothing.
    s.stock.good.gold = SOLDIERS.wolfrider.cost.gold;
    step(s, [hire(true)]);
    expect(s.events.some((e) => e.type === 'refused')).toBe(true);
    expect(s.stock.good.gold).toBe(SOLDIERS.wolfrider.cost.gold);
  });
  it('follow a change of lane while they wait, but only from that building and for that player', () => {
    const { s, camp } = start();
    camp.lane = 'top';
    step(s, [0, 1].map((player) => ({ player, type: 'hire' as const, building: camp.id, unit: 'mauler' as const })));
    ready(s, 0, 'top', 'footman');
    step(s, [{ player: 0, type: 'setLane', building: camp.id, lane: 'bottom' }]);
    expect(s.players[0].ready.map((r) => r.lane)).toEqual(['bottom', 'top']);
    expect(s.players[1].ready.map((r) => r.lane)).toEqual(['top']);
  });
  it('travel to friends, and only sound ones are let in', () => {
    const { s, camp } = start();
    ready(s, 0, 'top', 'footman');
    setOrder(addUnit(s, 'footman', 'good', 0, BASES.good), { kind: 'march', lane: 'top', next: 1, wave: true });
    s.events = [];
    const copy = () => JSON.parse(JSON.stringify(s));
    expect(isGameState(copy())).toBe(true);
    const bad = copy(); bad.players[0].ready[0].unit = 'dragon';
    expect(isGameState(bad)).toBe(false);
    const order = { player: 1, type: 'hire', building: camp.id, unit: 'mauler' };
    expect(cleanCommand({ ...order, now: true }, 1)).toEqual({ ...order, now: true });
    expect(cleanCommand({ ...order, now: 'yes' }, 1)).toEqual(order);
  });

  it('wait for as long as their player holds them back, and nobody else', () => {
    const { s } = start();
    ready(s, 0, 'top', 'footman');
    ready(s, 1, 'top', 'footman');
    step(s, [{ player: 0, type: 'hold', on: true }]);
    untilWave(s);
    expect([0, 1].map((p) => armyOf(s, p).length)).toEqual([0, 4]);
    ready(s, 0, 'bottom', 'archer');
    untilWave(s);
    expect([armyOf(s, 0).length, waitingOf(s, 0).length, armySize(s, 0)]).toEqual([0, 8, 8]);
    step(s, [{ player: 0, type: 'hold', on: false }]);
    expect(armyOf(s, 0)).toHaveLength(0); // still with the next wave, not at once
    untilWave(s);
    expect([armyOf(s, 0).length, waitingOf(s, 0).length]).toEqual([8, 0]);
    expect(cleanCommand({ type: 'hold', on: true }, 1)).toEqual({ player: 1, type: 'hold', on: true });
    expect(cleanCommand({ type: 'hold', on: 1 }, 1)).toBe(null);
  });
});

describe('growth', () => {
  it('lets a barracks be improved twice, for bigger squads and a bigger army', () => {
    const { s } = start();
    s.stock.good = { food: 5000, wood: 5000, gold: 5000 };
    const plot = PLOTS.filter((p) => dist(p, BASES.good) < 80)[0];
    step(s, [{ player: 0, type: 'build', kind: 'barracks', ...plot, lane: 'top' }]);
    const b = s.buildings.find((o) => o.kind === 'barracks')!;
    const improve: Command = { player: 0, type: 'improve', building: b.id };
    step(s, [improve]);
    expect(b.level).toBe(0); // not while it is being built
    b.built = 1;
    const { wood, gold } = s.stock.good;
    step(s, [{ ...improve, player: 1 }, { ...improve, player: 2 }]);
    expect(b.level).toBe(0);
    step(s, [improve, improve, improve]);
    expect(b.level).toBe(2);
    expect([wood - s.stock.good.wood, gold - s.stock.good.gold]).toEqual([400, 300]);
    expect(armyMax(s, 0)).toBe(ARMY_MAX + 2 * LEVELS.room);
    expect(armyMax(s, 1)).toBe(ARMY_MAX);
    step(s, [{ player: 0, type: 'train', building: b.id, unit: 'footman' }]);
    const squad = SOLDIERS.footman.squad + 2 * LEVELS.squad;
    expect(armySize(s, 0)).toBe(squad);
    for (let i = 0; i < (SOLDIERS.footman.trainSeconds + 1) * TICK_RATE; i++) step(s);
    expect(armySize(s, 0)).toBe(squad);
    // However many barracks there are, an army has its limit.
    for (let i = 0; i < 6; i++) s.buildings.push({ ...b, id: s.nextId++ });
    expect(armyMax(s, 0)).toBe(LEVELS.most);
    s.events = [];
    expect(isGameState(JSON.parse(JSON.stringify(s)))).toBe(true);
    b.level = 3;
    expect(isGameState(JSON.parse(JSON.stringify(s)))).toBe(false);
    step(s, [{ player: 0, type: 'improve', building: keepOf(s, 'good')!.id }]);
    expect(keepOf(s, 'good')!.level).toBe(0);
  });
  it('makes what is brought home worth more with time', () => {
    const { s } = start();
    expect(incomeOf(s)).toBe(1);
    s.tick = 5 * 60 * TICK_RATE;
    expect(incomeOf(s)).toBeCloseTo(1 + 5 * INCOME.perMinute, 5);
    s.tick = 60 * 60 * TICK_RATE;
    expect(incomeOf(s)).toBe(INCOME.most);
  });
});

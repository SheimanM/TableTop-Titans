import { canSee } from '../src/sim/sight';
import { describe, expect, it } from 'vitest';
import { ARMY_MAX, BASE_RADIUS, CAMP_RESPAWN, GOBLIN, HERO, CLAIM, METEOR, RECALL_SECONDS, SOLDIERS, START_STOCK, TICK_RATE, WAVE, WORKER, type SoldierKind } from '../src/sim/balance';
import {
  armyOf, armySize, createGame, incomeOf, waitingOf, damageOf, heroOf, isGuarded, keepOf, placementProblem, spend, step, unitById, workersOf, type Command, type GameState, type Unit,
} from '../src/sim/game';
import { botCommands } from '../src/sim/bot';
import { BASES, CAMPS, FOUNTAINS, GATE_SITES, HALFWAY_SITES, LANES, NODES, PLOTS, TOWER_SITES, dist, openness, type NodeSpot } from '../src/sim/map';
import { ULTIMATE_LEVELS, WARDENS } from '../src/sim/wardens';
import { findPath, isBlocked, nearestFree } from '../src/sim/nav';

const run = (s: GameState, seconds: number, first: Command[] = []) => {
  step(s, first);
  for (let i = 1; i < seconds * TICK_RATE; i++) step(s);
};
const runUntil = (s: GameState, done: () => boolean, limit = 120) => {
  for (let i = 0; i < limit * TICK_RATE; i++) {
    if (done()) return true;
    step(s);
  }
  return done();
};
const homeGold = NODES.findIndex((n) => n.res === 'gold' && dist(n, BASES.good) < 180);

describe('map', () => {
  it('is the same for both teams', () => {
    for (const list of [NODES, CAMPS, TOWER_SITES, Object.values(FOUNTAINS), LANES.top.concat(LANES.bottom)]) {
      for (const a of list) {
        expect(list.some((b) => dist(b, { x: -a.x, z: -a.z }) < 1e-6)).toBe(true);
      }
    }
  });
  it('lets a unit walk from each base to every node, camp and the other base', () => {
    for (const goal of [...NODES, ...CAMPS, BASES.evil]) {
      const path = findPath({ x: -156, z: 156 }, goal, goal === BASES.evil ? BASE_RADIUS + 2.4 : NODES.includes(goal as NodeSpot) ? (goal as NodeSpot).radius + 2.7 : 1);
      expect(dist(path[path.length - 1], goal)).toBeLessThanOrEqual(BASE_RADIUS + 2.5);
    }
  });
  it('keeps resources on open ground and camps clear', () => {
    for (const n of NODES) expect(openness(n)).toBeGreaterThan(0.4);
    for (const a of NODES) for (const b of NODES) if (a !== b) expect(dist(a, b)).toBeGreaterThan(a.radius + b.radius);
    for (const c of CAMPS) if (c.outpost !== 'guardhouse') expect(isBlocked(c)).toBe(false);
    for (const lane of Object.values(LANES)) for (const p of lane.slice(1, -1)) expect(openness(p)).toBeGreaterThan(4);
  });
});

describe('hero', () => {
  it('walks to where it is sent', () => {
    const s = createGame(['good']);
    step(s, [{ player: 0, type: 'move', x: -20, z: 0 }]);
    expect(runUntil(s, () => dist(heroOf(s, 0), { x: -20, z: 0 }) < 0.5, 40)).toBe(true);
  });
  it('never cuts through high ground or resources on a long walk', () => {
    const s = createGame(['good']);
    step(s, [{ player: 0, type: 'move', x: -60, z: 20 }]);
    for (let i = 0; i < 900; i++) {
      step(s);
      const h = heroOf(s, 0);
      expect(openness(h)).toBeGreaterThan(0.9);
      for (const n of NODES) expect(dist(h, n)).toBeGreaterThan(n.radius + 0.9);
    }
  });
  it('gathers and delivers to the team stockpile', () => {
    const s = createGame(['good']);
    s.units = s.units.filter((u) => u.kind === 'hero');
    s.stock.good.gold = 0;
    step(s, [{ player: 0, type: 'gather', node: homeGold }]);
    expect(runUntil(s, () => s.stock.good.gold > 0, 60)).toBe(true);
    expect(s.stock.good.gold).toBe(Math.round(HERO.carry * incomeOf(s)));
  });
  it('clears a camp, earns bounty, and the camp comes back', () => {
    const s = createGame(['good']);
    s.units = s.units.filter((u) => u.kind !== 'worker');
    s.stock.good.gold = 0;
    const camp = CAMPS.findIndex((c) => c.size === 3 && !c.outpost);
    const alive = () => s.units.filter((u) => u.camp === camp).length;
    // Walk up to it first, because nobody can attack what they can't see.
    step(s, [{ player: 0, type: 'move', x: CAMPS[camp].x, z: CAMPS[camp].z }]);
    expect(runUntil(s, () => canSee(s, 'good', s.units.find((u) => u.camp === camp)!), 60)).toBe(true);
    step(s, [{ player: 0, type: 'attack', target: s.units.find((u) => u.camp === camp)!.id }]);
    expect(runUntil(s, () => alive() === 0, 60)).toBe(true);
    expect(heroOf(s, 0).hp).toBeGreaterThan(0);
    expect(s.stock.good.gold).toBe(CAMPS[camp].size * GOBLIN.bounty);
    run(s, CAMP_RESPAWN + 1);
    expect(alive()).toBe(CAMPS[camp].size);
  });
  it('falls and returns at the corner fountain', () => {
    const s = createGame(['good']);
    const h = heroOf(s, 0);
    const g = s.units.find((u) => u.kind === 'goblin')!;
    h.x = g.x + 1; h.z = g.z; h.hp = 1;
    expect(runUntil(s, () => h.hp <= 0, 10)).toBe(true);
    run(s, HERO.respawn + 0.5);
    expect(h.hp).toBe(WARDENS.brannoc.hp);
    expect(dist(h, FOUNTAINS.good)).toBeLessThan(6);
  });
});

describe('workers', () => {
  it('bring in all three resources unattended', () => {
    const s = createGame(['good']);
    run(s, 60);
    for (const r of ['food', 'wood', 'gold'] as const) expect(s.stock.good[r]).toBeGreaterThan(START_STOCK[r]);
  });
  it('switch jobs and still deliver what they carry', () => {
    const s = createGame(['good']);
    expect(runUntil(s, () => workersOf(s, 0).every((w) => w.carry))).toBe(true);
    const carried = workersOf(s, 0).filter((w) => w.job !== 'wood');
    step(s, [{ player: 0, type: 'assignWorker', job: 'wood' }, { player: 0, type: 'assignWorker', job: 'wood' }]);
    expect(workersOf(s, 0).every((w) => w.job === 'wood')).toBe(true);
    runUntil(s, () => carried.every((w) => !w.carry), 30);
    expect(s.stock.good.food).toBeGreaterThan(START_STOCK.food);
    expect(s.stock.good.gold).toBeGreaterThan(START_STOCK.gold);
  });
  it('avoid resources guarded by goblins until the camp is cleared', () => {
    const s = createGame(['good']);
    const near = NODES.findIndex((n) => CAMPS.some((c) => c.kind === 'goblin' && dist(c, n) < 14));
    expect(isGuarded(s, near)).toBe(true);
    s.units = s.units.filter((u) => u.kind !== 'goblin');
    expect(isGuarded(s, near)).toBe(false);
  });
  it('empty small nodes for good, and large ones never, at half the speed', () => {
    const s = createGame(['good']);
    const h = heroOf(s, 0);
    const time = (node: NodeSpot) => {
      s.units = s.units.filter((u) => u === h);
      Object.assign(h, { ...nearestFree({ x: node.x + node.radius + 3, z: node.z }), carry: null });
      step(s, [{ player: 0, type: 'gather', node: node.id }]);
      expect(runUntil(s, () => h.working, 5)).toBe(true);
      const from = s.tick;
      expect(runUntil(s, () => h.carry?.amount === HERO.carry, 60)).toBe(true);
      return s.tick - from;
    };
    // The map has no large gold.
    for (const res of ['food', 'wood'] as const) {
      const [small, large] = [false, true].map((endless) => NODES.find((n) => n.res === res && n.endless === endless)!);
      expect(time(large) / time(small)).toBeCloseTo(2, 1);
      expect(s.nodes[large.id].amount).toBe(large.amount);
      expect(s.nodes[small.id].amount).toBeCloseTo(small.amount - HERO.carry);
      s.nodes[small.id].amount = 0;
    }
    s.units = [h];
    h.order = { kind: 'idle' };
    run(s, 125);
    expect(s.nodes.filter((n) => n.amount === 0)).toHaveLength(2);
  });
  it('go over to a large node when the small ones are gone', () => {
    const s = createGame(['good']);
    s.units = s.units.filter((u) => u.team !== 'neutral');
    s.nodes.forEach((n, i) => { if (!NODES[i].endless) n.amount = 0; });
    for (const w of workersOf(s, 0)) if (w.job === 'gold') w.job = 'food'; // the map has no large gold
    run(s, 200);
    expect(workersOf(s, 0).every((w) => w.carry || w.order.kind === 'gather' && NODES[w.order.node].endless)).toBe(true);
    for (const r of ['food', 'wood'] as const) expect(s.stock.good[r]).toBeGreaterThan(START_STOCK[r]);
  });
  /** The nearest nodes of a kind by foot are among these. */
  const far = { x: BASES.good.x * 0.3, z: BASES.good.z * 0.3 };
  const nodeOf = (w: Unit) => (w.order.kind === 'gather' ? NODES[w.order.node] : null);
  it('sent to bare ground, walk there and go on with their last job at the nearest node', () => {
    const s = createGame(['good']);
    const w = workersOf(s, 0).find((u) => u.job === 'wood')!;
    const others = workersOf(s, 0).filter((u) => u !== w);
    step(s, [{ player: 0, type: 'sendWorkers', workers: [w.id], ...far }]);
    expect(w.order.kind).toBe('move');
    expect(others.every((u) => u.order.kind === 'gather')).toBe(true);
    expect(runUntil(s, () => w.order.kind !== 'move', 60)).toBe(true);
    expect(dist(w, far)).toBeLessThan(4);
    step(s);
    const node = nodeOf(w)!;
    expect(node.res).toBe('wood');
    const walkTo = (n: NodeSpot) => [...findPath(far, n, n.radius + 2.8), n].reduce(([len, at], p) => [len + dist(at, p), p] as [number, typeof p], [0, far] as [number, { x: number; z: number }])[0];
    for (const n of NODES) if (n.res === 'wood' && !isGuarded(s, n.id)) expect(walkTo(n)).toBeGreaterThan(walkTo(node) - 6);
    // They keep coming back to that place, and don't drift home after the first load.
    const before = s.players[0].gathered.wood;
    expect(runUntil(s, () => s.players[0].gathered.wood > before && !!nodeOf(w) && !w.returning, 120)).toBe(true);
    expect(dist(nodeOf(w)!, far)).toBeLessThan(dist(node, far) + 25);
  });
  it('with nothing to do, take the nearest resource of any kind where they are sent', () => {
    const s = createGame(['good']);
    const w = workersOf(s, 0).find((u) => u.job === 'wood')!;
    const busy = workersOf(s, 0).find((u) => u.job === 'gold')!;
    s.nodes.forEach((n, i) => { if (NODES[i].res === 'wood') n.amount = 0; });
    run(s, 1);
    expect([w.working, w.path.length, w.carry]).toEqual([false, 0, null]);
    const bush = NODES.find((n) => n.res === 'food' && dist(n, BASES.good) < 150 && !isGuarded(s, n.id))!;
    step(s, [{ player: 0, type: 'sendWorkers', workers: [w.id, busy.id], x: bush.x + 3, z: bush.z + 3 }]);
    expect(runUntil(s, () => w.order.kind === 'gather' && busy.order.kind === 'gather', 60)).toBe(true);
    expect([w.job, nodeOf(w)]).toEqual(['food', bush]);
    expect(busy.job).toBe('gold');
  });
  it('told to gather, change jobs, stay at that node, and first deliver what they hold', () => {
    const s = createGame(['good']);
    expect(runUntil(s, () => workersOf(s, 0).every((w) => w.carry))).toBe(true);
    const crew = workersOf(s, 0);
    const tree = NODES.filter((n) => n.res === 'wood' && !isGuarded(s, n.id)).sort((a, b) => dist(b, BASES.good) - dist(a, BASES.good)).find((n) => dist(n, BASES.good) < 150)!;
    const gold = s.stock.good.gold;
    step(s, [{ player: 0, type: 'workersGather', workers: crew.map((w) => w.id), node: tree.id }]);
    expect(crew.every((w) => w.job === 'wood')).toBe(true);
    expect(runUntil(s, () => s.stock.good.gold > gold, 60)).toBe(true);
    const there = new Set<number>();
    expect(runUntil(s, () => {
      for (const w of crew) if (nodeOf(w) === tree && w.working) there.add(w.id);
      return there.size === crew.length;
    }, 90)).toBe(true);
  });
  it('take orders only from their own player, and not to guarded nodes', () => {
    const s = createGame(['good', 'good', 'evil']);
    step(s);
    const w = workersOf(s, 0)[0];
    const was = JSON.stringify(w.order);
    for (const player of [1, 2]) {
      step(s, [{ player, type: 'sendWorkers', workers: [w.id, heroOf(s, 0).id, 99999], ...far }, { player, type: 'workersGather', workers: [w.id], node: 0 }]);
    }
    expect(JSON.stringify(w.order)).toBe(was);
    expect(heroOf(s, 0).order.kind).toBe('idle');
    step(s, [{ player: 0, type: 'workersGather', workers: [w.id], node: NODES.findIndex((n) => isGuarded(s, n.id)) }]);
    expect(s.events.some((e) => e.type === 'refused')).toBe(true);
    expect(JSON.stringify(w.order)).toBe(was);
  });
  it('leave a building to someone else when sent away from it', () => {
    const s = createGame(['good']);
    const site = PLOTS.filter((p) => dist(p, BASES.good) < 80)[5];
    step(s, [{ player: 0, type: 'build', kind: 'storehouse', ...site }]);
    const builder = workersOf(s, 0).find((w) => w.order.kind === 'build')!;
    step(s, [{ player: 0, type: 'sendWorkers', workers: [builder.id], ...far }]);
    run(s, 1);
    expect(builder.order.kind).toBe('move');
    expect(workersOf(s, 0).filter((w) => w.order.kind === 'build')).toHaveLength(1);
    // With everyone sent away, the building waits until someone has arrived.
    step(s, [{ player: 0, type: 'sendWorkers', workers: workersOf(s, 0).map((w) => w.id), ...far }]);
    expect(workersOf(s, 0).every((w) => w.order.kind === 'move')).toBe(true);
    expect(runUntil(s, () => s.buildings.some((b) => b.kind === 'storehouse' && b.built >= 1), 120)).toBe(true);
    step(s);
    expect(unitById(s, builder.id)!.post).not.toBeNull();
  });
  it('can be trained up to the limit', () => {
    const s = createGame(['good']);
    s.stock.good.food = 10000;
    step(s, Array.from({ length: 10 }, () => ({ player: 0, type: 'trainWorker' as const })));
    expect(s.events.some((e) => e.type === 'refused')).toBe(true);
    run(s, WORKER.trainSeconds * WORKER.max);
    expect(workersOf(s, 0)).toHaveLength(WORKER.max);
  });
});

describe('team stockpile', () => {
  it('is shared by teammates, spent individually, and separate from the other team', () => {
    const s = createGame(['good', 'good', 'evil', 'evil']);
    s.stock.good.food = 100;
    expect(spend(s, 0, { food: 70, wood: 0, gold: 0 })).toBe(true);
    expect(spend(s, 1, { food: 70, wood: 0, gold: 0 })).toBe(false);
    expect(spend(s, 1, { food: 30, wood: 0, gold: 0 })).toBe(true);
    expect(s.stock.good.food).toBe(0);
    expect(s.stock.evil.food).toBe(START_STOCK.food);
    expect([s.players[0].spent.food, s.players[1].spent.food]).toEqual([70, 30]);
  });
});

describe('buildings and armies', () => {
  const site = PLOTS.filter((p) => dist(p, BASES.good) < 80)[5];
  const withBarracks = () => {
    const s = createGame(['good', 'evil']);
    s.stock.good = { food: 5000, wood: 5000, gold: 5000 };
    step(s, [{ player: 0, type: 'build', kind: 'barracks', ...site, lane: 'top' }]);
    const b = s.buildings.find((x) => x.kind === 'barracks')!;
    expect(runUntil(s, () => b.built >= 1, 90)).toBe(true);
    return { s, b };
  };
  it('are built by a worker, who then goes back to gathering', () => {
    const { s, b } = withBarracks();
    expect(b.hp).toBeCloseTo(1300, 0);
    run(s, 1);
    expect(workersOf(s, 0).every((w) => w.order.kind === 'gather')).toBe(true);
  });
  it('can only stand on small stone circles on your own half', () => {
    const s = createGame(['good', 'evil']);
    expect(placementProblem(s, 'good', 'barracks', site)).toBeNull();
    expect(placementProblem(s, 'evil', 'barracks', site)).toMatch(/half/);
    expect(placementProblem(s, 'good', 'barracks', { x: -140, z: 75 })).toMatch(/small/);
    expect(placementProblem(s, 'good', 'barracks', NODES[0])).not.toBeNull();
    const wood = s.stock.good.wood;
    step(s, [{ player: 0, type: 'build', kind: 'barracks', x: -240, z: 0 }]);
    expect(s.stock.good.wood).toBe(wood);
  });
  it('only allow towers in stone circles, one to a circle', () => {
    const s = createGame(['good', 'evil']);
    s.stock.good = { food: 5000, wood: 5000, gold: 5000 };
    expect(placementProblem(s, 'good', 'tower', { x: -140, z: 75 })).toMatch(/circle/);
    for (const p of TOWER_SITES) {
      const team = dist(p, BASES.good) < dist(p, BASES.evil) ? 'good' : 'evil';
      expect(placementProblem(s, team, 'tower', p)).toBeNull();
      expect(placementProblem(s, team, 'barracks', p)).toMatch(/small/);
    }
    const p = TOWER_SITES[2];
    step(s, [{ player: 0, type: 'build', kind: 'tower', x: p.x + 5, z: p.z - 4 }]);
    expect(s.buildings.some((b) => b.kind === 'tower' && dist(b, p) < 1e-9)).toBe(true);
    expect(placementProblem(s, 'good', 'tower', { x: p.x - 9, z: p.z })).toMatch(/taken/);
  });
  it('pay nothing when destroyed unfinished', () => {
    const s = createGame(['good', 'evil']);
    step(s, [{ player: 0, type: 'build', kind: 'tower', ...TOWER_SITES[2] }]);
    const t = s.buildings.find((b) => b.kind === 'tower')!;
    const h = heroOf(s, 1);
    h.x = t.x + 5; h.z = t.z;
    s.units = [heroOf(s, 0), h]; // always the older one first, as the game keeps them
    const gold = s.stock.evil.gold;
    step(s, [{ player: 1, type: 'attack', target: t.id }]);
    expect(runUntil(s, () => !s.buildings.includes(t), 30)).toBe(true);
    expect(s.stock.evil.gold).toBe(gold);
  });
  it('send trained units down the chosen lane until they reach the enemy base', () => {
    const { s, b } = withBarracks();
    step(s, [{ player: 0, type: 'setLane', building: b.id, lane: 'bottom' }, { player: 0, type: 'train', building: b.id, unit: 'footman' }]);
    expect(runUntil(s, () => armyOf(s, 0).length === SOLDIERS.footman.squad, 15 + WAVE.every)).toBe(true);
    const u = armyOf(s, 0)[0];
    expect(u.order).toMatchObject({ kind: 'march', lane: 'bottom' });
    u.hp = u.maxHp = 1e6;
    expect(runUntil(s, () => dist(u, BASES.evil) < 95, 120)).toBe(true);
  });
  it.each(['top', 'bottom'] as const)('send units out to the %s lane whatever small circle they train in', (lane) => {
    const s = createGame(['good', 'good', 'evil', 'evil']);
    const plots = PLOTS.filter((p) => dist(p, BASES.good) < 80);
    expect(plots.length).toBeGreaterThan(4);
    s.units = s.units.filter((u) => u.kind === 'hero');
    s.stock.good = { food: 5000, wood: 5000, gold: 5000 };
    for (const p of plots) step(s, [{ player: 0, type: 'build', kind: 'barracks', ...p, lane }]);
    const all = s.buildings.filter((b) => b.kind === 'barracks');
    for (const b of all) b.built = 1;
    step(s, all.map((b) => ({ player: 0, type: 'train', building: b.id, unit: 'footman' })));
    run(s, SOLDIERS.footman.trainSeconds + 1);
    expect(runUntil(s, () => armyOf(s, 0).length > 0, WAVE.every)).toBe(true);
    run(s, 10);
    const out = armyOf(s, 0);
    // Some orders are refused once the army is full.
    expect(out).toHaveLength(Math.min(plots.length, Math.floor(ARMY_MAX / SOLDIERS.footman.squad)) * SOLDIERS.footman.squad);
    for (const u of out) expect(dist(u, BASES.good)).toBeGreaterThan(40);
  });
  it('come in squads, and never past the army limit', () => {
    const { s, b } = withBarracks();
    s.stock.good = { food: 5000, wood: 5000, gold: 5000 };
    step(s, [{ player: 0, type: 'train', building: b.id, unit: 'cavalry' }]);
    expect(armySize(s, 0)).toBe(SOLDIERS.cavalry.squad);
    run(s, SOLDIERS.cavalry.trainSeconds + 0.2);
    // They count towards the limit while they wait, and come out with the wave.
    expect([armyOf(s, 0).length + waitingOf(s, 0).length, armySize(s, 0)]).toEqual([SOLDIERS.cavalry.squad, SOLDIERS.cavalry.squad]);
    runUntil(s, () => armyOf(s, 0).length > 0, WAVE.every);
    const squad = armyOf(s, 0);
    expect(squad).toHaveLength(SOLDIERS.cavalry.squad);
    expect(new Set(squad.map((u) => `${u.x},${u.z}`)).size).toBe(squad.length);
    // Five more squads would fill the queue and the army, so a sixth is refused.
    step(s, Array.from({ length: 6 }, () => ({ player: 0, type: 'train' as const, building: b.id, unit: 'footman' as const })));
    expect(armySize(s, 0)).toBe(ARMY_MAX);
  });
  it('ignore commands for buildings that belong to someone else', () => {
    const { s, b } = withBarracks();
    step(s, [{ player: 1, type: 'train', building: b.id, unit: 'footman' }]);
    expect(b.queue).toHaveLength(0);
  });
  it('beat what they are meant to counter, at equal cost', () => {
    // A place on the lane far from any building.
    const at = LANES.top[4];
    const fight = (a: SoldierKind, b: SoldierKind) => {
      const s = createGame(['good', 'evil']);
      const like = { ...workersOf(s, 0)[0], job: null };
      s.units = s.units.filter((u) => u.kind === 'hero');
      const price = (k: SoldierKind) => Object.values(SOLDIERS[k].cost).reduce((x, y) => x + y) / SOLDIERS[k].squad;
      const side = (kind: SoldierKind, team: 'good' | 'evil') => {
        for (let i = 0; i < Math.round(900 / price(kind)); i++) {
          const away = team === 'good' ? 12 : -12;
          s.units.push({
            ...like, id: s.nextId++, kind, team, owner: team === 'good' ? 0 : 1, hp: SOLDIERS[kind].hp, maxHp: SOLDIERS[kind].hp,
            x: at.x - away * 0.5 + (i % 5) * 1.6 - 3, z: at.z + away + Math.floor(i / 5) * 1.6, path: [], buffs: {},
            order: { kind: 'march', lane: 'top', next: team === 'good' ? 5 : 3, wave: false },
          } as Unit);
        }
      };
      side(a, 'good');
      side(b, 'evil');
      runUntil(s, () => !armyOf(s, 0).length || !armyOf(s, 1).length, 90);
      return armyOf(s, 0).length;
    };
    for (const [a, b] of [['footman', 'archer'], ['archer', 'spearman'], ['spearman', 'footman'],
      ['cavalry', 'footman'], ['cavalry', 'archer'], ['cavalry', 'spearman']] as const) {
      expect(fight(a, b), `${a} against ${b}`).toBeGreaterThan(0);
      expect(fight(b, a), `${b} against ${a}`).toBe(0);
    }
  });
  it('let wizard towers drop a meteor that can be dodged', () => {
    const s = createGame(['good', 'evil']);
    const h = heroOf(s, 1);
    const g = GATE_SITES[0];
    const grunt = { ...workersOf(s, 1)[0], id: 9999, job: null, x: g.x + 14, z: g.z - 14 };
    s.units = [heroOf(s, 0), h, grunt];
    h.x = g.x + 12; h.z = g.z - 14;
    run(s, METEOR.delay + 0.1);
    expect(h.hp / h.maxHp).toBeCloseTo(1 - METEOR.heroShare, 1);
    expect(s.units).not.toContain(grunt);
    expect(runUntil(s, () => s.meteors.length > 0, 10)).toBe(true);
    const hp = h.hp;
    step(s, [{ player: 1, type: 'move', x: h.x + 14, z: h.z - 14 }]);
    run(s, METEOR.delay);
    expect(h.hp).toBeGreaterThanOrEqual(hp);
  });
  it('let a team claim a halfway tower, use it, and lose it again', () => {
    const s = createGame(['good', 'evil']);
    expect(HALFWAY_SITES).toHaveLength(2);
    const [a, b] = [heroOf(s, 0), heroOf(s, 1)];
    s.units = [a, b];
    const tower = s.buildings.find((x) => x.claim !== null)!;
    expect(tower.team).toBe('neutral');
    Object.assign(a, { x: tower.x - 6, z: tower.z + 6 });
    Object.assign(b, { x: tower.x + 6, z: tower.z - 6, hp: 1e6, maxHp: 1e6 });
    a.hp = a.maxHp = 1e6;
    step(s, [{ player: 0, type: 'attack', target: tower.id }]);
    expect(a.order).not.toMatchObject({ target: tower.id });
    run(s, 3);
    expect(tower.claim).toBe(0); // both teams are there
    Object.assign(b, { x: FOUNTAINS.evil.x, z: FOUNTAINS.evil.z, order: { kind: 'idle' } });
    Object.assign(a, { x: tower.x - 6, z: tower.z + 6, order: { kind: 'idle' }, path: [] });
    expect(runUntil(s, () => tower.team === 'good', CLAIM.seconds + 0.2)).toBe(true);
    Object.assign(b, { x: tower.x + 8, z: tower.z - 8, order: { kind: 'idle' }, path: [] });
    Object.assign(a, { x: FOUNTAINS.good.x, z: FOUNTAINS.good.z, order: { kind: 'idle' }, path: [] });
    step(s);
    expect(s.meteors).toHaveLength(1);
    tower.hp = 1;
    step(s, [{ player: 1, type: 'attack', target: tower.id }]);
    expect(runUntil(s, () => tower.team === 'neutral', 5)).toBe(true);
    expect(s.buildings).toContain(tower);
    step(s);
    expect(s.meteors).toHaveLength(0);
    expect(runUntil(s, () => tower.team === 'evil', CLAIM.seconds + 2)).toBe(true);
  });
  it('let wizards protect their keep from a rush', () => {
    const s = createGame(['good', 'evil']);
    const h = heroOf(s, 0);
    s.units = [h, heroOf(s, 1)];
    Object.assign(h, { x: BASES.evil.x - 13, z: BASES.evil.z });
    step(s, [{ player: 0, type: 'attack', target: keepOf(s, 'evil')!.id }]);
    expect(s.meteors).toHaveLength(2);
  });
  it('let towers shoot, and losing the keep ends the match', () => {
    const s = createGame(['good', 'evil']);
    const h = heroOf(s, 1);
    s.stock.good = { food: 5000, wood: 5000, gold: 5000 };
    step(s, [{ player: 0, type: 'build', kind: 'tower', ...TOWER_SITES[2] }]);
    const tower = s.buildings.find((b) => b.kind === 'tower' && b.team === 'good')!;
    tower.built = 1;
    h.x = tower.x + 8; h.z = tower.z;
    run(s, 3);
    expect(h.hp).toBeLessThan(h.maxHp);
    keepOf(s, 'good')!.hp = 1;
    s.buildings = s.buildings.filter((b) => b.kind !== 'wizard');
    h.hp = h.maxHp = 1e6;
    step(s, [{ player: 1, type: 'attack', target: keepOf(s, 'good')!.id }]);
    expect(runUntil(s, () => s.winner !== null, 40)).toBe(true);
    expect(s.winner).toBe('evil');
  });
  it('land blows from both sides at the same moment', () => {
    const s = createGame(['good', 'evil']);
    const [a, b] = [heroOf(s, 0), heroOf(s, 1)];
    b.x = a.x + 4; b.z = a.z;
    s.buildings = [];
    a.hp = b.hp = 1;
    run(s, 1);
    expect([s.players[0].deaths, s.players[1].deaths]).toEqual([1, 1]);
  });
});

describe('hero strength', () => {
  it('grows with items from the shop, which cost gold', () => {
    const s = createGame(['good']);
    s.stock.good = { food: 1000, wood: 1000, gold: 1000 };
    const before = damageOf(s, heroOf(s, 0));
    step(s, [{ player: 0, type: 'buy', item: 'Sword' }, { player: 0, type: 'buy', item: 'Helm' }]);
    expect(damageOf(s, heroOf(s, 0))).toBeCloseTo(before + 10);
    expect(heroOf(s, 0).maxHp).toBe(WARDENS.brannoc.hp + 150);
    expect(s.stock.good.gold).toBe(1000 - 80 - 50);
  });
  it('gets a buff for clearing a large camp, which wears off', () => {
    const s = createGame(['good']);
    const camp = CAMPS.findIndex((c) => c.buff === 'power');
    const h = heroOf(s, 0);
    h.x = CAMPS[camp].x + 3; h.z = CAMPS[camp].z;
    expect(runUntil(s, () => !!h.buffs.power, 60)).toBe(true);
    h.x = BASES.good.x + 14; h.z = BASES.good.z - 14;
    run(s, 95);
    expect(h.buffs.power).toBeUndefined();
  });
});

describe('levels and spells', () => {
  const SPELLS = WARDENS.brannoc.abilities;
  const duel = () => {
    const s = createGame(['good', 'evil']);
    s.units = s.units.filter((u) => u.kind === 'hero');
    const [a, b] = [heroOf(s, 0), heroOf(s, 1)];
    Object.assign(a, { x: -107, z: -30 });
    Object.assign(b, { x: -107, z: -36 });
    s.players[0].spells = { q: 1, w: 1, e: 1, r: 1 };
    return { s, a, b };
  };
  const cast = (spell: 'q' | 'w' | 'e' | 'r', x: number, z: number): Command => ({ player: 0, type: 'cast', spell, x, z });

  it('start with one point, and the ultimate waits for a higher level', () => {
    const s = createGame(['good']);
    step(s, [{ player: 0, type: 'learn', spell: 'r' }]);
    expect(s.players[0].spells.r).toBe(0);
    step(s, [{ player: 0, type: 'learn', spell: 'q' }, { player: 0, type: 'learn', spell: 'e' }]);
    expect(s.players[0].spells).toMatchObject({ q: 1, e: 0 });
    s.players[0].level = ULTIMATE_LEVELS[0];
    s.players[0].points = 1;
    step(s, [{ player: 0, type: 'learn', spell: 'r' }]);
    expect(s.players[0].spells.r).toBe(1);
  });
  it('give experience for kills', () => {
    const { s, a, b } = duel();
    b.hp = 1;
    step(s, [cast('q', b.x, b.z)]);
    runUntil(s, () => b.hp <= 0, 0.5);
    expect(b.hp).toBe(0);
    expect(s.players[0].level).toBeGreaterThan(1);
    expect(s.players[0].points).toBe(s.players[0].level);
    expect(a.hp).toBeGreaterThan(0);
  });
  it('cleave hits in front only, and costs mana and time', () => {
    const { s, b } = duel();
    step(s, [cast('q', -107, 0)]);
    expect(b.hp).toBe(b.maxHp);
    expect(s.players[0].mana).toBeCloseTo(HERO.mana - SPELLS.q.mana, 0);
    step(s, [cast('q', b.x, b.z)]);
    expect(b.hp).toBe(b.maxHp); // still recovering
    run(s, SPELLS.q.cooldown[0]);
    b.hp = b.maxHp; b.x = -107; b.z = s.units[0].z - 5;
    step(s, [cast('q', b.x, b.z)]);
    run(s, SPELLS.q.combo.at[0] + 0.1);
    expect(b.maxHp - b.hp).toBeGreaterThan(SPELLS.q.hit.damage[0] / 3 - 5);
  });
  it('thrust reaches further than cleave', () => {
    const { s, a, b } = duel();
    b.z = a.z - 14;
    step(s, [cast('q', b.x, b.z)]);
    expect(b.hp).toBe(b.maxHp);
    run(s, SPELLS.q.takes);
    b.z = a.z - 14;
    b.hp = b.maxHp;
    step(s, [cast('w', b.x, b.z)]);
    run(s, SPELLS.w.windup + 0.1);
    expect(b.hp).toBeLessThan(b.maxHp - 60);
  });
  it('dash moves quickly and stops at walls', () => {
    const { s, a } = duel();
    step(s, [cast('e', -90, -30)]);
    run(s, 0.3);
    expect(a.x + 107).toBeCloseTo(SPELLS.e.dash[0], 0);
    s.players[0].cooldowns.e = 0;
    const edge = { x: -230, z: 222 };
    Object.assign(a, edge);
    step(s, [cast('e', -400, 222)]);
    run(s, 0.4);
    expect(isBlocked(a)).toBe(false);
  });
  it('execute takes a fifth of full health, or everything below 35%', () => {
    const { s, b } = duel();
    step(s, [cast('r', b.x, b.z)]);
    run(s, SPELLS.r.bites[0] + 0.05);
    expect(b.hp / b.maxHp).toBeCloseTo(0.8, 1);
    s.players[0].cooldowns.r = 0;
    s.players[0].busy = null;
    s.players[0].mana = HERO.mana;
    b.hp = b.maxHp * 0.34;
    step(s, [cast('r', b.x, b.z)]);
    run(s, SPELLS.r.bites[0] + 0.05);
    expect(b.hp).toBe(0);
  });
});

describe('fountain and recall', () => {
  it('sends the hero home after standing still, and restores health and mana', () => {
    const s = createGame(['good']);
    const h = heroOf(s, 0);
    Object.assign(h, { x: -107, z: -30, hp: 100 });
    s.players[0].mana = 0;
    step(s, [{ player: 0, type: 'recall' }]);
    run(s, RECALL_SECONDS - 0.5);
    expect(dist(h, FOUNTAINS.good)).toBeGreaterThan(100);
    run(s, 1);
    expect(dist(h, FOUNTAINS.good)).toBeLessThan(6);
    run(s, 9);
    expect(h.hp).toBe(h.maxHp);
    expect(s.players[0].mana).toBe(HERO.mana);
  });
  it('is broken off by orders and by damage', () => {
    const s = createGame(['good', 'evil']);
    const [h, foe] = [heroOf(s, 0), heroOf(s, 1)];
    Object.assign(h, { x: -107, z: -30 });
    step(s, [{ player: 0, type: 'recall' }]);
    step(s, [{ player: 0, type: 'move', x: -105, z: -30 }]);
    expect(h.recall).toBe(0);
    step(s, [{ player: 0, type: 'recall' }]);
    Object.assign(foe, { x: h.x + 3, z: h.z });
    run(s, 2);
    expect(h.recall).toBe(0);
  });
});

describe('computer players', () => {
  it('build, train and fight by themselves', () => {
    const s = createGame(['good', 'evil']);
    let deaths = 0;
    for (let i = 0; i < 6 * 60 * TICK_RATE && !s.winner; i++) {
      step(s, s.players.flatMap((p) => botCommands(s, p.id)));
      deaths += s.events.filter((e) => e.type === 'death' && e.team !== 'neutral').length;
    }
    for (const team of ['good', 'evil']) expect(s.buildings.some((b) => b.team === team && b.kind === 'barracks')).toBe(true);
    expect(deaths).toBeGreaterThan(4);
  }, 20_000);
});

describe('ready for a server', () => {
  it('gives the same result from the same commands, even after saving and loading', () => {
    const script = (i: number): Command[] =>
      i === 5 ? [{ player: 0, type: 'move', x: -60, z: 20 }]
        : i === 300 ? [{ player: 2, type: 'gather', node: 3 }, { player: 1, type: 'trainWorker' }] : [];
    let a = createGame(['good', 'good', 'evil', 'evil']);
    const b = createGame(['good', 'good', 'evil', 'evil']);
    for (let i = 0; i < 1500; i++) {
      step(a, script(i));
      step(b, script(i));
      if (i === 700) a = JSON.parse(JSON.stringify(a));
    }
    expect(a).toEqual(b);
  });
  it('runs a four-player tick well inside its time budget', () => {
    const s = createGame(['good', 'good', 'evil', 'evil']);
    const t = performance.now();
    run(s, 60);
    expect((performance.now() - t) / (60 * TICK_RATE)).toBeLessThan(10);
  });
});

it('sends both teams the same way round, seen from their own base', () => {
  const turn = (p: { x: number; z: number }) => ({ x: -p.x, z: -p.z });
  for (const n of [...NODES, ...CAMPS, ...PLOTS]) {
    const mine = findPath(BASES.good, n, 3);
    expect(findPath(BASES.evil, turn(n), 3).map(turn)).toEqual(mine);
  }
});

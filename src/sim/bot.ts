// A simple computer player. It looks at the game and answers with the same commands a
// person can give, so it follows every rule that people do.

import {
  ARMY_MAX, BUILDINGS, FOUNTAIN, HERO, METEOR, RESOURCES, SOLDIERS, SPELLS, SPELL_KINDS, START_STOCK, TICK_RATE, UPGRADE_MAX, WORKER,
  counter, upgradeCost, type BuildingKind, type Resource, type SoldierKind, type SpellKind, type Stock, type UpgradeKind,
} from './balance';
import {
  armyOf, armySize, canAfford, enemyOf, executeTarget, heroOf, isAlive, isMonster, isSoldier, learnProblem, placementProblem,
  radiusOf, spellHits, workersOf, type Building, type Command, type GameState, type Lane, type Unit,
} from './game';
import { canSee, seesPoint } from './sight';
import { BASES, CAMPS, FOUNTAINS, LANES, NODES, TOWER_SITES, dist, type Point } from './map';

const THINK_EVERY = TICK_RATE / 2;

/** Easy bots build up slowly, keep a small army, cast less and walk through meteors. Normal bots play with no limits. */
export type Skill = 'easy' | 'normal';
const LIMITS = {
  easy: { workers: 5, army: 7, upgrades: 1 },
  normal: { workers: WORKER.max, army: ARMY_MAX, upgrades: UPGRADE_MAX },
};

/** What this player wants to do now. Call once per tick; it is idle on most of them. */
export function botCommands(s: GameState, player: number, skill: Skill = 'normal'): Command[] {
  if (s.winner || (s.tick + player * 3) % THINK_EVERY !== 0) return [];
  const learn = SPELL_KINDS.filter((k) => !learnProblem(s.players[player], k))
    .sort((a, b) => Number(b === 'execute') - Number(a === 'execute') || s.players[player].spells[a] - s.players[player].spells[b])[0];
  return [
    ...economy(s, player, skill),
    ...(learn ? [{ player, type: 'learn', spell: learn } as const] : []),
    ...leadHero(s, player, skill),
  ];
}

const seatOf = (s: GameState, player: number) => s.players.filter((p) => p.team === s.players[player].team && p.id < player).length;
const laneOf = (s: GameState, player: number): Lane => (seatOf(s, player) === 0 ? 'top' : 'bottom');

/** A bot only spends what it brought in itself, so it never empties a teammate's savings. */
function budget(s: GameState, player: number): Stock {
  const p = s.players[player];
  const mates = s.players.filter((q) => q.team === p.team).length;
  const share = (r: Resource) => Math.min(s.stock[p.team][r], START_STOCK[r] / mates + p.gathered[r] - p.spent[r]);
  return { food: share('food'), wood: share('wood'), gold: share('gold') };
}

/** The nearest allowed spot to a point, or null if there is none close by. */
function findSpot(s: GameState, player: number, kind: BuildingKind, near: Point, within = 40): Point | null {
  const team = s.players[player].team;
  const inward = Math.atan2(-near.z, -near.x);
  for (let r = 0; r <= within; r += 3) {
    const n = r ? Math.ceil(r * 1.6) : 1;
    for (let i = 0; i < n; i++) {
      const a = inward + (i / n) * Math.PI * 2;
      const at = { x: near.x + Math.cos(a) * r, z: near.z + Math.sin(a) * r };
      if (!placementProblem(s, team, kind, at)) return at;
    }
  }
  return null;
}

/** The next building this player is missing, in order. */
function nextBuilding(s: GameState, player: number, mine: Building[]): { kind: BuildingKind; near: Point } | null {
  const team = s.players[player].team;
  const lane = laneOf(s, player);
  const base = BASES[team];
  const side = (p: Point) => (lane === 'top' ? p.x + p.z < 0 : p.x + p.z > 0);
  const count = (k: BuildingKind) => mine.filter((b) => b.kind === k).length;
  const points = LANES[lane];
  const gate = team === 'good' ? points[1] : points[points.length - 2];
  const byGate = { x: gate.x * 0.8 + base.x * 0.2, z: gate.z * 0.8 + base.z * 0.2 };
  const minutes = s.tick / TICK_RATE / 60;
  const sites = TOWER_SITES
    .filter((p) => side(p) && dist(p, BASES[team]) < dist(p, BASES[enemyOf(team)]))
    .sort((a, b) => dist(a, base) - dist(b, base))
    .filter((p) => !placementProblem(s, team, 'tower', p))
    // Building under attack only wastes the wood.
    .filter((p) => !s.units.some((u) => u.team === enemyOf(team) && isAlive(u) && u.kind !== 'worker' && dist(u, p) < 45 && canSee(s, team, u)));

  if (!count('barracks')) return { kind: 'barracks', near: byGate };
  if (!count('storehouse')) {
    const near = NODES.filter((n) => side(n) && n.res !== 'gold' && dist(n, base) > 70)
      .sort((a, b) => dist(a, base) - dist(b, base))[0];
    return near ? { kind: 'storehouse', near } : null;
  }
  if (minutes > 2 && sites.length) return { kind: 'tower', near: sites[0] };
  if (minutes > 4 && !count('workshop')) return { kind: 'workshop', near: byGate };
  if (minutes > 6 && count('barracks') < 2) return { kind: 'barracks', near: byGate };
  return null;
}

/** Soldiers in order of how well they do against what the enemy has now. Easy bots just take turns. */
function bestAnswers(s: GameState, player: number, trains: SoldierKind[], army: Unit[], skill: Skill): SoldierKind[] {
  const mine = (k: SoldierKind) => army.filter((u) => u.kind === k).length;
  const foes = s.units.filter((u) => u.team !== s.players[player].team && isSoldier(u) && u.kind !== 'ram' && canSee(s, s.players[player].team, u));
  const score = (k: SoldierKind) => {
    // Too many of one kind are easy to answer.
    const crowd = mine(k) / (army.length + 1);
    if (skill === 'easy' || !foes.length) return -crowd;
    return foes.reduce((n, f) => n + counter(k, f.kind) - counter(f.kind, k), 0) / foes.length - crowd;
  };
  return [...trains].sort((a, b) => score(b) - score(a));
}

function economy(s: GameState, player: number, skill: Skill): Command[] {
  const out: Command[] = [];
  const limit = LIMITS[skill];
  const p = s.players[player];
  const crew = workersOf(s, player);
  const mine = s.buildings.filter((b) => b.owner === player);
  const money = budget(s, player);
  const take = (price: Stock) => {
    if (!canAfford(money, price)) return false;
    for (const r of RESOURCES) money[r] -= price[r];
    return true;
  };

  const minutes = s.tick / TICK_RATE / 60;
  const wanted = Math.min(limit.workers, 4 + Math.floor(minutes));
  if (crew.length + p.training.length < wanted && !p.training.length && take(WORKER.cost)) out.push({ player, type: 'trainWorker' });

  // Fewer hands on gold, because fights and camps bring in plenty.
  const share: Stock = { food: 0.42, wood: 0.36, gold: 0.22 };
  // Move people off whatever is piling up.
  for (const r of RESOURCES) if (s.stock[p.team][r] > 500) share[r] *= 0.3;
  const sum = share.food + share.wood + share.gold;
  for (const r of RESOURCES) share[r] /= sum;
  const missing = (r: Resource) => share[r] * crew.length - crew.filter((w) => w.job === r).length;
  const job = RESOURCES.reduce((a, b) => (missing(b) > missing(a) ? b : a));
  if (missing(job) >= 1) out.push({ player, type: 'assignWorker', job });

  const plan = nextBuilding(s, player, mine);
  let saving = false;
  if (plan && !mine.some((b) => b.built < 1)) {
    if (canAfford(money, BUILDINGS[plan.kind].cost)) {
      const at = findSpot(s, player, plan.kind, plan.near);
      if (at && take(BUILDINGS[plan.kind].cost)) out.push({ player, type: 'build', kind: plan.kind, ...at, lane: laneOf(s, player) });
    } else {
      // Hold back wood for it, but keep training with whatever else there is.
      money.wood -= BUILDINGS[plan.kind].cost.wood;
      saving = true;
    }
  }

  const army = armyOf(s, player);
  let size = armySize(s, player);
  for (const b of mine) {
    if (b.built < 1 || b.queue.length || size >= limit.army) continue;
    const trains = BUILDINGS[b.kind].trains as SoldierKind[];
    if (!trains.length) continue;
    const picks: SoldierKind[] = trains.includes('ram') ? ['ram'] : bestAnswers(s, player, trains, army, skill);
    // Rams need soldiers around them, or they only feed the enemy.
    const rams = army.filter((u) => u.kind === 'ram').length;
    if (picks[0] === 'ram' && (rams >= 3 || army.length - rams < 5 * (rams + 1))) continue;
    const pick = picks.find((k) => take(SOLDIERS[k].cost));
    if (!pick) continue;
    out.push({ player, type: 'train', building: b.id, unit: pick });
    size++;
  }

  if (!saving && army.length >= 3) {
    const order: UpgradeKind[] = ['weapon', 'vigor', 'armor', 'boots'];
    const next = order.reduce((a, b) => (p.upgrades[b] < p.upgrades[a] ? b : a));
    if (p.upgrades[next] < limit.upgrades && take(upgradeCost(next, p.upgrades[next]))) out.push({ player, type: 'upgrade', kind: next });
  }
  return out;
}

/** The spell worth casting right now, if any. */
function pickSpell(s: GameState, player: number, retreat: Point | null): Command | null {
  const p = s.players[player];
  const h = heroOf(s, player);
  const ready = (k: SpellKind) => p.spells[k] > 0 && p.cooldowns[k] <= 0 && p.mana >= SPELLS[k].mana;
  const at = (spell: SpellKind, aim: Point): Command => ({ player, type: 'cast', spell, x: aim.x, z: aim.z });
  if (retreat) return ready('dash') && dist(h, retreat) > 20 && h.path.length ? at('dash', h.path[0]) : null;

  const foes = s.units.filter((u) => u.team !== h.team && isAlive(u) && dist(u, h) < 20 && (u.team !== 'neutral' || h.order.kind === 'attack') && canSee(s, h.team, u))
    .sort((a, b) => dist(a, h) - dist(b, h));
  if (ready('execute')) {
    const prize = foes.find((u) => (u.kind === 'hero' || u.kind === 'ogre') && u.hp < u.maxHp * SPELLS.execute.below && executeTarget(s, h, u) === u);
    if (prize) return at('execute', prize);
  }
  // Worth it for a hero, the ogre, or two others at once.
  const worth = (list: Unit[]) => list.length >= 2 || list.some((u) => u.kind === 'hero' || u.kind === 'ogre' || u.kind === 'cavalry');
  for (const spell of ['cleave', 'thrust'] as const) {
    if (!ready(spell)) continue;
    const aim = foes.slice(0, 5).find((u) => worth(spellHits(s, h, spell, u)));
    if (aim) return at(spell, aim);
  }
  const weak = foes.find((u) => u.kind === 'hero' && u.hp < u.maxHp * 0.4 && dist(u, h) > 7);
  return weak && ready('dash') && h.hp > h.maxHp * 0.5 ? at('dash', weak) : null;
}

function leadHero(s: GameState, player: number, skill: Skill): Command[] {
  const h = heroOf(s, player);
  if (!isAlive(h)) return [];
  const quick = skill === 'normal' || s.tick % (THINK_EVERY * 5) < THINK_EVERY;
  const team = s.players[player].team;
  const foe = enemyOf(team);
  const base = BASES[team];
  const health = h.hp / h.maxHp;
  const o = h.order;

  const move = (at: Point, slack = 6): Command[] => {
    if (o.kind === 'move' && dist({ x: o.x, z: o.z }, at) < slack) return [];
    if (o.kind !== 'move' && dist(h, at) < slack) return [];
    return [{ player, type: 'move', x: at.x, z: at.z }];
  };
  const attack = (t: Unit | Building): Command[] =>
    (o.kind === 'attack' && o.target === t.id ? [] : [{ player, type: 'attack', target: t.id }]);

  // Step out of a meteor's way.
  const meteor = skill === 'normal' ? s.meteors.find((m) => m.team === foe && dist(m, h) < METEOR.radius + HERO.radius) : undefined;
  if (meteor) {
    const d = Math.max(0.1, dist(meteor, h));
    const out = METEOR.radius + 6;
    return [{ player, type: 'move', x: meteor.x + ((h.x - meteor.x) / d) * out, z: meteor.z + ((h.z - meteor.z) / d) * out }];
  }

  // Go home when hurt, and stay until mostly healed.
  const fountain = FOUNTAINS[team];
  const resting = dist(h, fountain) < FOUNTAIN.range && health < 0.9;
  if (health < 0.35 || resting) {
    if (resting) return move(fountain);
    const chased = s.units.some((u) => u.team !== team && isAlive(u) && u.kind !== 'worker' && dist(u, h) < 24 && canSee(s, team, u))
      || s.buildings.some((b) => b.team === foe && b.built >= 1 && BUILDINGS[b.kind].range > 0 && dist(b, h) < BUILDINGS[b.kind].range + 4);
    if (!chased && dist(h, fountain) > 90) return h.recall > 0 ? [] : [{ player, type: 'recall' }];
    const flee = quick && chased ? pickSpell(s, player, fountain) : null;
    return flee ? [flee] : move(fountain);
  }
  if (h.recall > 0) return [];
  const spell = quick ? pickSpell(s, player, null) : null;
  if (spell) return [spell];

  const foes = s.units.filter((u) => u.team === foe && isAlive(u) && canSee(s, team, u));
  const friends = s.units.filter((u) => u.team === team && isSoldier(u));
  const near = <T extends Point>(list: T[], at: Point, range: number) =>
    list.filter((t) => dist(t, at) < range).sort((a, b) => dist(a, at) - dist(b, at));
  /** True where enemy towers would shoot this hero without enough friends to share the arrows. */
  const deadly = (at: Point) => s.buildings.some((b) => b.team === foe && b.built >= 1 && BUILDINGS[b.kind].range > 0
    && dist(b, at) < BUILDINGS[b.kind].range + 3 && near(friends, b, 26).length < 3);

  // Defend buildings that are under attack.
  const mine = s.buildings.filter((b) => b.team === team);
  const raiders = foes.filter((u) => u.kind !== 'worker' && mine.some((b) => dist(b, u) < 28) && dist(u, h) < 170);
  if (raiders.length) {
    const t = near(raiders, h, Infinity)[0];
    return dist(t, h) < 25 ? attack(t) : move(t, 12);
  }

  // Fight what is close, but never chase under a tower alone.
  const close = near(foes, h, 20).filter((t) => !deadly(t));
  const outnumbered = near(foes.filter((u) => u.kind !== 'worker'), h, 22).length > near(friends, h, 22).length + 3;
  if (close.length && !outnumbered) return attack(close.find((t) => t.kind === 'hero' && t.hp < 250) ?? close[0]);
  if (outnumbered) return move(base);

  const wall = near(s.buildings.filter((b) => b.team === foe), h, 30)[0];
  if (wall && !deadly(wall) && dist(wall, h) < 30 + radiusOf(wall) && near(friends, wall, 30).length) return attack(wall);

  // Walk with the front of the army once there is one.
  const lane = laneOf(s, player);
  const army = friends.filter((u) => u.order.kind === 'march' && u.order.lane === lane);
  if (army.length >= 4) {
    const front = army.sort((a, b) => dist(a, BASES[foe]) - dist(b, BASES[foe]))[Math.min(2, army.length - 1)];
    return move(front, 9);
  }

  // Otherwise clear camps for gold and buffs.
  if (o.kind === 'attack') {
    const t = s.units.find((u) => u.id === o.target);
    if (t && isMonster(t)) return [];
  }
  if (health > 0.65) {
    const camps = CAMPS.filter((c) => c.kind === 'goblin' && c.size < 4 && dist(c, base) < dist(c, BASES[foe])
      && (lane === 'top' ? c.x + c.z < 10 : c.x + c.z > -10)).sort((a, b) => dist(a, h) - dist(b, h));
    for (const c of camps) {
      const m = s.units.find((u) => u.camp === c.id && isAlive(u));
      if (!m) continue;
      // Walk over first when nobody on the team can see the camp.
      return canSee(s, team, m) ? attack(m) : move(c, seesPoint(s, team, c) ? 2 : 6);
    }
  }
  if (o.kind === 'gather') return [];
  const node = NODES.filter((n) => dist(n, base) < 140 && s.nodes[n.id].amount > HERO.carry).sort((a, b) => dist(a, h) - dist(b, h))[0];
  return node ? [{ player, type: 'gather', node: node.id }] : move(base, 20);
}


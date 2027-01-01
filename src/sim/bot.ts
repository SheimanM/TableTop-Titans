// A simple computer player. It looks at the game and answers with the same commands a
// person can give, so it follows every rule that people do.

import {
  BUILDINGS, CAPTURE, CLAIM, HERO, KNACKS, METEOR, RESOURCES, SOLDIERS, TICK_RATE, POTIONS, WORKER,
  counter, isBoss, rushCost, type BuildingKind, type Resource, type SoldierKind, type Stock,
} from './balance';
import {
  armyMax, armyOf, atShop, armySize, canAfford, levelCost, squadOf, waitingOf, canRaid, enemyOf, heroOf, inFountain, isAlive, isFlying, isMonster, isSoldier, isUnclaimed, learnProblem, maxMana, nextWave, placementProblem, reaches,
  startStock, radiusOf, speedOf, statsOf, workersOf, type Building, type Command, type GameState, type Lane, type Unit,
} from './game';
import { canSee, seesPoint } from './sight';
import { abilityOf, canPay, has, reachOf, shapeHits } from './spells';
import { SLOTS, type Ability, type Slot, wardenOf } from './wardens';
import { GEAR, TIERS, nextFor, type GearKind } from './gear';
import { BASES, CAMPS, FOUNTAINS, LANES, NODES, PLOTS, TOWER_SITES, dist, type Point } from './map';

const THINK_EVERY = TICK_RATE / 2;

/** Easy bots build up slowly, keep a small army, cast less and walk through meteors. Normal bots play with no limits. */
export type Skill = 'easy' | 'normal';
const LIMITS = {
  easy: { workers: 5, army: 12, upgrades: 1 },
  normal: { workers: WORKER.max, army: Infinity, upgrades: TIERS },
};

/** What this player wants to do now. Call once per tick; it is idle on most of them. */
export function botCommands(s: GameState, player: number, skill: Skill = 'normal'): Command[] {
  if (s.winner || (s.tick + player * 3) % THINK_EVERY !== 0) return [];
  const learn = SLOTS.filter((k) => !learnProblem(s.players[player], k))
    .sort((a, b) => Number(b === 'r') - Number(a === 'r') || s.players[player].spells[a] - s.players[player].spells[b])[0];
  return [
    ...(s.players[player].auto ? [] : [{ player, type: 'auto', on: true } as const]),
    ...economy(s, player, skill),
    ...callRaid(s, player),
    ...(learn ? [{ player, type: 'learn', spell: learn } as const] : []),
    ...drink(s, player),
    ...leadHero(s, player, skill),
  ];
}

const seatOf = (s: GameState, player: number) => s.players.filter((p) => p.team === s.players[player].team && p.id < player).length;
const laneOf = (s: GameState, player: number): Lane => (seatOf(s, player) % 2 === 0 ? 'top' : 'bottom');

/** A bot only spends what it brought in itself, so it never empties a teammate's savings. */
function budget(s: GameState, player: number): Stock {
  const p = s.players[player];
  const mates = s.players.filter((q) => q.team === p.team).length;
  const share = (r: Resource) => Math.min(s.stock[p.team][r], startStock(mates)[r] / mates + p.gathered[r] - p.spent[r]);
  return { food: share('food'), wood: share('wood'), gold: share('gold') };
}

/** The nearest free small circle to a point, or null if they are all taken. */
function findSpot(s: GameState, player: number, kind: BuildingKind, near: Point): Point | null {
  if (kind === 'tower') return near;
  const free = PLOTS.filter((p) => !placementProblem(s, s.players[player].team, kind, p));
  return free.sort((a, b) => dist(a, near) - dist(b, near))[0] ?? null;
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
    // A small circle out in the jungle, with the most to gather around it.
    const around = (p: Point) => NODES.reduce((sum, n) => sum + (n.res !== 'gold' && dist(n, p) < 45 ? (n.endless ? 5 : 1) : 0), 0);
    const near = PLOTS.filter((p) => side(p) && dist(p, base) > 80 && !placementProblem(s, team, 'storehouse', p))
      .sort((a, b) => around(b) - around(a) || dist(a, base) - dist(b, base))[0];
    return near ? { kind: 'storehouse', near } : null;
  }
  if (minutes > 2 && sites.length) return { kind: 'tower', near: sites[0] };
  if (minutes > 4 && !count('workshop')) return { kind: 'workshop', near: byGate };
  if (minutes > 6 && count('barracks') < 2) return { kind: 'barracks', near: byGate };
  return null;
}

/** Soldiers in order of how well they do against what the enemy has now. Easy bots just take turns. */
function bestAnswers(s: GameState, player: number, trains: SoldierKind[], army: Array<{ kind: string }>, skill: Skill): SoldierKind[] {
  const mine = (k: SoldierKind) => army.filter((u) => u.kind === k).length;
  const foes = s.units.filter((u) => u.team === enemyOf(s.players[player].team) && isSoldier(u) && !KNACKS[u.kind]?.razes && canSee(s, s.players[player].team, u));
  const score = (k: SoldierKind) => {
    // Too many of one kind are easy to answer.
    const crowd = mine(k) / (army.length + 1);
    if (skill === 'easy' || !foes.length) return -crowd;
    return foes.reduce((n, f) => n + counter(k, f.kind) - counter(f.kind, k), 0) / foes.length - crowd;
  };
  return [...trains].sort((a, b) => score(b) - score(a));
}

/** Raiders cost nothing, so they always ride out: against the captured camp nearest to home. */
function callRaid(s: GameState, player: number): Command[] {
  const { team } = s.players[player];
  const from = s.buildings.find((b) => b.kind === 'raiders' && b.team === team && b.cooldown <= 0);
  const target = s.buildings.filter((b) => canRaid(b, team)).sort((a, b) => dist(a, BASES[team]) - dist(b, BASES[team]))[0];
  return from && target ? [{ player, type: 'raid', building: from.id, target: target.id }] : [];
}

/** What each class wants to end up with. The two sets of weapons take turns, so that not everyone carries the same. */
const WISHES: Record<'Physical' | 'Magical' | 'Hybrid', { main: GearKind[]; off: GearKind[]; feet: GearKind[]; head: GearKind[] }> = {
  Physical: { main: ['Reaver', 'Executioner'], off: ['Ironthorn', 'Titan Fists'], feet: ["Raider's Boots", 'Warpath Boots'], head: ['Titan Helm', 'Helm of Ages'] },
  Magical: { main: ['Worldstaff', 'Witchspire'], off: ['Spirit Hands', 'Moonmirror'], feet: ['Warpath Boots', 'Battle Treads'], head: ["King's Helm", 'Titan Helm'] },
  Hybrid: { main: ['Runic Claymore', 'Moonblade'], off: ['Mirror of Dawn', 'Bastion Mirror'], feet: ['Battle Treads', "Charger's Boots"], head: ['Titan Helm', "Conqueror's Crown"] },
};
const goldFor = (kind: GearKind): Stock => ({ food: 0, wood: 0, gold: GEAR[kind].price });
/** Whether something can still become something else, or is it already. */
const leadsTo = (from: GearKind, to: GearKind): boolean => from === to || GEAR[from].into.some((k) => leadsTo(k, to));

/** What a bot buys next: a step for the place on its body that is furthest behind, out of what helps its warden and holds off what the enemy wardens do. */
function nextItem(p: GameState['players'][number], s: GameState, most: number): GearKind | null {
  const foes = s.players.filter((o) => o.team !== p.team);
  const harm = foes.reduce((n, o) => { const w = wardenOf(o.warden); return n + (w.deals === 'magical' ? 1 : -1) * (w.class === 'Hybrid' ? 0.5 : 1); }, 0);
  const magic = harm > 0;
  const both = Math.abs(harm) < foes.length * 0.75;
  const wish = WISHES[wardenOf(p.warden).class ?? 'Physical'];
  const turn = p.id >> 1 & 1;
  const goals: GearKind[] = [
    wish.main[turn], wish.head[turn], both ? 'Templar Plate' : magic ? 'Nightcloak' : 'Dragonplate', wish.off[turn],
    both ? 'Crusader Greaves' : magic ? 'Spellwoven Leggings' : 'Colossus Greaves', wish.feet[turn],
  ];
  let best: GearKind | null = null;
  for (const goal of goals) {
    const { slot } = GEAR[goal];
    const worn = p.gear[slot];
    if ((worn ? GEAR[worn].tier : 0) >= most) continue;
    // Whoever took over from a person goes on from what they wear already.
    const steps = nextFor(slot, worn);
    const step = steps.find((k) => leadsTo(k, goal)) ?? steps[0];
    if (step && (!best || GEAR[step].tier < GEAR[best].tier)) best = step;
  }
  return best;
}

/** A sip when it helps in a fight, or when it is bad enough. */
function drink(s: GameState, player: number): Command[] {
  const [p, h] = [s.players[player], heroOf(s, player)];
  if (!isAlive(h) || inFountain(p.team, h)) return [];
  const health = h.hp / h.maxHp;
  const fight = s.units.some((u) => u.team !== p.team && isAlive(u) && dist(u, h) < 25);
  return POTIONS.flatMap(({ kind }, potion) => (p.potions[potion] <= 0 && (kind === 'health' ? health < (fight ? 0.55 : 0.35) : fight && p.mana < maxMana(p) * 0.35) ? [{ player, type: 'drink' as const, potion }] : []));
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

  // Fights and camps bring in gold as well, but everything their wardens wear costs nothing else.
  const share: Stock = { food: 0.36, wood: 0.34, gold: 0.3 };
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

  // Better barracks once the match is under way.
  if (!saving && skill === 'normal') for (const b of mine) {
    const price = levelCost(b);
    if (price && minutes > 3 * (b.level + 1) && take(price)) out.push({ player, type: 'improve', building: b.id });
  }

  // Whoever is at the shop buys before anything else is spent, because it may be a while until they are back.
  if (!saving && atShop(s, player) && minutes > 1) {
    const next = nextItem(p, s, limit.upgrades);
    if (next && take(goldFor(next))) out.push({ player, type: 'buy', item: next });
  } else if (heroOf(s, player).recall > 0) { const next = nextItem(p, s, limit.upgrades); if (next) take(goldFor(next)); } // on the way there, so keep the money for it

  const lane = laneOf(s, player);
  const army = [...armyOf(s, player), ...waitingOf(s, player)];
  let size = armySize(s, player);
  for (const b of mine) {
    if (b.built < 1 || b.queue.length) continue;
    const trains = BUILDINGS[b.kind].trains as SoldierKind[];
    if (!trains.length) continue;
    const picks: SoldierKind[] = trains.includes('ram') ? ['ram'] : bestAnswers(s, player, trains, army, skill);
    // Rams need soldiers around them, or they only feed the enemy.
    const rams = army.filter((u) => u.kind === 'ram').length;
    if (picks[0] === 'ram' && (rams >= 3 || army.length - rams < 5 * (rams + 1))) continue;
    // Without rams nothing falls, so a player with a workshop keeps a little room for them.
    const room = Math.min(limit.army, armyMax(s, player)) - (picks[0] !== 'ram' && mine.some((o) => o.kind === 'workshop') ? Math.max(0, 2 - rams) : 0);
    const pick = picks.find((k) => size + squadOf(b, k) <= room && take(SOLDIERS[k].cost));
    if (!pick) continue;
    out.push({ player, type: 'train', building: b.id, unit: pick });
    size += squadOf(b, pick);
  }

  // Then hire with the gold that is left, where the band has the shortest way to this player's lane.
  const camp = s.buildings.filter((b) => b.kind === 'mercs' && b.team === p.team && b.charges > 0)
    .sort((a, b) => Number(b.lane === lane) - Number(a.lane === lane))[0];
  if (camp && army.length >= 3) {
    const have = (k: SoldierKind) => army.filter((u) => u.kind === k).length;
    const flak = (k: string) => Number(!!KNACKS[k]?.flak);
    // Whoever has seen something fly wants someone who can shoot it down.
    const flown = s.units.filter((u) => u.team === enemyOf(p.team) && isFlying(u) && canSee(s, p.team, u)).length > army.filter((u) => flak(u.kind)).length;
    const liked = [...p.mercs].sort((a, b) => (flown ? flak(b) - flak(a) : 0) || have(a) - have(b));
    // With the enemy at the door and the next wave far off, help that comes at once is worth more.
    const team = enemyOf(p.team);
    const hurry = skill === 'normal' && nextWave(s) > 10 && s.units.some((u) => u.team === team && isSoldier(u) && isAlive(u) && canSee(s, p.team, u) && dist(u, camp) < 60
      && s.buildings.some((o) => o.team === p.team && o.camp === null && dist(o, u) < 28));
    const now = hurry ? liked.find((k) => take(rushCost(k))) : undefined;
    const pick = now ?? liked.find((k) => take(SOLDIERS[k].cost));
    if (pick) out.push({ player, type: 'hire', building: camp.id, unit: pick, ...(now ? { now: true } : {}) });
  }

  return out;
}

/** Where someone will be when a spell gets there, if they keep walking. */
function lead(s: GameState, u: Unit, h: Unit, a: Ability): Point {
  const wait = (a.windup ?? 0) + (a.shape?.kind === 'shot' ? dist(u, h) / a.shape.speed : a.shape?.kind === 'area' ? a.shape.delay : a.zone?.after ?? 0);
  const next = u.path[0];
  if (!wait || !next || u.working) return u;
  const d = Math.max(0.1, dist(u, next));
  const go = Math.min(d, speedOf(s, u) * wait) / d;
  return { x: u.x + (next.x - u.x) * go, z: u.z + (next.z - u.z) * go };
}

/** How much it is worth to hit these. Wardens count most. */
const worthOf = (list: Unit[]) => list.reduce((n, u) => n + (u.kind === 'hero' ? 3 : isBoss(u.kind) ? 2 : u.kind === 'cavalry' ? 1.5 : u.kind === 'worker' ? 0.7 : 1), 0);

/** The ability worth casting right now, if any. It goes by what an ability does, so it can play every warden. */
export function pickSpell(s: GameState, player: number, retreat: Point | null, careful = true): Command | null {
  const p = s.players[player];
  const h = heroOf(s, player);
  if (p.busy || h.dash || has(h, 'stun') || has(h, 'silence')) return null;
  const health = h.hp / h.maxHp;
  const at = (spell: Slot, aim: Point): Command => ({ player, type: 'cast', spell, x: aim.x, z: aim.z });
  const ready = SLOTS.filter((k) => p.spells[k] > 0 && p.cooldowns[k] <= 0 && canPay(p, h, abilityOf(p, k), p.spells[k], h.maxHp * 0.12));
  const foes = s.units.filter((u) => u.team !== h.team && isAlive(u) && reaches(s, h, u) && dist(u, h) < 36 && (u.team !== 'neutral' || (h.order.kind === 'attack' && dist(u, h) < 20)) && canSee(s, h.team, u))
    .sort((a, b) => dist(a, h) - dist(b, h));
  const rivals = foes.filter((u) => u.kind === 'hero');
  const close = foes.filter((u) => dist(u, h) < 14);
  const danger = rivals.some((u) => dist(u, h) < 15) || close.length >= 3;

  if (retreat) {
    for (const k of ready) {
      const a = abilityOf(p, k);
      if ((a.dash || a.blink) && dist(h, retreat) > 20 && h.path.length) return at(k, h.path[0]);
      if (!close.length || k === 'r' && !rivals.length) continue;
      const b = a.boost;
      if (b && (b.heal || b.shield || b.tough || b.hidden || b.immune || a.look === 'ball')) return at(k, h);
      if (a.hit && (a.hit.stun || a.hit.root || a.hit.slow) && !a.dash && a.shape && shapeHits(s, h, a.shape, close[0]).length) return at(k, lead(s, close[0], h, a));
    }
    return null;
  }

  // The strongest first.
  for (const k of [...ready].reverse()) {
    const a = abilityOf(p, k);
    const last = k === 'r';
    const b = a.boost ?? a.zone?.boost;
    const hit = a.hit ?? a.zone?.hit;

    // Help a friend, or yourself, when someone is hurt and enemies are near.
    if (b && (b.heal || b.shield || b.regen || b.tough || b.immune) && a.gives !== 'self') {
      const range = typeof a.gives === 'object' ? ('friend' in a.gives ? a.gives.friend : a.gives.friends) : a.zone?.range ?? 0;
      const needy = s.units.filter((u) => u.kind === 'hero' && u.team === h.team && isAlive(u) && dist(u, h) < range)
        .sort((x, y) => x.hp / x.maxHp - y.hp / y.maxHp)[0];
      const share = needy ? needy.hp / needy.maxHp : 1;
      const pressed = !!needy && foes.some((u) => u.kind !== 'worker' && dist(u, needy) < 16);
      if (needy && pressed && share < (last ? 0.45 : b.heal || b.regen ? 0.7 : 0.9)) return at(k, needy);
    }
    if (a.gives === 'self' && !hit && b) {
      if (b.hidden) { if (rivals.some((u) => dist(u, h) > 9 && dist(u, h) < 26)) return at(k, h); continue; }
      if (a.dash || a.blink) { /* below, with the other jumps */ }
      else if (last ? rivals.some((u) => dist(u, h) < 12) && health < 0.8 : danger && close.some((u) => dist(u, h) < statsOf(h).range + 7)) return at(k, h);
      else continue;
    }
    if (a.summon) { if (close.length >= 2 || rivals.some((u) => dist(u, h) < 18)) return at(k, close[0] ?? h); continue; }

    if (hit) {
      // Jumping in is only for the healthy.
      const jumps = !!(a.dash || a.blink);
      const away = a.shape?.kind === 'nova' && a.shape.start;
      if (jumps && !away && (health < 0.5 || (careful && foes.length > 4))) continue;
      let best: { aim: Point; worth: number; list: Unit[] } | null = null;
      for (const u of [...rivals, ...foes].slice(0, 6)) {
        if (dist(u, h) > reachOf(a) + 4 && u !== h) continue;
        const aim = careful ? lead(s, u, h, a) : u;
        const radius = a.shape?.kind === 'nova' ? a.shape.radius : a.zone?.radius ?? 0;
        const spot = a.zone && !a.zone.range ? h : aim;
        const list = a.shape && !(jumps && a.shape.kind === 'nova' && !away) ? shapeHits(s, h, a.shape, aim) : foes.filter((o) => dist(o, spot) < radius);
        const worth = worthOf(list);
        if (worth > (best?.worth ?? 0)) best = { aim, worth, list };
      }
      if (!best) continue;
      if (a.hit?.below) {
        // An execution is for the weak.
        const prize = best.list.find((u) => (u.kind === 'hero' || isBoss(u.kind)) && u.hp < u.maxHp * a.hit!.below!);
        if (!prize) continue;
      } else if (last || a.hit?.missing) {
        const heroes = best.list.filter((u) => u.kind === 'hero');
        const weakest = Math.min(1, ...heroes.map((u) => u.hp / u.maxHp));
        if (!heroes.length || !(weakest < (a.hit?.missing ? 0.55 : 0.7) || heroes.length >= 2 || health < 0.4)) continue;
      } else if (best.worth < 2) continue;
      return at(k, away ? { x: h.x * 2 - best.aim.x, z: h.z * 2 - best.aim.z } : best.aim);
    }
    // A plain jump catches someone who is nearly done.
    if (a.dash || a.blink) {
      const weak = rivals.find((u) => u.hp < u.maxHp * 0.4 && dist(u, h) > statsOf(h).range + 4);
      if (weak && health > 0.5) return at(k, weak);
    }
  }
  return null;
}

/** Attack someone, but step back between shots when that keeps a shorter reach away. */
export function duel(s: GameState, player: number, foe: Unit): Command[] {
  const h = heroOf(s, player);
  const reach = statsOf(h).range;
  const gap = dist(h, foe);
  // A thrown axe close by is worth fetching.
  const axe = s.zones.find((z) => z.player === player && abilityOf(s.players[player], z.slot).drops && dist(z, h) < 14 && s.players[player].cooldowns[z.slot] > 1.5);
  if (axe && !has(h, 'root')) return h.order.kind === 'move' && dist(h.order as unknown as Point, axe) < 1 ? [] : [{ player, type: 'move', x: axe.x, z: axe.z }];
  if (reach > 6 && foe.kind === 'hero' && statsOf(foe).range < reach - 3 && gap < reach * 0.6 && h.cooldown > 0.25) {
    const d = Math.max(0.1, gap);
    return [{ player, type: 'move', x: h.x + ((h.x - foe.x) / d) * 7, z: h.z + ((h.z - foe.z) / d) * 7 }];
  }
  return h.order.kind === 'attack' && h.order.target === foe.id ? [] : [{ player, type: 'attack', target: foe.id }];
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
  const attack = (t: Unit | Building): Command[] => (!('built' in t) && t.kind === 'hero' && skill === 'normal' ? duel(s, player, t)
    : o.kind === 'attack' && o.target === t.id ? [] : [{ player, type: 'attack', target: t.id }]);

  // Step out of a meteor's way.
  const meteor = skill === 'normal' ? s.meteors.find((m) => m.team === foe && dist(m, h) < METEOR.radius + HERO.radius) : undefined;
  if (meteor) {
    const d = Math.max(0.1, dist(meteor, h));
    const out = METEOR.radius + 6;
    return [{ player, type: 'move', x: meteor.x + ((h.x - meteor.x) / d) * out, z: meteor.z + ((h.z - meteor.z) / d) * out }];
  }

  // Go home when hurt, and stay until mostly healed.
  const fountain = FOUNTAINS[team];
  const resting = inFountain(team, h) && health < 0.9;
  if (health < 0.35 || resting) {
    if (resting) return move(fountain);
    const chased = s.units.some((u) => u.team !== team && isAlive(u) && u.kind !== 'worker' && dist(u, h) < 24 && canSee(s, team, u))
      || s.buildings.some((b) => b.team === foe && b.built >= 1 && BUILDINGS[b.kind].range > 0 && dist(b, h) < BUILDINGS[b.kind].range + 4);
    if (!chased && dist(h, fountain) > 90) return h.recall > 0 || s.players[player].busy ? [] : [{ player, type: 'recall' }];
    const flee = quick && chased ? pickSpell(s, player, fountain) : null;
    return flee ? [flee] : move(fountain);
  }
  if (h.recall > 0) return [];
  const spell = quick ? pickSpell(s, player, null, skill === 'normal') : null;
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
  const raiders = foes.filter((u) => u.kind !== 'worker' && reaches(s, h, u) && mine.some((b) => dist(b, u) < 28) && dist(u, h) < 170);
  if (raiders.length) {
    const t = near(raiders, h, Infinity)[0];
    return dist(t, h) < 25 ? attack(t) : move(t, 12);
  }

  // Fight what is close, but never chase under a tower alone.
  const close = near(foes, h, 20).filter((t) => reaches(s, h, t) && !deadly(t));
  const outnumbered = near(foes.filter((u) => u.kind !== 'worker'), h, 22).length > near(friends, h, 22).length + 3;
  if (close.length && !outnumbered) return attack(close.find((t) => t.kind === 'hero' && t.hp < 250) ?? close[0]);
  if (outnumbered) return move(base);

  const wall = near(s.buildings.filter((b) => b.team === foe), h, 30)[0];
  if (wall && !deadly(wall) && dist(wall, h) < 30 + radiusOf(wall) && near(friends, wall, 30).length) return attack(wall);

  // A quiet moment, and enough for the next item: off to the shop.
  if (skill === 'normal' && s.tick > 120 * TICK_RATE && !s.players[player].busy && dist(h, fountain) > 60 && !near(foes, h, 40).length) {
    const next = nextItem(s.players[player], s, LIMITS.normal.upgrades);
    if (next && canAfford(budget(s, player), goldFor(next))) return [{ player, type: 'recall' }];
  }

  // Claim the tower halfway along the lane while nobody holds it.
  const lane = laneOf(s, player);
  const prize = s.buildings.find((b) => b.kind === 'wizard' && isUnclaimed(b) && (lane === 'top' ? b.x + b.z < 0 : b.x + b.z > 0));
  if (prize && health > 0.6 && s.tick > 30 * TICK_RATE) return move(prize, CLAIM.range - 4);

  /** Take the closest camp worth having, or null when there is none. Someone who roams only wants outposts, and looks on both sides of the jungle. */
  const visit = (roams: boolean): Command[] | null => {
    if (o.kind === 'attack') {
      const t = s.units.find((u) => u.id === o.target);
      if (t && isMonster(t)) return [];
    }
    if (health < 0.65) return null;
    const strong = s.players[player].level >= 6 && health > 0.8;
    const holds = s.buildings.filter((b) => b.kind === 'mercs' && b.team === team).length;
    const camps = CAMPS.filter((c) => c.kind !== 'boss' && ((c.outpost !== 'guardhouse' && !c.crew?.some((k) => k === 'brute' || k === 'mauler')) || strong) && dist(c, base) < dist(c, BASES[foe])
      && (roams ? !!c.outpost && (c.outpost !== 'mercs' || holds < 3) : lane === 'top' ? c.x + c.z < 10 : c.x + c.z > -10))
      .sort((a, b) => dist(a, h) - dist(b, h));
    for (const c of camps) {
      const m = s.units.find((u) => u.camp === c.id && u.kind !== 'lookout' && isAlive(u));
      const post = c.outpost && s.buildings.find((b) => b.camp === c.id);
      if (post) {
        if (post.team === team) continue;
        if (post.team === foe) return attack(post);
        if (s.camps[c.id].cleared) return move(post, CAPTURE.range - 3);
        // A fort falls with its guardhouse, whoever is left on the walls.
        if (post.kind === 'guardhouse' && !m) return attack(post);
      }
      if (!m) continue;
      // Walk over first when nobody on the team can see the camp.
      return canSee(s, team, m) ? attack(m) : move(c, seesPoint(s, team, c) ? 2 : 6);
    }
    return null;
  };

  // One of the two leaves the army now and then to win outposts.
  if (seatOf(s, player) === 1 && s.tick > 90 * TICK_RATE) {
    const errand = visit(true);
    if (errand) return errand;
  }

  // Walk with the front of the army once there is one.
  const army = friends.filter((u) => u.order.kind === 'march' && u.order.lane === lane);
  if (army.length >= 4) {
    const front = army.sort((a, b) => dist(a, BASES[foe]) - dist(b, BASES[foe]))[Math.min(2, army.length - 1)];
    return move(front, 9);
  }

  // Otherwise clear camps for gold and buffs.
  const next = visit(false);
  if (next) return next;
  if (o.kind === 'gather') return [];
  const node = NODES.filter((n) => dist(n, base) < 140 && s.nodes[n.id].amount > HERO.carry).sort((a, b) => dist(a, h) - dist(b, h))[0];
  return node ? [{ player, type: 'gather', node: node.id }] : move(base, 20);
}


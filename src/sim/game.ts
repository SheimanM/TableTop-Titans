// The rules of the game. Nothing here knows about graphics, the browser or the clock:
// the state is plain data, and it only changes when step() is given commands.
// That lets the same code run on a server when the game goes online.

import {
  ARMY_MAX, INCOME, LEVELS, BOSSES, BOSS_CAMP, BRUTE, BUFFS, BUILDABLE, BUILDINGS, BUILD_GAP, CAMP_RESPAWN, CAPTURE, CLAIM, DT, FORT_GOLD, FOUNTAIN, GOBLIN, GUARDS_RETURN,
  GUARD_RADIUS, FIRST_MERCS, HERO, HIRES, KNACKS, LARGE_NODE, LEVEL_MAX, LOOKOUT, MERCS, METEOR, QUEUE_MAX, RAID_WAIT, RECALL_SECONDS, RESOURCES, REVEAL_SECONDS, SIGHT, SOLDIERS, START_STOCK, SUPPLIES, SUPPLIES_RETURN, TICK_RATE, WAVE, rushCost,
  ITEM_KINDS, POTIONS, TOWER_KIT, WILD, WORKER, XP, XP_CAMP, XP_ARMY_SHARE, counter, xpToNext,
  isBoss, type BossKind, type BuffKind, type BuildingKind, type ItemKind, type MercKind, type Resource, type SoldierKind, type Stock,
} from './balance';
import { BODY, CALM, FALTERS, GEAR, HUNTED, MIGHT, RESTS, SKIRMISHES, STANDS, TRAITS, VEILED, nextFor, worthBack, type BodySlot, type Gains, type GearKind, type Rest, type Trait } from './gear';
import { BASES, CAMPS, FOUNTAINS, GATE_SITES, HALFWAY_SITES, LANES, NODES, SHOP_RADIUS, circleAt, dist, fortOf, shopOf, type Point, type Team } from './map';
import { findPath, isBlocked, nearestFree } from './nav';
import { inTheWay, isTaken, pressesInto, tramples, type InTheWay } from './bodies';
import { canSee, isHidden, lookAround } from './sight';
import { aroundWalls, atWall, cast, ember, fromBehind, galeAt, give, lend, has, isCasting, isWindingUp, keepOffWalls, mend, landDash, leapOf, power, rammed, runBites, runFx, runShots, runZones, soak, stillBusy, thinkPet, takeEdge, trackPrey } from './spells';
import { getsThrough, NO_MIGHT, worthOf, type DamageKind, type Might } from './scaling';
import { PETS, RULES, SWING, SWING_TWICE, SLOTS, SPELL_RANKS, ULTIMATE_LEVELS, fromAfar, wardenOf, type FxKind, type PetKind, type Slot, type WardenId } from './wardens';

export type MonsterKind = 'goblin' | 'brute' | 'lookout' | BossKind;
export type UnitKind = 'hero' | 'worker' | SoldierKind | MonsterKind | PetKind;
export type Lane = keyof typeof LANES;
export type Order =
  | { kind: 'idle' }
  | { kind: 'move'; x: number; z: number }
  | { kind: 'attack'; target: number }
  | { kind: 'gather'; node: number }
  | { kind: 'build'; building: number }
  | { kind: 'march'; lane: Lane; next: number; wave: boolean } // `wave` keeps them at the speed of the others
  | { kind: 'raid'; target: number; home: number }; // two buildings: the camp to break, and where to go afterwards

export interface Unit {
  id: number;
  kind: UnitKind;
  team: Team | 'neutral';
  owner: number | null; // player id
  x: number;
  z: number;
  facing: number;
  hp: number;
  maxHp: number;
  order: Order;
  path: Point[];
  repath: number; // seconds until a chase may look for a new path
  goal: Point | null; // what the current path leads to
  cooldown: number;
  respawn: number; // heroes only: seconds until they return, 0 when alive
  carry: { res: Resource; amount: number } | null;
  returning: boolean;
  working: boolean; // gathering or building right now
  camp: number | null; // camp monsters only, and the lookouts of a captured fort
  job: Resource | null; // workers only. Null while an idle one walks to a new place, where it takes the nearest work
  post: Point | null; // workers only: where their player sent them. They gather as near to it as they can
  target: number | null; // lane units only: who they have stopped to fight
  buffs: Partial<Record<BuffKind, number>>; // heroes only: seconds left
  /** Being moved: a direction, the distance still to go, and what happens where it ends. */
  dash: { x: number; z: number; left: number; speed: number; land: { slot: Slot; rank: number } | null } | null;
  /** Effects at work: seconds left, how strong, and the unit that caused it. */
  fx: Partial<Record<FxKind, { left: number; power: number; by: number }>>;
  warden: WardenId | null; // heroes only
  recall: number; // heroes only: seconds until they are sent home, 0 when not recalling
  fired: number; // how many barrels are empty, for a gun with two
  revealed: number; // seconds that tall grass won't hide them, after they strike
  /** Heroes only: the attack they are in the middle of. `left` counts down to the blow and then on to the end. */
  swing: { target: number; left: number; struck: boolean } | null;
}

export interface Building {
  id: number;
  kind: BuildingKind;
  team: Team | 'neutral'; // only what can be claimed is ever neutral
  owner: number | null;
  x: number;
  z: number;
  hp: number;
  built: number; // 0 to 1; it does nothing until it reaches 1
  level: number; // how often it has been improved: a barracks for resources, a tower with kits
  lane: Lane; // where its units go
  queue: Array<{ unit: SoldierKind; left: number }>;
  repeat: SoldierKind | null; // keeps training this while there are resources
  cooldown: number;
  charges: number; // bands left for hire at a mercenary camp; cooldown is the wait until all are back
  claim: number | null; // halfway towers and camps only: 1 is all Good's, -1 all Evil's, 0 nobody's
  camp: number | null; // the camp that guards it, for what stands at one
}

export interface Player {
  id: number;
  team: Team;
  heroId: number;
  training: number[]; // seconds left for each queued worker
  ready: Array<{ unit: SoldierKind; count: number; from: number; lane: Lane }>; // squads waiting for the next wave, and the building they come from
  hold: boolean; // keeps those squads back, for a bigger wave later
  gear: Record<BodySlot, GearKind | null>; // what their warden wears
  rests: Record<Rest, number>; // seconds until those traits can happen again
  calm: number; // seconds since their warden last dealt or took damage
  potions: number[]; // same order as POTIONS: seconds until each is full again, 0 when it is
  kits: number; // tower kits in the slot for consumables
  gathered: Stock;
  spent: Stock;
  kills: number;
  deaths: number;
  assists: number; // enemy wardens a teammate ended soon after they hurt them, or helped that teammate
  soldiers: number; // enemy soldiers and mercenaries their warden, or a creature it called, finished off
  workers: number; // the same for enemy workers
  lately: number[]; // for each player, the tick until which they have a part in what happens: enemies who hurt their warden, and teammates who helped it
  mana: number;
  level: number;
  xp: number; // towards the next level
  points: number; // spell ranks not chosen yet
  warden: WardenId;
  mercs: MercKind[]; // the kinds they can hire
  spells: Record<Slot, number>; // rank, 0 when not learned
  cooldowns: Record<Slot, number>; // seconds left
  /** The ability they are in the middle of. No other can start until it is done. */
  kept: number; // damage or healing saved up for an ability that spends it
  busy: { slot: Slot; left: number; /** Who is being bitten. */ prey: number | null } | null;
  /** The ability they have asked for in the middle of an attack. It starts as soon as that is over. */
  next: { slot: Slot; x: number; z: number } | null;
  /** Whether their warden picks an enemy by itself when it has nothing else to do. */
  auto: boolean;
}

/** A meteor on its way down. */
export interface Meteor extends Point { id: number; team: Team; by: number; left: number }

/** Something thrown, still flying. While `wait` runs it is still in the caster's hands. */
export interface Shot extends Point { id: number; by: number; player: number; slot: Slot; rank: number; dx: number; dz: number; left: number; wait: number; hit: number[]; /** Damage saved up for it. */ extra: number }
/** An ability at work on the ground: about to land, or lasting. */
export interface Zone extends Point { id: number; by: number; player: number; slot: Slot; rank: number; lands: boolean; left: number; wait: number; /** Which way a wall runs. */ turn: number; /** Left behind by the cloud that follows someone. */ tail: boolean }

export interface GameState {
  tick: number;
  nextId: number;
  winner: Team | null;
  players: Player[];
  /** One stockpile per team. Every teammate adds to it and may spend from it. */
  stock: Record<Team, Stock>;
  /** Dropped by bosses, and shared by the team like the stockpile. */
  gems: Record<Team, number>;
  /** How many bosses have arrived so far, which says who is next in the queue. */
  bosses: number;
  units: Unit[];
  buildings: Building[];
  meteors: Meteor[];
  shots: Shot[];
  zones: Zone[];
  nodes: Array<{ amount: number }>; // same order as NODES
  /** Same order as CAMPS. `cleared` is true while the guards of an outpost are dead and it can be captured. */
  camps: Array<{ respawn: number; cleared: boolean }>;
  events: GameEvent[]; // what happened during the last step
}

export type GameEvent =
  | { type: 'deliver'; team: Team; player: number; res: Resource; amount: number; x: number; z: number }
  | { type: 'gem'; team: Team; amount: number; x: number; z: number }
  | { type: 'hit'; target: number; by: number; ranged: boolean }
  | { type: 'death'; id: number; kind: UnitKind | BuildingKind; team: Unit['team']; owner: number | null; by: number | null; x: number; z: number }
  | { type: 'built'; id: number; kind: BuildingKind; owner: number | null }
  | { type: 'cast'; player: number; spell: Slot; rank: number; x: number; z: number; facing: number; to: Point }
  | { type: 'zap'; player: number; spell: Slot; x: number; z: number; to: Point } // from one place to another in an instant
  | { type: 'boom'; player: number; spell: Slot; x: number; z: number } // an area or a landing goes off
  | { type: 'reset'; player: number; spell: Slot; target: number; x: number; z: number } // an ability is ready again because it ended a warden
  | { type: 'erupt'; x: number; z: number; radius: number }
  | { type: 'splash'; kind: UnitKind; x: number; z: number; radius: number } // a mercenary's blow that reaches several
  | { type: 'meteor'; x: number; z: number }
  | { type: 'claimed'; kind: BuildingKind; team: Building['team']; from: Building['team']; x: number; z: number }
  | { type: 'level'; player: number; level: number }
  | { type: 'xp'; player: number; amount: number; x: number; z: number } // an experience camp has been cleared
  | { type: 'recalled'; player: number }
  | { type: 'bought'; player: number; item: ItemKind }
  | { type: 'sold'; player: number; item: GearKind; back: number }
  | { type: 'drank'; player: number; potion: number }
  | { type: 'fitted'; player: number; id: number; level: number; x: number; z: number } // a kit has made a tower stronger
  | { type: 'buff'; player: number; buff: BuffKind }
  | { type: 'refused'; player: number; reason: string };

export type Command = { player: number } & (
  | { type: 'move'; x: number; z: number }
  | { type: 'attack'; target: number }
  | { type: 'gather'; node: number }
  | { type: 'stop' }
  | { type: 'assignWorker'; job: Resource }
  | { type: 'sendWorkers'; workers: number[]; x: number; z: number }
  | { type: 'workersGather'; workers: number[]; node: number }
  | { type: 'trainWorker' }
  | { type: 'build'; kind: BuildingKind; x: number; z: number; lane?: Lane }
  | { type: 'train'; building: number; unit: SoldierKind }
  | { type: 'improve'; building: number }
  | { type: 'hold'; on: boolean }
  | { type: 'repeat'; building: number; unit: SoldierKind | null }
  | { type: 'setLane'; building: number; lane: Lane }
  | { type: 'hire'; building: number; unit: SoldierKind; /** March at once, for more gold. */ now?: boolean }
  | { type: 'raid'; building: number; target: number }
  | { type: 'buy'; item: ItemKind }
  /** Give back what is worn somewhere, for half of what was paid. */
  | { type: 'sell'; slot: BodySlot }
  /** Put a tower kit on a tower. */
  | { type: 'use'; target: number }
  | { type: 'drink'; potion: number }
  | { type: 'learn'; spell: Slot }
  | { type: 'cast'; spell: Slot; x: number; z: number }
  | { type: 'recall' }
  | { type: 'auto'; on: boolean }
);

const STATS = { worker: WORKER, goblin: GOBLIN, brute: BRUTE, lookout: LOOKOUT, ...BOSSES, ...SOLDIERS, ...PETS };
const heroStats = (id: WardenId) => {
  const { hp, damage, attackEvery, range, speed } = wardenOf(id);
  return { hp, damage, attackEvery, range, speed, radius: HERO.radius, aggro: Math.max(9, range + 3) };
};
const WARDEN_STATS = new Map<WardenId, ReturnType<typeof heroStats>>();
export function statsOf(u: Unit) {
  if (u.kind !== 'hero') return (u.team === 'neutral' && WILD[u.kind]) || STATS[u.kind];
  let st = WARDEN_STATS.get(u.warden!);
  if (!st) WARDEN_STATS.set(u.warden!, (st = heroStats(u.warden!)));
  return st;
}
/** After the plain data in wardens.ts has changed. */
export const forgetStats = () => WARDEN_STATS.clear();
export const isBuilding = (t: Unit | Building): t is Building => 'built' in t;
export const isMonster = (u: Unit) => u.camp !== null;
export const isSoldier = (u: Unit): u is Unit & { kind: SoldierKind } => u.kind in SOLDIERS;
/** Nobody can hurt what is unclaimed. The guardhouse of a fort is different: breaking it is how a team takes it. */
export const isUnclaimed = (t: Unit | Building) => isBuilding(t) && t.team === 'neutral' && t.kind !== 'guardhouse';
/** Raiders at home leave everyone alone until someone strikes them. */
const isPeaceful = (u: Unit) => u.camp !== null && CAMPS[u.camp].kind === 'raider' && u.order.kind !== 'attack';
/** In the air, where only towers and those with Flak can hurt them. */
export const isFlying = (t: Unit | Building) => !!KNACKS[t.kind]?.flies;
/** Whether someone can hurt this one at all: everyone can hurt whoever is on the ground, and only Flak reaches the air. Summoned creatures go by their warden. */
export function reaches(s: GameState, by: Unit | Building, t: Unit | Building): boolean {
  if (!isFlying(t) || isBuilding(by)) return true;
  const warden = by.warden ?? (isPet(by) ? s.players[by.owner!].warden : null);
  return warden ? fromAfar(warden) : !!KNACKS[by.kind]?.flak;
}
export const flakProblem = (hero: Unit) => `${wardenOf(hero.warden!).name} can't reach what flies. That takes Flak`;
export const isPet = (u: Unit) => u.kind in PETS;
export const isAlive = (t: Unit | Building) => t.hp > 0;
export const radiusOf = (t: Unit | Building) => (isBuilding(t) ? BUILDINGS[t.kind].radius : statsOf(t).radius);
/** What can be made stronger with tower kits. */
export const takesKits = (kind: BuildingKind) => kind === 'tower' || kind === 'wizard';
/** How many times harder a tower hits with the kits it has. */
export const kitDamage = (b: Building) => 1 + b.level * TOWER_KIT.damage;
export const maxHpOf = (t: Unit | Building) => (isBuilding(t) ? BUILDINGS[t.kind].hp * (takesKits(t.kind) ? 1 + t.level * TOWER_KIT.health : 1) : t.maxHp);
export const enemyOf = (t: Team): Team => (t === 'good' ? 'evil' : 'good');
const emptyStock = (): Stock => ({ food: 0, wood: 0, gold: 0 });

// Asked for hundreds of times per step, so these make nothing new.
/** Whoever is newer has a higher number and stands further back, so half of them can be passed over each time. check.ts refuses lists in another order. */
const withId = <T extends { id: number }>(all: readonly T[], id: number): T | undefined => {
  let [low, high] = [0, all.length - 1];
  while (low <= high) {
    const mid = (low + high) >> 1;
    const o = all[mid];
    if (o.id === id) return o;
    if (o.id < id) low = mid + 1; else high = mid - 1;
  }
  return undefined;
};
export const unitById = (s: GameState, id: number) => withId(s.units, id);
export const buildingById = (s: GameState, id: number) => withId(s.buildings, id);
export const targetById = (s: GameState, id: number): Unit | Building | undefined => unitById(s, id) ?? buildingById(s, id);
export const heroOf = (s: GameState, player: number) => unitById(s, s.players[player].heroId)!;
export const keepOf = (s: GameState, team: Team) => s.buildings.find((b) => b.kind === 'keep' && b.team === team);
export const workersOf = (s: GameState, player: number) => s.units.filter((u) => u.kind === 'worker' && u.owner === player);
export const armyOf = (s: GameState, player: number) => s.units.filter((u) => isSoldier(u) && u.kind !== 'raider' && u.owner === player);
export const isHired = (u: { kind: string }) => (MERCS as readonly string[]).includes(u.kind);
/** Everyone waiting for the next wave, one entry each. */
export const waitingOf = (s: GameState, player: number): Array<{ kind: SoldierKind }> => s.players[player].ready.flatMap((r) => Array.from({ length: r.count }, () => ({ kind: r.unit })));
/** Seconds until all waves set out. */
export function nextWave(s: GameState): number {
  const since = s.tick - WAVE.after * TICK_RATE;
  const [ticks, every] = since < 0 ? [s.tick, WAVE.every] : [since, WAVE.later];
  return every - (ticks % (every * TICK_RATE)) / TICK_RATE;
}
/** Whether they set out right now. */
const isWave = (s: GameState) => nextWave(s) === (s.tick < WAVE.after * TICK_RATE ? WAVE.every : WAVE.later);
/** How much of the army limit is used, with those in training and those waiting. Mercenaries come on top of it. */
export const armySize = (s: GameState, player: number) => [...armyOf(s, player), ...waitingOf(s, player)].filter((u) => !isHired(u)).length
  + s.buildings.reduce((n, b) => n + (b.owner === player ? b.queue.reduce((m, q) => m + squadOf(b, q.unit), 0) : 0), 0);
/** How many soldiers a building trains at once. */
export const squadOf = (b: Building, unit: SoldierKind) => SOLDIERS[unit].squad + b.level * LEVELS.squad;
/** How big a player's army may be. */
export const armyMax = (s: GameState, player: number) => Math.min(LEVELS.most, ARMY_MAX + LEVELS.room * s.buildings.reduce((n, b) => n + (b.owner === player && b.kind === 'barracks' ? b.level : 0), 0));
/** What a next level costs, or null when there is none. */
export const levelCost = (b: Building): Stock | null => (b.kind === 'barracks' && b.built >= 1 ? LEVELS.costs[b.level] ?? null : null);
/** How much more than at the start everything brought home is worth. */
export const incomeOf = (s: GameState) => Math.min(INCOME.most, 1 + (INCOME.perMinute * s.tick) / TICK_RATE / 60);

// ---------------------------------------------------------------- setting up

/** One player per entry. Anyone without a choice gets the first warden. */
/** How many wardens a side can have. The computer fills the places nobody takes. */
export const TEAM_SIZES = [2, 4] as const;
export type TeamSize = (typeof TEAM_SIZES)[number];
/** Everyone's side in a match of this size, in the order of their seats. */
export const sidesOf = (size: TeamSize): Team[] => [...Array<Team>(size).fill('good'), ...Array<Team>(size).fill('evil')];
/** What a team starts with. It is meant for two, so a bigger team brings more. */
export function startStock(players: number): Stock {
  const share = Math.max(1, players / 2);
  return { food: START_STOCK.food * share, wood: START_STOCK.wood * share, gold: START_STOCK.gold * share };
}

export function createGame(teams: Team[], wardens: readonly WardenId[] = [], mercs: ReadonlyArray<readonly MercKind[]> = []): GameState {
  const s: GameState = {
    tick: 0, nextId: 1, winner: null, players: [],
    stock: { good: startStock(teams.filter((t) => t === 'good').length), evil: startStock(teams.filter((t) => t === 'evil').length) },
    gems: { good: 0, evil: 0 }, bosses: 0,
    units: [], buildings: [], meteors: [], shots: [], zones: [],
    nodes: NODES.map((n) => ({ amount: n.amount })),
    camps: CAMPS.map(() => ({ respawn: 0, cleared: false })),
    events: [],
  };
  for (const team of ['good', 'evil'] as const) addBuilding(s, 'keep', team, null, BASES[team], 'top').built = 1;
  // Each base starts with a wizard tower at both of its gates.
  for (const p of GATE_SITES) addBuilding(s, 'wizard', nearerTeam(p), null, p, 'top').built = 1;
  // The ones halfway along the lanes wait for whoever claims them first.
  for (const p of HALFWAY_SITES) Object.assign(addBuilding(s, 'wizard', 'neutral', null, p, 'top'), { built: 1, claim: 0 });
  for (const c of CAMPS) {
    if (!c.outpost) continue;
    const at = c.outpost === 'guardhouse' ? fortOf(c.id).guardhouse : c;
    Object.assign(addBuilding(s, c.outpost, 'neutral', null, at, c.x + c.z < 0 ? 'top' : 'bottom'), { built: 1, claim: 0, camp: c.id });
  }
  for (const b of s.buildings) b.hp = BUILDINGS[b.kind].hp;
  teams.forEach((team, id) => {
    const seat = teams.slice(0, id).filter((t) => t === team).length;
    const warden = wardens[id] ?? 'brannoc';
    const hero = addUnit(s, 'hero', team, id, fountainPoint(team, seat), warden);
    s.players.push({
      id, team, heroId: hero.id, training: [], ready: [], hold: false, gear: { head: null, chest: null, legs: null, feet: null, main: null, off: null }, rests: { wind: 0, ward: 0, veil: 0 }, calm: 0, potions: POTIONS.map(() => 0), kits: 0,
      gathered: emptyStock(), spent: emptyStock(), kills: 0, deaths: 0, assists: 0, soldiers: 0, workers: 0, lately: teams.map(() => 0),
      mana: HERO.mana, level: 1, xp: 0, points: 1,
      warden, mercs: [...(mercs[id] ?? FIRST_MERCS)], spells: { q: 0, w: 0, e: 0, r: 0 }, cooldowns: { q: 0, w: 0, e: 0, r: 0 }, busy: null, next: null, auto: false, kept: 0,
    });
    for (let i = 0; i < WORKER.startCount; i++) addWorker(s, s.players[id]);
  });
  CAMPS.forEach((_, i) => fillCamp(s, i));
  return s;
}

const nearerTeam = (p: Point): Team => (dist(p, BASES.good) < dist(p, BASES.evil) ? 'good' : 'evil');

/** A place beside a base, on the side that faces the map. */
function spawnPoint(team: Team, slot: number): Point {
  const b = BASES[team];
  const inward = team === 'good' ? -Math.PI / 4 : (Math.PI * 3) / 4;
  const side = slot % 2 ? 1 : -1;
  const a = inward + side * Math.ceil(slot / 2) * 0.3;
  const r = BUILDINGS.keep.radius + 4;
  return nearestFree({ x: b.x + Math.cos(a) * r, z: b.z + Math.sin(a) * r });
}

/** A place in a team's fountain, so teammates don't stand on each other. */
function fountainPoint(team: Team, seat: number): Point {
  const f = FOUNTAINS[team];
  const side = (seat % 2 ? 3 : -3) * (team === 'good' ? 1 : -1);
  // The third and fourth stand before and behind the first two.
  return nearestFree({ x: f.x + side * (seat < 2 ? 1 : 1.5), z: f.z + side * (seat < 2 ? 1 : -1.5) });
}

export function addUnit(s: GameState, kind: UnitKind, team: Unit['team'], owner: number | null, at: Point, warden: WardenId | null = null): Unit {
  const { hp } = kind === 'hero' ? wardenOf(warden!) : (team === 'neutral' && WILD[kind]) || STATS[kind];
  const u: Unit = {
    id: s.nextId++, kind, team, owner, x: at.x, z: at.z, facing: 0, hp, maxHp: hp,
    order: { kind: 'idle' }, path: [], repath: 0, goal: null, cooldown: 0, respawn: 0,
    carry: null, returning: false, working: false, job: null, post: null, camp: null, target: null, buffs: {}, dash: null, recall: 0, revealed: 0, fired: 0, swing: null,
    fx: {}, warden,
  };
  s.units.push(u);
  return u;
}

function addBuilding(s: GameState, kind: BuildingKind, team: Building['team'], owner: number | null, at: Point, lane: Lane): Building {
  const b: Building = {
    id: s.nextId++, kind, team, owner, x: at.x, z: at.z, hp: BUILDINGS[kind].hp * 0.1, built: 0, level: 0,
    lane, queue: [], repeat: null, cooldown: 0, charges: kind === 'mercs' ? HIRES.charges : 0, claim: null, camp: null,
  };
  s.buildings.push(b);
  return b;
}

/** New workers take whichever job has the fewest hands. */
function addWorker(s: GameState, p: Player) {
  const mine = workersOf(s, p.id);
  const hands = (r: Resource) => mine.filter((w) => w.job === r).length;
  const job = RESOURCES.reduce((a, b) => (hands(b) < hands(a) ? b : a));
  addUnit(s, 'worker', p.team, p.id, spawnPoint(p.team, 1 + mine.length)).job = job;
}

function fillCamp(s: GameState, camp: number) {
  const c = CAMPS[camp];
  if (c.outpost === 'guardhouse') {
    const team = s.buildings.find((b) => b.camp === camp)?.team ?? 'neutral';
    for (const at of fortOf(camp).lookouts) addUnit(s, 'lookout', team, null, at).camp = camp;
    if (team !== 'neutral') return; // only the archers serve whoever takes the fort
  }
  for (let i = 0; i < c.size; i++) {
    const kind = c.kind === 'boss' ? BOSS_CAMP.queue[s.bosses++ % BOSS_CAMP.queue.length] : c.crew?.[i] ?? c.kind as MonsterKind | 'raider';
    addUnit(s, kind, 'neutral', null, monsterHome(camp, i)).camp = camp;
  }
}
function monsterHome(camp: number, i: number): Point {
  const c = CAMPS[camp];
  const a = Math.atan2(-c.z, -c.x) + (i / c.size) * Math.PI * 2;
  const r = c.crew ? c.size > 1 ? Math.max(2, c.size * 0.36 * Math.max(...c.crew.map((k) => STATS[k].radius))) : 0 : c.outpost === 'guardhouse' ? 9 : c.outpost ? 5.5 : c.size > 1 ? 1.8 : 0;
  return nearestFree({ x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r });
}

// ---------------------------------------------------------------- resources

export const canAfford = (stock: Stock, price: Stock) => RESOURCES.every((r) => stock[r] >= price[r]);

/** The only way resources leave a stockpile. Any teammate may spend, and it is recorded per player. */
export function spend(s: GameState, player: number, price: Stock): boolean {
  const p = s.players[player];
  const stock = s.stock[p.team];
  if (!canAfford(stock, price)) return false;
  for (const r of RESOURCES) {
    stock[r] -= price[r];
    p.spent[r] += price[r];
  }
  return true;
}
const shortOf = (s: GameState, p: Player, price: Stock) =>
  `Not enough ${RESOURCES.filter((r) => s.stock[p.team][r] < price[r]).join(' or ')}`;

function earn(s: GameState, player: number, res: Resource, amount: number, at: Point) {
  const p = s.players[player];
  s.stock[p.team][res] += amount;
  p.gathered[res] += amount;
  s.events.push({ type: 'deliver', team: p.team, player, res, amount, x: at.x, z: at.z });
}

// ---------------------------------------------------------------- hero strength

/** How much everything a player's warden wears adds of one thing. */
export function wornOf(p: Player, what: keyof Gains): number {
  let sum = 0;
  for (let i = 0; i < BODY.length; i++) {
    const g = p.gear[BODY[i]];
    if (g === null) continue;
    const { gives } = GEAR[g];
    sum += gives[what] ?? 0;
    if (gives.might && (what === 'ad' || what === 'ap')) sum += Math.round(gives.might * MIGHT[what] * usesOf(p, what) + 1e-9);
  }
  return sum;
}
/** How far a warden is about attack damage or ability power: all, half or not at all. */
function usesOf(p: Player, what: 'ad' | 'ap') {
  const c = wardenOf(p.warden).class;
  return c === 'Hybrid' ? 0.5 : (c === 'Magical') === (what === 'ap') ? 1 : 0;
}
/** What a trait does for a player's warden, or 0 without it. */
export function traitOf(p: Player, trait: Trait): number {
  for (let i = 0; i < BODY.length; i++) {
    const g = p.gear[BODY[i]];
    const n = g === null ? undefined : GEAR[g].traits[trait];
    if (n) return TRAITS[trait].n * n;
  }
  return 0;
}
/** The same for anyone at all. Only wardens have any. */
const traitIn = (s: GameState, u: Unit | Building, trait: Trait) => (!isBuilding(u) && u.kind === 'hero' ? traitOf(s.players[u.owner!], trait) : 0);
/** The most mana a player's warden can have. */
export const maxMana = (p: Player) => HERO.mana + wornOf(p, 'mana');
/** Seconds of standing still until they are home. */
export const recallOf = (p: Player) => RECALL_SECONDS - traitOf(p, 'Homeward');
/** How many times faster someone attacks. */
export const hasteOf = (s: GameState, u: Unit) => (1 + worn(s, u, 'haste') + power(u, 'frenzy')) * (1 - power(u, 'heavy'));
const worn = (s: GameState, u: Unit, what: keyof Gains) => (u.kind === 'hero' ? wornOf(s.players[u.owner!], what) : 0);
export const heroMaxHp = (p: Player) => wardenOf(p.warden).hp + wornOf(p, 'health');
export function damageOf(s: GameState, u: Unit): number {
  const boost = (u.buffs.power ? 0.3 : 0) + (u.buffs.ogre ? 0.3 : 0) + power(u, 'rage');
  return (statsOf(u).damage + addedTo(s, u)) * (1 + boost);
}
/** What the items of a warden add to each blow of theirs, or of the creatures they called. */
function addedTo(s: GameState, u: Unit): number {
  if (u.kind !== 'hero' && !isPet(u)) return 0;
  const p = s.players[u.owner!];
  const m = mightOf(p, u.kind === 'hero' ? u : undefined);
  const w = wardenOf(p.warden);
  if (u.kind === 'hero') return m.ad + m.ap * (w.spirit ?? 0) + power(u, 'flame');
  return worthOf(SLOTS.map((k) => w.abilities[k]).find((a) => a.summon?.kind === u.kind)?.scales?.pets, m);
}
/** Bonus attack damage and ability power. It comes from items, and from what is at work on their warden. */
export function mightOf(p: Player, hero?: Unit): Might {
  const [ad, ap] = [wornOf(p, 'ad') + (hero ? power(hero, 'primed') : 0), wornOf(p, 'ap')];
  return ad || ap ? { ad, ap } : NO_MIGHT;
}
export const armorOf = (p: Player, hero?: Unit) => (wardenOf(p.warden).armor ?? 0) + wornOf(p, 'armor') + (hero ? power(hero, 'bark') : 0);
export const resistOf = (p: Player) => (wardenOf(p.warden).resist ?? 0) + wornOf(p, 'resist');
/** The kind of damage someone's blows do. Soldiers and mercenaries do true damage, and towers and monsters physical. */
export function dealsOf(s: GameState, by: Unit | Building): DamageKind {
  if (isBuilding(by)) return 'physical';
  if (by.kind === 'hero' || isPet(by)) return wardenOf(s.players[by.owner!].warden).deals ?? 'physical';
  return isSoldier(by) ? 'true' : 'physical';
}
/** The share of a kind of damage that gets through someone's armor or magic resistance. Only wardens have any. */
export function through(s: GameState, u: Unit, kind: DamageKind, pierce = 0): number {
  if (u.kind !== 'hero' || kind === 'true') return 1;
  const p = s.players[u.owner!];
  return getsThrough((kind === 'physical' ? armorOf(p, u) : resistOf(p)) * (1 - pierce));
}
/** The share of incoming damage that gets through everything but armor and magic resistance. */
export function damageTaken(u: Unit): number {
  return (u.buffs.armor ? 0.75 : 1) * (1 - power(u, 'tough')) * (1 + power(u, 'weak'));
}
export function speedOf(s: GameState, u: Unit): number {
  if (has(u, 'root') || has(u, 'stun')) return 0;
  const speed = u.order.kind === 'march' && u.order.wave && u.target === null ? WAVE.pace : statsOf(u).speed;
  return speed * (1 + worn(s, u, 'speed')) * (u.buffs.haste ? 1.25 : 1) * (1 + power(u, 'speed')) * (1 - power(u, 'slow'));
}
const healingOf = (s: GameState, u: Unit) => HERO.regen + worn(s, u, 'heal') + (u.buffs.ogre ? 15 : 0);

// ---------------------------------------------------------------- commands

export function setOrder(u: Unit, order: Order) {
  u.order = order;
  u.path = [];
  u.repath = 0;
  u.goal = null;
  u.returning = false;
  u.working = false;
}

/** Why workers can't be sent to gather here, or null if they can. */
export const gatherProblem = (s: GameState, node: number): string | null =>
  isGuarded(s, node) ? 'Guards are too close. Clear them out first' : null;

/** Whether a point is in a team's fountain, which fills its whole corner. */
export const inFountain = (team: Team, p: Point) =>
  dist(p, FOUNTAINS[team]) < FOUNTAIN.reach;

/** The shop serves whoever is in their own fountain, and whoever waits to return to life there. */
export function atShop(s: GameState, player: number): boolean {
  const h = heroOf(s, player);
  return !isAlive(h) || inFountain(s.players[player].team, h);
}

/** Why a player can't buy one of these at all, or null. What it costs is another matter. */
export function buyProblem(s: GameState, player: number, item: ItemKind): string | null {
  const p = s.players[player];
  if (!atShop(s, player)) return 'Return to your fountain to buy from the shop';
  if (item === 'kit') return p.kits >= TOWER_KIT.stack ? `You can carry ${TOWER_KIT.stack} tower kits at most` : null;
  const { slot, from } = GEAR[item];
  const has = p.gear[slot];
  if (has === item) return 'You wear this already';
  if (nextFor(slot, has).includes(item)) return null;
  return from.length && !has ? `Start with ${GEAR[from[0]].from.length ? 'something simpler' : from.join(' or ')} first` : `Your ${has} can't become this. Sell it to start over`;
}

/** What someone wears has changed: their health and mana keep up with it. */
function dress(p: Player, hero: Unit) {
  const gain = heroMaxHp(p) - hero.maxHp;
  hero.maxHp += gain;
  if (isAlive(hero)) hero.hp = Math.min(hero.maxHp, Math.max(1, hero.hp + gain));
  p.mana = Math.min(maxMana(p), p.mana);
}

/** Whoever falls gets nothing more out of what they drank. It still fills up again. */
function spill(p: Player) {
  for (let i = 0; i < POTIONS.length; i++) p.potions[i] = Math.min(p.potions[i], POTIONS[i].refill - POTIONS[i].seconds);
}

/** Whether a potion is at work. */
export const drinking = (p: Player, i: number) => p.potions[i] > POTIONS[i].refill - POTIONS[i].seconds;

/** Why a player can't use a tower kit on this building now, or null. */
export function kitProblem(s: GameState, player: number, b: Building | undefined): string | null {
  const hero = heroOf(s, player);
  if (!b || !takesKits(b.kind) || b.team !== hero.team) return "Tower kits only work on your team's towers";
  if (b.built < 1) return 'Wait until the tower is finished';
  if (b.level >= TOWER_KIT.most) return `This tower already has ${TOWER_KIT.most} kits`;
  if (!isAlive(hero)) return 'You have to return to life first';
  if (dist(hero, b) - radiusOf(b) > TOWER_KIT.reach) return 'Walk up to the tower first';
  return null;
}

/** Why a building can't go here, or null if it can. */
export function placementProblem(s: GameState, team: Team, kind: BuildingKind, at: Point): string | null {
  const r = BUILDINGS[kind].radius;
  const spot = circleAt(at);
  if (!spot || (spot.large && kind !== 'tower')) return kind === 'tower' ? 'Towers go in the stone circles' : 'Buildings go in the small stone circles';
  if (nearerTeam(spot) !== team) return 'Build on your own half of the map';
  if (s.buildings.some((b) => dist(b, spot) < r + radiusOf(b) + BUILD_GAP)) return 'That circle is taken';
  return null;
}

function apply(s: GameState, c: Command) {
  const p = s.players[c.player];
  if (!p) return;
  const refuse = (reason: string) => { s.events.push({ type: 'refused', player: p.id, reason }); };
  const pay = (price: Stock) => {
    if (spend(s, p.id, price)) return true;
    refuse(shortOf(s, p, price));
    return false;
  };
  const mine = (id: number) => {
    const b = buildingById(s, id);
    return b && b.owner === p.id && b.built >= 1 ? b : null;
  };
  /** A captured camp serves everyone on the team. */
  const held = (id: number, kind: BuildingKind) => {
    const b = buildingById(s, id);
    return b && b.kind === kind && b.team === p.team ? b : null;
  };
  /** The living workers of this player among some units, each once. */
  const crewOf = (ids: number[]) => workersOf(s, p.id).filter((w) => isAlive(w) && ids.includes(w.id));
  const isLane = (l: unknown): l is Lane => l === 'top' || l === 'bottom';
  const hero = heroOf(s, p.id);

  switch (c.type) {
    case 'trainWorker':
      if (workersOf(s, p.id).length + p.training.length >= WORKER.max) refuse(`You can have ${WORKER.max} workers at most`);
      else if (pay(WORKER.cost)) p.training.push(WORKER.trainSeconds);
      return;
    case 'assignWorker': {
      if (!RESOURCES.includes(c.job)) return;
      const crew = workersOf(s, p.id);
      const others = crew.filter((w) => w.job !== c.job);
      if (!others.length) return;
      // Take from the busiest other job, and prefer someone the player hasn't placed, with empty hands.
      const hands = (w: Unit) => crew.filter((m) => m.job === w.job).length;
      others.sort((a, b) => hands(b) - hands(a) || Number(!!a.post) - Number(!!b.post) || Number(!!a.carry) - Number(!!b.carry) || a.id - b.id);
      others[0].job = c.job;
      others[0].post = null;
      if (others[0].order.kind !== 'build') setOrder(others[0], { kind: 'idle' });
      return;
    }
    case 'sendWorkers': {
      if (!Number.isFinite(c.x) || !Number.isFinite(c.z)) return;
      const crew = crewOf(c.workers);
      crew.forEach((w, i) => {
        // Side by side, or a group would end up looking like one worker.
        const a = (i / crew.length) * Math.PI * 2;
        const beside = { x: c.x + Math.cos(a) * 1.6, z: c.z + Math.sin(a) * 1.6 };
        if (isIdle(s, w)) w.job = null;
        const at = crew.length === 1 || isBlocked(beside) ? { x: c.x, z: c.z } : beside;
        setOrder(w, { kind: 'move', ...at });
        w.path = findPath(w, at);
        w.post = at;
      });
      sendBuilders(s, crew);
      return;
    }
    case 'workersGather': {
      const spot = NODES[c.node];
      if (!spot) return;
      const problem = gatherProblem(s, c.node);
      if (problem) return refuse(problem);
      const crew = crewOf(c.workers);
      for (const w of crew) {
        setOrder(w, { kind: 'gather', node: c.node });
        w.job = spot.res;
        w.post = { x: spot.x, z: spot.z };
      }
      sendBuilders(s, crew);
      return;
    }
    case 'build': {
      if (!(BUILDABLE as readonly string[]).includes(c.kind) || !Number.isFinite(c.x) || !Number.isFinite(c.z)) return;
      const problem = placementProblem(s, p.team, c.kind, c);
      if (problem) return refuse(problem);
      if (!pay(BUILDINGS[c.kind].cost)) return;
      const lane = isLane(c.lane) ? c.lane : c.x + c.z < 0 ? 'top' : 'bottom';
      addBuilding(s, c.kind, p.team, p.id, circleAt(c)!, lane);
      return;
    }
    case 'train': {
      const b = mine(c.building);
      if (b) train(s, p, b, c.unit, refuse);
      return;
    }
    case 'improve': {
      const b = mine(c.building);
      const price = b && levelCost(b);
      if (b && price && pay(price)) b.level++;
      return;
    }
    case 'hold': { p.hold = c.on; return; }
    case 'repeat': {
      const b = mine(c.building);
      if (b && (c.unit === null || canTrain(b, c.unit))) b.repeat = c.unit;
      return;
    }
    case 'setLane': {
      const b = mine(c.building) ?? held(c.building, 'mercs');
      if (!b || !isLane(c.lane)) return;
      b.lane = c.lane;
      // Whoever still waits goes the new way too.
      for (const r of p.ready) if (r.from === b.id) r.lane = c.lane;
      return;
    }
    case 'hire': {
      const b = held(c.building, 'mercs');
      if (!b || !(p.mercs as readonly string[]).includes(c.unit)) return;
      const cost = c.now ? rushCost(c.unit) : SOLDIERS[c.unit].cost;
      if (b.charges < 1) refuse(`Nobody left to hire here. ${HIRES.charges} new bands arrive in ${Math.ceil(b.cooldown)} seconds`);
      else if (pay(cost)) {
        if (b.charges === HIRES.charges) b.cooldown = HIRES.seconds;
        b.charges--;
        if (!c.now) p.ready.push({ unit: c.unit, count: SOLDIERS[c.unit].squad, from: b.id, lane: b.lane });
        else for (const u of deploy(s, b, c.unit, p.id)) setOrder(u, { kind: 'march', lane: b.lane, next: firstStop(b, b.lane, p.team), wave: false });
      }
      return;
    }
    case 'raid': {
      const b = held(c.building, 'raiders');
      const target = buildingById(s, c.target);
      if (!b || !target) return;
      if (!canRaid(target, p.team)) refuse('Raiders only attack camps the enemy has captured');
      else if (b.cooldown > 0) refuse(`The next raiding party is ready in ${Math.ceil(b.cooldown)} seconds`);
      else {
        b.cooldown = RAID_WAIT;
        for (const u of deploy(s, b, 'raider', p.id)) setOrder(u, { kind: 'raid', target: target.id, home: b.id });
      }
      return;
    }
    case 'drink': {
      if (!POTIONS[c.potion]) return;
      const { kind, name, refill } = POTIONS[c.potion];
      if (!isAlive(hero)) return refuse('You have to return to life first');
      if (p.potions[c.potion] > 0) return refuse(`The ${name.toLowerCase()} fills up again in ${Math.ceil(p.potions[c.potion])} seconds`);
      if (kind === 'health' ? hero.hp >= hero.maxHp : p.mana >= maxMana(p)) return refuse(`Your ${kind} is full`);
      p.potions[c.potion] = refill;
      s.events.push({ type: 'drank', player: p.id, potion: c.potion });
      return;
    }
    case 'use': {
      if (!p.kits) return;
      const b = buildingById(s, c.target);
      const problem = kitProblem(s, p.id, b);
      if (problem) return refuse(problem);
      const before = maxHpOf(b!);
      b!.level++;
      b!.hp += maxHpOf(b!) - before;
      p.kits--;
      s.events.push({ type: 'fitted', player: p.id, id: b!.id, level: b!.level, x: b!.x, z: b!.z });
      return;
    }
    case 'buy': {
      if (!ITEM_KINDS.includes(c.item)) return;
      const problem = buyProblem(s, p.id, c.item);
      if (problem) return refuse(problem);
      if (c.item === 'kit') {
        if (s.gems[p.team] < TOWER_KIT.gems) return refuse('Not enough gems. The boss at the center drops them');
        s.gems[p.team] -= TOWER_KIT.gems;
        p.kits++;
      } else {
        if (!pay({ food: 0, wood: 0, gold: GEAR[c.item].price })) return;
        p.gear[GEAR[c.item].slot] = c.item;
        dress(p, hero);
      }
      s.events.push({ type: 'bought', player: p.id, item: c.item });
      return;
    }
    case 'sell': {
      const old = BODY.includes(c.slot) ? p.gear[c.slot] : null;
      if (!old) return;
      if (!atShop(s, p.id)) return refuse('Return to your fountain to sell');
      const back = worthBack(old);
      s.stock[p.team].gold += back;
      p.spent.gold -= back;
      p.gear[c.slot] = null;
      dress(p, hero);
      s.events.push({ type: 'sold', player: p.id, item: old, back });
      return;
    }
    case 'learn': {
      if (!SLOTS.includes(c.spell)) return;
      const problem = learnProblem(p, c.spell);
      if (problem) return refuse(problem);
      p.points--;
      p.spells[c.spell]++;
      return;
    }
  }

  if (c.type === 'auto') { p.auto = c.on; return; }
  if (!isAlive(hero)) return;
  if (c.type === 'recall') {
    if (hero.recall > 0) return;
    if (p.busy) return refuse(stillBusy(p));
    setOrder(hero, { kind: 'idle' });
    hero.recall = recallOf(p);
    return;
  }
  hero.recall = 0; // any other order breaks it off
  switch (c.type) {
    case 'cast':
      if (SLOTS.includes(c.spell) && Number.isFinite(c.x) && Number.isFinite(c.z)) cast(s, p, hero, c.spell, c, refuse);
      return;
    case 'stop':
      setOrder(hero, { kind: 'idle' });
      return;
    case 'move': {
      if (!Number.isFinite(c.x) || !Number.isFinite(c.z)) return;
      setOrder(hero, { kind: 'move', x: c.x, z: c.z });
      hero.path = findPath(hero, c);
      return;
    }
    case 'attack': {
      const t = targetById(s, c.target);
      // Buildings don't move, so one seen before can be attacked again through the fog.
      if (!t || !isAlive(t) || t.team === hero.team || isUnclaimed(t) || !(isBuilding(t) || canSee(s, hero.team, t))) return;
      if (!reaches(s, hero, t)) return refuse(flakProblem(hero));
      setOrder(hero, { kind: 'attack', target: t.id });
      return;
    }
    case 'gather':
      if (NODES[c.node]) setOrder(hero, { kind: 'gather', node: c.node });
      return;
  }
}

// ---------------------------------------------------------------- levels and spells

/** Why a player can't raise a spell now, or null if they can. */
export function learnProblem(p: Player, spell: Slot): string | null {
  const rank = p.spells[spell];
  if (p.points <= 0) return 'No spell points left. Reach the next level first';
  if (rank >= SPELL_RANKS) return 'Already at the highest rank';
  if (spell === 'r' && p.level < ULTIMATE_LEVELS[rank]) return `Needs level ${ULTIMATE_LEVELS[rank]}`;
  return null;
}

function gainXp(s: GameState, p: Player, amount: number) {
  if (p.level >= LEVEL_MAX) return;
  p.xp += amount * (1 + traitOf(p, 'Insight'));
  while (p.level < LEVEL_MAX && p.xp >= xpToNext(p.level)) {
    p.xp -= xpToNext(p.level);
    p.level++;
    p.points++;
    s.events.push({ type: 'level', player: p.id, level: p.level });
  }
  if (p.level >= LEVEL_MAX) p.xp = 0;
}

/** Dashes pass through units but stop at walls. Only a leap goes over them. */
function runDash(s: GameState, u: Unit) {
  const d = u.dash!;
  const leap = leapOf(s, u);
  if (leap && leap.off > 1e-9) return;
  if (leap) trackPrey(s, u, d);
  let go = Math.min(d.left, d.speed * DT);
  d.left -= go;
  while (go > 0) {
    const n = Math.min(go, 0.4);
    const at = { x: u.x + d.x * n, z: u.z + d.z * n };
    if (!leap && (isBlocked(at) || atWall(s, u, at))) { d.left = 0; break; }
    u.x = at.x;
    u.z = at.z;
    go -= n;
    if (rammed(s, u, d)) { d.left = 0; break; }
  }
  if (d.left > 1e-6 || (leap && leap.down > 1e-9)) return;
  u.dash = null;
  // Old paths start from the wrong place now.
  u.path = u.order.kind === 'move' ? findPath(u, u.order) : [];
  u.goal = null;
  u.repath = 0;
  if (d.land) landDash(s, u, d.land.slot, d.land.rank);
}

/** Wizard towers reach their own surroundings, and those at the gates also the ground around their keep. They aim at whoever has the most company, and the spell lands a moment later. */
function castMeteor(s: GameState, b: Building) {
  const { team } = b;
  if (team === 'neutral') return;
  const foes = s.units.filter((u) => u.team === enemyOf(team) && isAlive(u) && canSee(s, team, u)
    && (dist(u, b) - radiusOf(u) < BUILDINGS[b.kind].range || (b.claim === null && dist(u, BASES[team]) < METEOR.keepRange)));
  let best: Unit | undefined;
  let most = 0;
  for (const u of foes) {
    const n = foes.filter((o) => dist(o, u) < METEOR.radius).length + (u.kind === 'hero' ? 1.5 : 0);
    if (n > most) { best = u; most = n; }
  }
  if (!best) return;
  b.cooldown = BUILDINGS[b.kind].attackEvery;
  s.meteors.push({ id: s.nextId++, x: best.x, z: best.z, team, by: b.id, left: METEOR.delay });
}

function dropMeteors(s: GameState) {
  s.meteors = s.meteors.filter((m) => {
    const by = buildingById(s, m.by);
    if (by?.team !== m.team) return false; // the wizard fell first
    m.left -= DT;
    if (m.left > 0) return true;
    s.events.push({ type: 'meteor', x: m.x, z: m.z });
    for (const u of s.units) {
      if (u.team !== enemyOf(m.team) || !isAlive(u) || dist(u, m) - radiusOf(u) * 0.5 > METEOR.radius) continue;
      blow(by, u, u.kind === 'hero' ? u.maxHp * METEOR.heroShare * kitDamage(by) * (1 - traitIn(s, u, 'Breacher')) * (1 - traitIn(s, u, 'Guard')) : Infinity);
    }
    return false;
  });
}

const canTrain = (b: Building, unit: SoldierKind) => (BUILDINGS[b.kind].trains as SoldierKind[]).includes(unit);

function train(s: GameState, p: Player, b: Building, unit: SoldierKind, refuse: (why: string) => void) {
  if (!canTrain(b, unit)) return;
  if (b.queue.length >= QUEUE_MAX) refuse('The queue is full');
  else if (armySize(s, p.id) + squadOf(b, unit) > armyMax(s, p.id)) refuse(`No room for ${squadOf(b, unit)} more. Your army holds ${armyMax(s, p.id)}`);
  else if (!spend(s, p.id, SOLDIERS[unit].cost)) refuse(shortOf(s, p, SOLDIERS[unit].cost));
  else b.queue.push({ unit, left: SOLDIERS[unit].trainSeconds });
}

// ---------------------------------------------------------------- one tick

export function step(s: GameState, commands: Command[] = []) {
  s.events = [];
  if (s.winner) return;
  s.tick++;
  lookAround(s);
  for (const c of commands) apply(s, c);

  for (const p of s.players) {
    if (!p.training.length) continue;
    p.training[0] -= DT;
    if (p.training[0] <= 0) {
      p.training.shift();
      addWorker(s, p);
    }
  }
  for (const p of s.players) {
    for (const k of SLOTS) p.cooldowns[k] = Math.max(0, p.cooldowns[k] - DT);
    // A potion that fills up faster still works for just as long.
    for (let i = 0; i < p.potions.length; i++) p.potions[i] = Math.max(0, p.potions[i] - DT * (drinking(p, i) ? 1 : 1 + traitOf(p, 'Alchemy')));
    for (const k of Object.keys(p.rests) as Rest[]) p.rests[k] = Math.max(0, p.rests[k] - DT);
    p.calm = Math.min(CALM, p.calm + DT);
    if (p.busy) runBites(s, p);
    if (p.busy && (p.busy.left -= DT) <= 1e-9) p.busy = null;
    const h = heroOf(s, p.id);
    if (!isAlive(h)) { p.busy = p.next = h.swing = null; spill(p); continue; }
    const share = inFountain(p.team, h) ? FOUNTAIN.heal * maxMana(p) : 0;
    p.mana = Math.min(maxMana(p), p.mana + (HERO.manaRegen + wornOf(p, 'flow') + share) * DT);
    runTraits(p, h);
    for (let i = 0; i < POTIONS.length; i++) {
      if (!drinking(p, i)) continue;
      const { kind, share: part, seconds } = POTIONS[i];
      if (kind === 'health') mend(h, (h.maxHp * part * DT) / seconds);
      else p.mana = Math.min(maxMana(p), p.mana + (maxMana(p) * part * DT) / seconds);
    }
  }
  sendBuilders(s);
  for (const b of s.buildings) if (b.claim !== null) runClaim(s, b);
  for (const b of s.buildings) if (isAlive(b) && b.built >= 1) runBuilding(s, b);
  if (isWave(s)) for (const team of ['good', 'evil'] as const) for (const lane of ['top', 'bottom'] as const) sendWave(s, team, lane);

  for (const u of s.units) {
    if (u.respawn > 0) {
      u.respawn -= DT;
      if (u.respawn <= 0) revive(s, u);
    }
    if (!isAlive(u)) continue;
    runFx(u);
    if (!isAlive(u)) continue;
    u.cooldown = Math.max(0, u.cooldown - DT * hasteOf(s, u));
    u.repath = Math.max(0, u.repath - DT);
    u.revealed = Math.max(0, u.revealed - DT);
    u.working = false;
    for (const k of Object.keys(u.buffs) as BuffKind[]) {
      u.buffs[k]! -= DT;
      if (u.buffs[k]! <= 0) delete u.buffs[k];
    }
    if (u.swing) runSwing(s, u);
    if (u.dash) runDash(s, u);
    else if (has(u, 'stun') || isWindingUp(s, u) || isCasting(s, u)) u.recall = 0;
    else if (isSwinging(u)) { /* nothing gets them out of it */ }
    else if (isMonster(u)) thinkMonster(s, u);
    else if (isPet(u)) thinkPet(s, u);
    else if (u.kind === 'worker') thinkWorker(s, u);
    else if (u.recall > 0) runRecall(s, u);
    else if (u.kind === 'hero') thinkHero(s, u);
    else { runAura(s, u); thinkSoldier(s, u); }
    if (u.kind === 'hero') mend(u, healingOf(s, u) * DT);
    if (u.team !== 'neutral' && inFountain(u.team, u)) {
      u.hp = Math.min(u.maxHp, u.hp + u.maxHp * FOUNTAIN.heal * DT);
    }
  }
  runShots(s);
  runZones(s);
  dropMeteors(s);
  landBlows(s);
  separate(s);
  for (const u of s.units) if (isAlive(u)) keepOutOfBuildings(s, u);
  keepOffWalls(s);
  s.units = s.units.filter((u) => isAlive(u) || u.kind === 'hero');
  s.buildings = s.buildings.filter(isAlive);

  const guarded = new Set(s.units.map((u) => u.camp));
  s.camps.forEach((c, i) => {
    if (guarded.has(i)) return;
    if (CAMPS[i].kind === 'boss') {
      if (s.tick % (BOSS_CAMP.every * TICK_RATE) === 0) fillCamp(s, i);
      return;
    }
    const post = CAMPS[i].outpost;
    const b = post && post !== 'guardhouse' ? s.buildings.find((o) => o.camp === i) : undefined;
    if (b && b.team !== 'neutral') return; // no guards come back while someone holds it
    if (c.respawn <= 0) { c.respawn = CAMP_RESPAWN; c.cleared = !!b; }
    if (b?.claim) return; // nor in the middle of a capture
    c.respawn -= DT;
    if (c.respawn <= 0) { c.respawn = 0; c.cleared = false; fillCamp(s, i); }
  });
}

function toFountain(s: GameState, u: Unit) {
  const p = s.players[u.owner!];
  const at = fountainPoint(p.team, s.players.filter((q) => q.team === p.team && q.id < p.id).length);
  u.x = at.x;
  u.z = at.z;
  setOrder(u, { kind: 'idle' });
}

function revive(s: GameState, u: Unit) {
  toFountain(s, u);
  u.hp = u.maxHp;
  u.respawn = 0;
  s.players[u.owner!].mana = maxMana(s.players[u.owner!]);
}

/** Standing still to be sent home. Orders and damage break it off. */
function runRecall(s: GameState, u: Unit) {
  u.recall -= DT;
  if (u.recall > 0) return;
  u.recall = 0;
  toFountain(s, u);
  s.events.push({ type: 'recalled', player: u.owner! });
}

// ---------------------------------------------------------------- buildings

/** Every unfinished building gets its owner's nearest free worker. Those who were just told to do something else are left out. */
function sendBuilders(s: GameState, except: Unit[] = []) {
  for (const b of s.buildings) {
    if (b.built >= 1 || b.owner === null) continue;
    if (s.units.some((u) => u.order.kind === 'build' && u.order.building === b.id)) continue;
    const free = workersOf(s, b.owner).filter((w) => w.order.kind !== 'build' && w.order.kind !== 'move' && !except.includes(w));
    if (!free.length) continue;
    const nearest = free.reduce((a, c) => (dist(c, b) < dist(a, b) ? c : a));
    setOrder(nearest, { kind: 'build', building: b.id });
  }
}

/** How close to stand and for how long, or null for what isn't won by standing there. */
export const claimOf = (kind: BuildingKind) => (kind === 'wizard' ? CLAIM : kind === 'mercs' || kind === 'raiders' || kind === 'supplies' ? CAPTURE : null);

/** Heroes in the circle of an unclaimed tower or a cleared camp win it over, unless both teams are there. Left alone, it forgets. */
function runClaim(s: GameState, b: Building) {
  const rule = claimOf(b.kind);
  if (b.team !== 'neutral' || !rule || (b.camp !== null && !s.camps[b.camp].cleared)) return;
  const here = (team: Team) => s.units.some((u) => u.kind === 'hero' && u.team === team && isAlive(u) && dist(u, b) < rule.range);
  const [good, evil] = [here('good'), here('evil')];
  if (good && evil) return;
  const step = DT / rule.seconds;
  const claim = b.claim!;
  b.claim = good ? Math.min(1, claim + step) : evil ? Math.max(-1, claim - step) : Math.sign(claim) * Math.max(0, Math.abs(claim) - step);
  if (Math.abs(b.claim) > 1 - 1e-9) passOn(s, b, b.claim > 0 ? 'good' : 'evil');
}

/** A halfway tower or an outpost changes hands. It is never destroyed, only won and lost. */
function passOn(s: GameState, b: Building, team: Building['team']) {
  s.events.push({ type: 'claimed', kind: b.kind, team, from: b.team, x: b.x, z: b.z });
  b.team = team;
  b.claim = team === 'good' ? 1 : team === 'evil' ? -1 : 0;
  b.level = 0; // kits don't survive the fall
  b.hp = BUILDINGS[b.kind].hp;
  // Who is left for hire stays with the camp, so losing and retaking it brings nobody back sooner.
  if (b.kind !== 'mercs') b.cooldown = b.kind === 'guardhouse' ? FORT_GOLD.seconds : 0;
  if (b.camp === null) return;
  s.camps[b.camp] = { respawn: b.kind === 'guardhouse' || team !== 'neutral' ? 0 : b.kind === 'supplies' ? SUPPLIES_RETURN : GUARDS_RETURN, cleared: false };
  const { holds } = CAMPS[b.camp];
  if (holds && team !== 'neutral') payTeam(s, team, holds, SUPPLIES[holds], b);
  if (b.kind !== 'guardhouse') return;
  // The old garrison leaves, and archers of the new owner take the walls.
  for (const u of s.units) if (u.camp === b.camp) u.hp = 0;
  fillCamp(s, b.camp);
}

/** Whether a team's raiders may go for this. */
export const canRaid = (b: Building, team: Team) => (b.kind === 'mercs' || b.kind === 'raiders' || b.kind === 'supplies') && b.team === enemyOf(team);

/** Pays the whole team, and it counts as gathered by everyone on it in equal parts. */
function payTeam(s: GameState, team: Team, res: Resource, amount: number, at: Point) {
  const crew = s.players.filter((p) => p.team === team);
  if (!crew.length) return;
  s.stock[team][res] += amount;
  for (const p of crew) p.gathered[res] += amount / crew.length;
  s.events.push({ type: 'deliver', team, player: crew[0].id, res, amount, x: at.x, z: at.z });
}

function runBuilding(s: GameState, b: Building) {
  const st = BUILDINGS[b.kind];
  b.cooldown = Math.max(0, b.cooldown - DT);
  if (b.kind === 'mercs' && b.cooldown <= 0) b.charges = HIRES.charges;
  if (b.kind === 'wizard' && b.cooldown <= 0) castMeteor(s, b);
  if (b.kind === 'guardhouse') {
    if (b.team !== 'neutral') { 
      if (b.cooldown <= 0) {
        b.cooldown = FORT_GOLD.seconds;
        payTeam(s, b.team, 'gold', FORT_GOLD.amount, CAMPS[b.camp!]);
      }
    }
    // Its garrison mends it once whoever attacked has gone.
    else if (b.hp < st.hp && !s.units.some((u) => u.team !== 'neutral' && isAlive(u) && dist(u, b) < 30)) b.hp = Math.min(st.hp, b.hp + st.hp * 0.05 * DT);
  }
  if (st.damage && b.cooldown <= 0) {
    const t = nearestEnemy(s, b, st.range, (o) => !isBuilding(o));
    if (t) {
      b.cooldown = st.attackEvery;
      strike(s, b, t, st.damage * (takesKits(b.kind) ? kitDamage(b) : 1) * counter(b.kind, t.kind), true);
    }
  }
  if (b.owner === null || b.team === 'neutral') return;
  const p = s.players[b.owner];
  if (b.repeat && !b.queue.length) train(s, p, b, b.repeat, () => {});
  if (!b.queue.length) return;
  b.queue[0].left -= DT;
  if (b.queue[0].left > 0) return;
  const { unit } = b.queue.shift()!;
  p.ready.push({ unit, count: squadOf(b, unit), from: b.id, lane: b.lane });
}

/** Everyone on a team who waits for this lane sets out from the keep in rows, those who fight up close in front. */
function sendWave(s: GameState, team: Team, lane: Lane) {
  const all: Array<{ unit: SoldierKind; owner: number }> = [];
  for (const p of s.players) {
    if (p.team !== team || p.hold) continue;
    for (const r of p.ready) if (r.lane === lane) for (let i = 0; i < r.count; i++) all.push({ unit: r.unit, owner: p.id });
    p.ready = p.ready.filter((r) => r.lane !== lane);
  }
  if (!all.length) return;
  const row = (k: SoldierKind) => (KNACKS[k]?.razes ? Infinity : SOLDIERS[k].range > 5 ? 1 : 0);
  all.sort((a, b) => row(a.unit) - row(b.unit));
  const base = BASES[team];
  const next = firstStop(base, lane, team);
  const toward = LANES[lane][next];
  const d = dist(base, toward);
  const [ahead, aside] = [(toward.x - base.x) / d, (toward.z - base.z) / d];
  const gap = 2.4;
  const rows = Math.ceil(all.length / WAVE.wide);
  all.forEach(({ unit, owner }, i) => {
    const far = BUILDINGS.keep.radius + 3 + (rows - 1 - Math.floor(i / WAVE.wide)) * gap;
    const side = ((i % WAVE.wide) - (WAVE.wide - 1) / 2) * gap;
    const at = nearestFree({ x: base.x + ahead * far - aside * side, z: base.z + aside * far + ahead * side });
    setOrder(addUnit(s, unit, team, owner, at), { kind: 'march', lane, next, wave: true });
  });
}

/** A band steps out of a camp, on the side of its lane. */
function deploy(s: GameState, b: Building, unit: SoldierKind, owner: number): Unit[] {
  const { team } = s.players[owner];
  const toward = LANES[b.lane][firstStop(b, b.lane, team)];
  const d = Math.max(1, dist(b, toward));
  const out = BUILDINGS[b.kind].radius + 2;
  const [ahead, aside] = [(toward.x - b.x) / d, (toward.z - b.z) / d];
  const { squad, radius } = SOLDIERS[unit];
  // Two by two, the front pair first, so nobody appears on top of anyone.
  return Array.from({ length: squad }, (_, i) => {
    const far = out + Math.floor((squad - 1 - i) / 2) * radius * 2.4;
    const side = squad === 1 ? 0 : (i % 2 ? 1.2 : -1.2) * radius;
    const at = nearestFree({ x: b.x + ahead * far - aside * side, z: b.z + aside * far + ahead * side });
    return addUnit(s, unit, team, owner, at);
  });
}

/** The lane point to head for first: the next one towards the enemy from here. */
function firstStop(from: Point, lane: Lane, team: Team): number {
  const points = LANES[lane];
  let near = 0;
  points.forEach((p, i) => { if (dist(p, from) < dist(points[near], from)) near = i; });
  const on = team === 'good' ? 1 : -1;
  // The ends of a lane are the keeps. Nobody sets out for the middle of their own.
  near = team === 'good' ? Math.max(1, near) : Math.min(points.length - 2, near);
  const next = Math.max(0, Math.min(points.length - 1, near + on));
  // Skip the nearest point only when it is behind us.
  return dist(from, points[next]) < dist(points[near], points[next]) ? next : near;
}

const SHOPS = [shopOf('good'), shopOf('evil')];
/** Slide units around buildings. Building spots always leave room to pass. */
/** No building is wider than this from its middle. */
const BROADEST = Math.max(...Object.values(BUILDINGS).map((b) => b.radius));
function keepOutOfBuildings(s: GameState, u: Unit) {
  if (isFlying(u)) return;
  const wide = statsOf(u).radius * 0.8;
  const stay = (b: Point, radius: number) => {
    const need = radius + wide;
    const d = dist(u, b);
    if (d >= need) return;
    const nx = d > 1e-3 ? (u.x - b.x) / d : 1;
    const nz = d > 1e-3 ? (u.z - b.z) / d : 0;
    // A small sideways nudge, so nobody gets stuck walking straight at it.
    const side = u.id % 2 ? 0.12 : -0.12;
    const at = { x: b.x + (nx - nz * side) * need, z: b.z + (nz + nx * side) * need };
    if (!isBlocked(at)) { u.x = at.x; u.z = at.z; }
    // A stop that is inside the building can never be reached, so drop it.
    while (u.path.length > 0 && dist(u.path[0], b) < need) u.path.shift();
  };
  // Path finding already goes around the keeps.
  const { buildings } = s;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (Math.abs(u.x - b.x) >= BROADEST + wide || Math.abs(u.z - b.z) >= BROADEST + wide || b.kind === 'keep') continue;
    stay(b, BUILDINGS[b.kind].radius);
  }
  if (u.kind === 'hero') for (const at of SHOPS) stay(at, SHOP_RADIUS);
}

// ---------------------------------------------------------------- moving and fighting

export function face(u: Unit, p: Point) {
  if (p.x !== u.x || p.z !== u.z) u.facing = Math.atan2(p.x - u.x, p.z - u.z);
}

function walk(s: GameState, u: Unit) {
  let left = speedOf(s, u) * DT;
  while (left > 0 && u.path.length) {
    const round = isFlying(u) ? null : aroundWalls(s, u, u.path[0]);
    let next = round ?? u.path[0];
    const met = inTheWay(s, u, next);
    if (met && !round && met.gap < 0.5 && isTaken(s, u, next)) {
      // Someone stands right where they were going. Whoever is after something goes on towards it.
      // Otherwise that is near enough at the end of the way, and a corner can be left out.
      const after = u.path[1] ?? (u.order.kind === 'move' ? null : u.goal);
      if (!after || dist(after, next) < 1e-6) { u.path = []; return; }
      next = after;
      return sidestep(s, u, next, inTheWay(s, u, next), left);
    }
    if (met) return sidestep(s, u, next, met, left);
    const d = dist(u, next);
    face(u, next);
    if (d <= left) {
      u.x = next.x;
      u.z = next.z;
      if (!round) u.path.shift();
      else if (d < 1e-6) break;
      left -= d;
    } else {
      u.x += ((next.x - u.x) / d) * left;
      u.z += ((next.z - u.z) / d) * left;
      left = 0;
    }
  }
}

const TURNS = [0, 0.3, -0.3, 0.7, -0.7, 1.2, -1.2, 1.7, -1.7];

/** One step past the enemies in the way, or right up to them if there is no way past. */
function sidestep(s: GameState, u: Unit, to: Point, met: InTheWay | null, left: number) {
  // Lane soldiers don't look for a way round: they fight whoever stops them. Only those with a prey of their own go past if they can.
  if (met && isSoldier(u) && u.order.kind === 'march' && met.by.team !== 'neutral' && reaches(s, u, met.by)) {
    const { razes, hunts } = KNACKS[u.kind] ?? {};
    if (!razes && (!hunts || !met.turn) && met.gap < statsOf(u).range && u.target !== met.by.id) {
      u.target = met.by.id;
      u.path = [];
      u.goal = null;
      u.repath = 0;
      return;
    }
  }
  const d = dist(u, to);
  const way = met?.turn ?? { x: (to.x - u.x) / d, z: (to.z - u.z) / d };
  const go = met && !met.turn ? Math.min(left, met.gap) : Math.min(left, met ? left : d);
  // Where even that is tight, whichever way leads out most directly.
  for (const turn of go > 0.01 ? TURNS : []) {
    const [c, n] = [Math.cos(turn), Math.sin(turn)];
    const at = { x: u.x + (way.x * c - way.z * n) * go, z: u.z + (way.z * c + way.x * n) * go };
    if ((!isFlying(u) && isBlocked(at) && !isBlocked(u)) || pressesInto(s, u, at)) continue;
    face(u, at);
    u.x = at.x;
    u.z = at.z;
    break;
  }
  // They are off their old way now, so look for a new one from here.
  if (u.repath > 0 || isFlying(u)) return;
  u.path = findPath(u, u.path[u.path.length - 1]);
  u.repath = 0.5;
}

/** Walk until within `reach` of a point. True once there. */
export function approach(s: GameState, u: Unit, goal: Point, reach: number): boolean {
  if (dist(u, goal) <= reach) {
    u.path = [];
    return true;
  }
  // Only look again when the target has moved, because long paths are costly to find.
  const moved = !u.goal || dist(u.goal, goal) > 0.5;
  if ((!u.path.length || moved) && u.repath <= 0) {
    // A little inside the reach, so arriving always counts as arrived.
    u.path = isFlying(u) ? [{ x: goal.x, z: goal.z }] : findPath(u, goal, reach * 0.95);
    u.goal = { x: goal.x, z: goal.z };
    u.repath = 0.5;
  }
  walk(s, u);
  return false;
}

/** Seconds from the blow someone has just struck to their next. */
export const pauseOf = (u: Unit) => statsOf(u).attackEvery * (u.warden && wardenOf(u.warden).loads ? (u.fired ? 0.5 : 1.5) : 1);

export function fight(s: GameState, u: Unit, target: Unit | Building) {
  const st = statsOf(u);
  if (!approach(s, u, target, st.range + st.radius + radiusOf(target))) return;
  face(u, target);
  if (RULES.swings && u.warden) {
    // The blow lands as soon as the wait since the last one is over.
    if (!u.swing && !s.players[u.owner!].busy && u.cooldown <= swingOf(u).before + 1e-9) u.swing = { target: target.id, left: swingOf(u).before, struck: false };
    return;
  }
  if (u.cooldown > 0) return;
  land(s, u, target);
}

/** Seconds from the start of someone's attack to the blow, and from there to its end. */
export function swingOf(u: Unit) {
  const { attackEvery } = statsOf(u);
  const share = wardenOf(u.warden!).loads ? SWING_TWICE : SWING;
  return { before: attackEvery * share.before, after: attackEvery * share.after };
}

/** Whether their attack is something that flies, so that they needn't wait for it. */
export const shoots = (id: WardenId) => fromAfar(id) && !wardenOf(id).drains;

/** Whether an attack holds them where they are. */
export const isSwinging = (u: Unit) => !!u.swing && !(u.swing.struck && shoots(u.warden!));

/** An attack once begun goes on whatever they are told. Only being stunned or thrown about breaks it off. */
function runSwing(s: GameState, u: Unit) {
  const w = u.swing!;
  const p = s.players[u.owner!];
  if (u.dash || has(u, 'stun')) { u.swing = p.next = null; return; }
  const t = targetById(s, w.target);
  const there = t && isAlive(t) && !isUnclaimed(t) ? t : null;
  if (there && !w.struck) face(u, there);
  w.left -= DT * hasteOf(s, u);
  if (w.left > 1e-9) return;
  if (!w.struck) {
    // Whoever has fallen or jumped away in the meantime is missed. A few steps don't save them.
    if (there && dist(u, there) <= statsOf(u).range + HERO.radius + radiusOf(there) + MISSES) land(s, u, there);
    w.struck = true;
    w.left += swingOf(u).after;
    return;
  }
  u.swing = null;
  if (!p.next) return;
  const { slot, x, z } = p.next;
  p.next = null;
  cast(s, p, u, slot, { x, z }, (reason) => { s.events.push({ type: 'refused', player: p.id, reason }); });
}
/** How far out of reach a target must get during a swing to be missed. */
const MISSES = 5;

/** The blow itself, or the shot. */
function land(s: GameState, u: Unit, target: Unit | Building) {
  const st = statsOf(u);
  if (u.warden && wardenOf(u.warden).loads) u.fired = u.fired ? 0 : 1;
  u.cooldown = pauseOf(u);
  const w = u.warden && wardenOf(u.warden);
  const far = w && w.longshot ? w.longshot.near + (w.longshot.far - w.longshot.near) * Math.min(1, Math.max(0, dist(u, target) - st.radius - radiusOf(target)) / st.range) : 1;
  // The wind takes an arrow out of the air.
  const ranged = u.warden ? fromAfar(u.warden) : st.range > 5;
  if (ranged && !isBuilding(target) && galeAt(s, u.team, target)) { u.revealed = REVEAL_SECONDS; return; }
  const edge = u.warden ? takeEdge(u, true) : 0;
  const p = u.kind === 'hero' ? s.players[u.owner!] : null;
  strike(s, u, target, (damageOf(s, u) * far + edge) * counter(u.kind, target.kind) * (isBuilding(target) ? KNACKS[u.kind]?.siege ?? 1 : 1), ranged, power(u, 'leech') + (p ? traitOf(p, 'Leech') : 0), undefined, 'attack');
  if (p) onAttack(s, p, u, target);
  if (KNACKS[u.kind]) knack(s, u, target, ranged);
  if (w && w.embers && !isBuilding(target)) ember(s, u, target);
}

/** What the traits of a warden do when their attack lands. */
function onAttack(s: GameState, p: Player, u: Unit, target: Unit | Building) {
  const bark = traitOf(p, 'Skirmish');
  if (bark) u.fx.bark = { left: 4, power: Math.min(bark * SKIRMISHES, power(u, 'bark') + bark), by: 0 };
  const cleave = traitOf(p, 'Cleave');
  if (cleave) for (const o of s.units) {
    if (o === target || o.team === u.team || !isAlive(o) || !reaches(s, u, o) || dist(o, target) - radiusOf(o) - radiusOf(target) > BESIDE) continue;
    // Whoever leaves everyone alone, or stands on a wall, is not drawn into it.
    if (isPeaceful(o) || o.kind === 'lookout' || (o.team === 'neutral' && o.order.kind !== 'attack')) continue;
    strike(s, u, o, damageOf(s, u) * cleave * counter(u.kind, o.kind), false);
  }
  if (isBuilding(target)) return;
  const hex = traitOf(p, 'Hex');
  if (hex) lend(s, target, 'burn', 3, (hex * (10 + 0.1 * mightOf(p).ap) * through(s, target, 'magical')) / 3, u.id);
}
/** How close to the one who is attacked. */
const BESIDE = 3;

/** The share of a blow that a warden's traits let through, times what the traits of whoever strikes add. */
function shielded(s: GameState, by: Unit | Building, t: Unit): number {
  const more = t.hp < t.maxHp * HUNTED ? 1 + traitIn(s, by, 'Hunt') : 1;
  if (t.kind !== 'hero') return more;
  const p = s.players[t.owner!];
  return more * (1 - traitOf(p, 'Guard')) * (t.hp < t.maxHp * STANDS ? 1 - traitOf(p, 'Last stand') : 1) * (isBuilding(by) ? 1 - traitOf(p, 'Breacher') : 1);
}

/** What a warden's traits do when they are hit. Returns the damage that is left. */
function answered(s: GameState, by: Unit | Building, t: Unit, damage: number, how: 'attack' | 'ability'): number {
  const p = s.players[t.owner!];
  if (how === 'ability') {
    const veil = traitOf(p, 'Veil');
    if (!veil || p.rests.veil > 0 || damage < VEILED) return damage;
    p.rests.veil = RESTS.veil / veil;
    return damage / 2;
  }
  if (isBuilding(by)) return damage;
  const [weight, thorns] = [traitOf(p, 'Weighty'), traitOf(p, 'Thorns')];
  if (weight) give(s, by, 'heavy', 2, weight, t.id);
  if (thorns) blow(t, by, damage * thorns);
  return damage;
}

/** What a warden's traits do by themselves. */
function runTraits(p: Player, h: Unit) {
  if (p.calm >= CALM - 1e-9) mend(h, h.maxHp * traitOf(p, 'Recovery') * DT);
  const wind = p.rests.wind > 0 || h.hp >= h.maxHp * FALTERS ? 0 : traitOf(p, 'Second wind');
  if (!wind) return;
  p.rests.wind = RESTS.wind;
  h.fx.wind = { left: 5, power: (h.maxHp * wind) / 5, by: 0 };
}

/** What a mercenary's blow does on top of its damage. */
function knack(s: GameState, u: Unit, target: Unit | Building, ranged: boolean) {
  const { splash, slow, stun, burn, siege = 1, blast } = KNACKS[u.kind]!;
  const hurt = (o: Unit) => {
    if (slow) give(s, o, 'slow', slow.seconds, slow.power, u.id);
    if (stun) give(s, o, 'stun', stun, 1, u.id);
    if (burn) give(s, o, 'burn', burn.seconds, burn.each, u.id);
  };
  if (!isBuilding(target)) hurt(target);
  if (splash) {
    const at = splash.around ? u : target;
    const near = (o: Unit | Building) => o !== target && isAlive(o) && o.team !== u.team && reaches(s, u, o) && dist(o, at) - radiusOf(o) < splash.reach;
    const damage = damageOf(s, u) * splash.share;
    for (const o of s.units) {
      // Whoever leaves everyone alone, or stands on a wall, is not drawn into it.
      if (!near(o) || isPeaceful(o) || o.kind === 'lookout' || (o.team === 'neutral' && o.order.kind !== 'attack')) continue;
      strike(s, u, o, damage * counter(u.kind, o.kind) * (ranged ? 1 - (KNACKS[o.kind]?.wards ?? 0) : 1), false);
      hurt(o);
    }
    for (const o of s.buildings) if (near(o) && !isUnclaimed(o) && o.team !== 'neutral') strike(s, u, o, damage * siege, false);
    s.events.push({ type: 'splash', kind: u.kind, x: at.x, z: at.z, radius: splash.reach });
  }
  if (blast) blow(u, u, Infinity);
}

/** What someone gives to friends around them. It is renewed twice a second and lasts a little longer than that. */
function runAura(s: GameState, u: Unit) {
  const aura = KNACKS[u.kind]?.aura;
  if (!aura || (s.tick + u.id) % AURA_EVERY) return;
  for (const o of s.units) {
    if (o.team !== u.team || !isAlive(o) || o.kind === 'worker' || dist(o, u) > aura.reach) continue;
    if (aura.regen && o.hp < o.maxHp) give(s, o, 'regen', AURA_LASTS, aura.regen, u.id);
    if (!isSoldier(o)) continue;
    if (aura.rage) give(s, o, 'rage', AURA_LASTS, aura.rage, u.id);
    if (aura.speed) give(s, o, 'speed', AURA_LASTS, aura.speed, u.id);
  }
}
const AURA_EVERY = TICK_RATE / 2;
const AURA_LASTS = 0.75;

export function strike(s: GameState, by: Unit | Building, target: Unit | Building, damage: number, ranged: boolean, drain = 0, kind = dealsOf(s, by), how?: 'attack' | 'ability') {
  if (!isBuilding(by)) {
    by.revealed = REVEAL_SECONDS;
    delete by.fx.hidden;
    if (by.kind === 'hero' && s.players[by.owner!].calm >= CALM - 1e-9) damage *= 1 + traitIn(s, by, 'Ambush');
  }
  const pierce = how === 'attack' ? traitIn(s, by, 'Pierce') : 0;
  if (!isBuilding(target)) damage *= shielded(s, by, target) * damageTaken(target) * through(s, target, kind, pierce) * fromBehind(by, target) * (ranged ? 1 - (KNACKS[target.kind]?.wards ?? 0) : 1);
  if (how && !isBuilding(target) && target.kind === 'hero') damage = answered(s, by, target, damage, how);
  blow(by, target, damage, drain);
  s.events.push({ type: 'hit', target: target.id, by: by.id, ranged });
}

/** Seconds after hurting an enemy warden, or helping a teammate, in which a player still has a part in what comes of it. */
export const ASSIST_SECONDS = 10;
/** Remembers that a player has just done something to a warden, good or bad. */
export function involve(s: GameState, player: number, u: Unit) {
  if (u.kind === 'hero' && u.owner !== player) s.players[u.owner!].lately[player] = s.tick + ASSIST_SECONDS * TICK_RATE;
}
/** A warden has fallen: everyone on the other side who had a part in it gets an assist, except whoever gets the kill. */
function assist(s: GameState, fallen: Player, slayer: number | null) {
  for (const p of s.players) {
    if (p.team === fallen.team || p.id === slayer) continue;
    if (fallen.lately[p.id] > s.tick || (slayer !== null && s.players[slayer].lately[p.id] > s.tick)) p.assists++;
  }
  fallen.lately.fill(0);
}

/** Blows struck this tick. They all land together at the end, so nobody gains by acting first. */
let blows: Array<{ by: Unit | Building; target: Unit | Building; damage: number; drain: number; echo?: boolean }> = [];
/** Queue plain damage. `drain` is the share of it that heals whoever dealt it. */
export const blow = (by: Unit | Building, target: Unit | Building, damage: number, drain = 0) => { blows.push({ by, target, damage, drain }); };

function landBlows(s: GameState) {
  /** Wardens ended just now, and by whom. */
  const felled: Array<{ player: number; by: number | null }> = [];
  for (const { by, target, damage: full, drain, echo } of blows) {
    if (!isAlive(target) || isUnclaimed(target)) continue;
    const damage = isBuilding(target) ? full : soak(target, full, s, by);
    if (drain && !isBuilding(by) && isAlive(by)) mend(by, Math.min(damage, target.hp) * drain);
    if (!isBuilding(target) && target.fx.tie && !echo) {
      const other = unitById(s, target.fx.tie.by);
      if (other && isAlive(other) && other.fx.tie) blows.push({ by, target: other, damage: Math.min(damage, target.hp) * target.fx.tie.power, drain: 0, echo: true });
    }
    target.hp -= damage;
    if (full > 0 && target.team !== by.team) for (const u of [target, by]) if (!isBuilding(u) && u.kind === 'hero') s.players[u.owner!].calm = 0;
    if (full > 0 && !isBuilding(target) && !isBuilding(by) && target.team !== by.team && (by.kind === 'hero' || isPet(by))) involve(s, by.owner!, target);
    if (!isBuilding(target)) target.recall = 0;
    if (target.hp <= 0) {
      kill(s, target, by);
      if (isBuilding(target) || target.kind !== 'hero') continue;
      // Whoever blows themselves up pays the warden they took along. Alone, it pays nobody.
      const paid = target === by ? felled.find((f) => f.by === target.owner) : undefined;
      if (paid) reward(s, paid.player, target);
      felled.push({ player: target.owner!, by: target === by ? null : by.owner });
    }
    else if (isBuilding(by)) continue;
    else if (isBuilding(target)) { if (target.team === 'neutral') rouse(s, target.camp!, by); }
    // The buff camps and bosses only mind heroes.
    else if (target.team === 'neutral' && (by.kind === 'hero' || CAMPS[target.camp!].outpost)) rouse(s, target.camp!, by, target);
  }
  blows = [];
}

/** Gold for what someone has defeated. */
const plunder = (s: GameState, player: number, gold: number, at: Point) => earn(s, player, 'gold', gold * (1 + traitOf(s.players[player], 'Plunder')), at);
/** Mana for whoever has ended a warden. */
const refresh = (p: Player) => { p.mana = Math.min(maxMana(p), p.mana + maxMana(p) * traitOf(p, 'Clarity')); };

/** What a player gets for ending a warden. */
function reward(s: GameState, player: number, t: Unit) {
  gainXp(s, s.players[player], worth('hero'));
  s.players[player].kills++;
  assist(s, s.players[t.owner!], player);
  plunder(s, player, HERO.bounty, t);
  refresh(s.players[player]);
}

/** The experience someone is worth. */
const worth = (kind: UnitKind) => (kind in SOLDIERS ? SOLDIERS[kind as SoldierKind].xp : kind in PETS ? XP.pet : XP[kind as 'hero' | 'worker' | MonsterKind]);

function kill(s: GameState, t: Unit | Building, by: Unit | Building) {
  if (isBuilding(t) && t.claim !== null) {
    if (by.owner !== null) plunder(s, by.owner, BUILDINGS[t.kind].bounty, t);
    return passOn(s, t, t.kind === 'guardhouse' ? by.team : 'neutral');
  }
  t.hp = 0;
  s.events.push({ type: 'death', id: t.id, kind: t.kind, team: t.team, owner: t.owner, by: by.owner, x: t.x, z: t.z });
  // Fenra's wolves leave with him. Flowers that stand where they were planted don't.
  if (t.kind === 'hero') for (const u of s.units) if (u.kind === 'wolf' && u.owner === t.owner) u.hp = 0;
  const slayer = !isBuilding(by) && by.kind === 'hero' ? by : null;
  if (isBuilding(t)) {
    if (t.kind === 'keep') s.winner = enemyOf(t.team as Team);
    // Anyone's kill pays for a building, because rams do most of that work.
    // Unfinished ones pay nothing, or they would be free gold.
    else if (by.owner !== null && t.built >= 1) plunder(s, by.owner, BUILDINGS[t.kind].bounty, t);
    return;
  }
  // Nobody earns anything from their own side.
  const own = by.team === t.team;
  if (by.owner !== null && !own) {
    gainXp(s, s.players[by.owner], worth(t.kind) * (slayer ? 1 : XP_ARMY_SHARE));
  }
  if (t.kind === 'hero') {
    const p = s.players[t.owner!];
    p.deaths++;
    t.respawn = Math.min(HERO.respawnMax, HERO.respawn + (HERO.respawnPerMinute * s.tick * DT) / 60);
    t.carry = null;
    t.buffs = {};
    t.dash = null;
    t.fx = {};
    t.recall = 0;
    t.revealed = 0;
    setOrder(t, { kind: 'idle' });
    if (!own) assist(s, p, by.owner);
    if (by.owner !== null && !own) {
      s.players[by.owner].kills++;
      plunder(s, by.owner, HERO.bounty, t);
      refresh(s.players[by.owner]);
    }
    return;
  }
  if (own) return;
  // Camp guards count for neither, even those who look like mercenaries.
  if (by.owner !== null && t.team !== 'neutral' && (slayer || (!isBuilding(by) && isPet(by)))) {
    if (isSoldier(t)) s.players[by.owner].soldiers++;
    else if (t.kind === 'worker') s.players[by.owner].workers++;
  }
  // A gem goes to the team, whoever of them landed the blow.
  if (isBoss(t.kind) && by.team !== 'neutral') {
    s.gems[by.team] += BOSS_CAMP.gems;
    s.events.push({ type: 'gem', team: by.team, amount: BOSS_CAMP.gems, x: t.x, z: t.z });
  }
  const camp = t.camp === null ? null : CAMPS[t.camp];
  if (camp?.crew && by.team !== 'neutral' && !s.units.some((o) => o.camp === t.camp && isAlive(o))) {
    const amount = XP_CAMP.bonus * camp.crew.reduce((n, k) => n + worth(k), 0);
    for (const p of s.players) {
      const h = heroOf(s, p.id);
      if (p.team !== by.team || !isAlive(h) || dist(h, camp) > XP_CAMP.reach) continue;
      gainXp(s, p, amount);
      s.events.push({ type: 'xp', player: p.id, amount, x: h.x, z: h.z });
    }
  }
  // Only a hero's own final blow pays for ordinary kills.
  if (!slayer) return;
  const bounty = t.kind === 'worker' ? 10 : (statsOf(t) as unknown as { bounty: number }).bounty;
  plunder(s, slayer.owner!, bounty, t);
  const buff = isBoss(t.kind) ? BOSSES[t.kind].buff : t.camp === null ? null : CAMPS[t.camp].buff;
  if (buff && !s.units.some((o) => o.camp === t.camp && isAlive(o))) {
    const lucky = isBoss(t.kind) ? s.players.filter((p) => p.team === slayer.team) : [s.players[slayer.owner!]];
    for (const p of lucky) {
      const h = heroOf(s, p.id);
      if (!isAlive(h)) continue;
      h.buffs[buff] = BUFFS[buff].seconds;
      s.events.push({ type: 'buff', player: p.id, buff });
    }
  }
}

/** The closest enemy in sight whose edge is within range. `minds` says who bothers with camps. */
export function nearestEnemy(s: GameState, u: Unit | Building, range: number, wanted: (t: Unit | Building) => boolean = () => true, among: 'all' | 'units' | 'buildings' = 'all') {
  let best: Unit | Building | undefined;
  let bestD = range;
  const hero = !isBuilding(u) && u.kind === 'hero';
  // Most things are far away or friends, and this is the quickest way to tell. Nothing is wider than a keep.
  const { x, z, team } = u;
  const spare = BUILDINGS.keep.radius;
  const far = (o: Unit | Building) => o.team === team || Math.abs(o.x - x) > bestD + spare || Math.abs(o.z - z) > bestD + spare;
  const consider = (o: Unit | Building) => {
    if (isUnclaimed(o) || !isAlive(o) || !wanted(o) || (!isBuilding(o) && !reaches(s, u, o))) return;
    const d = dist(u, o) - radiusOf(o);
    if (d < bestD && canSee(s, u.team, o)) { best = o; bestD = d; }
  };
  /** Heroes pick fights with camps. Everyone else only hits back at the guards of an outpost, and leaves archers on a wall alone. */
  const minds = (o: Unit) => {
    if (hero) return !isPeaceful(o);
    if (o.kind === 'lookout') return !isBuilding(u) && u.team !== 'neutral' && (u.warden ? fromAfar(u.warden) : statsOf(u).range > 5) && o.team !== 'neutral';
    return o.team !== 'neutral' || (o.order.kind === 'attack' && !!CAMPS[o.camp!].outpost);
  };
  const { units, buildings } = s;
  if (among !== 'buildings') for (let i = 0; i < units.length; i++) if (!far(units[i]) && minds(units[i])) consider(units[i]);
  // Armies stay on their way: only heroes and raiders go for outposts.
  if (team !== 'neutral' && among !== 'units') for (let i = 0; i < buildings.length; i++) if (!far(buildings[i]) && (hero || buildings[i].camp === null)) consider(buildings[i]);
  return best;
}

function thinkHero(s: GameState, u: Unit) {
  const o = u.order;
  if (o.kind === 'move') {
    walk(s, u);
    if (!u.path.length) setOrder(u, { kind: 'idle' });
  } else if (o.kind === 'attack') {
    const t = targetById(s, o.target);
    if (!t || !isAlive(t) || isUnclaimed(t)) setOrder(u, { kind: 'idle' });
    else if (isBuilding(t) || canSee(s, u.team, t)) fight(s, u, t);
    else if (dist(u, t) > SIGHT.hero * 1.2) setOrder(u, { kind: 'idle' }); // gone home, and nobody saw where
    else {
      // Lost from sight, so go and look where they were last seen.
      setOrder(u, { kind: 'move', x: t.x, z: t.z });
      u.path = findPath(u, t);
    }
  } else if (o.kind === 'gather') {
    if (!u.returning && s.nodes[o.node].amount <= 0) {
      const next = pickNode(s, u, NODES[o.node].res, NODES[o.node]);
      if (next !== null) o.node = next;
      else if (u.carry) u.returning = true;
      else return setOrder(u, { kind: 'idle' });
    }
    gather(s, u, o.node);
  } else if (!RULES.asksToAttack || s.players[u.owner!].auto) {
    // Striking gives away a hero in tall grass, so they wait for an order.
    const lurking = isHidden(s, u);
    const t = nearestEnemy(s, u, statsOf(u).aggro, (e) => !lurking || e.team === 'neutral');
    if (t) setOrder(u, { kind: 'attack', target: t.id });
  }
}

/** Lane units march along their lane and fight whatever enemy they meet. */
function thinkSoldier(s: GameState, u: Unit) {
  const st = SOLDIERS[u.kind as SoldierKind];
  const o = u.order;
  if (o.kind === 'raid') return thinkRaid(s, u, o);
  if (o.kind !== 'march') return;
  const current = u.target === null ? undefined : targetById(s, u.target);
  let target = current && isAlive(current) && !isUnclaimed(current) && canSee(s, u.team, current) && dist(u, current) - radiusOf(current) < st.aggro + 6 ? current : undefined;
  // Look around a few times a second, and always prefer enemies that can fight back over walls.
  const { razes, hunts } = KNACKS[u.kind] ?? {};
  if (!target || (isBuilding(target) && !razes && (s.tick + u.id) % 8 === 0)) {
    const unit = razes ? undefined : nearestEnemy(s, u, st.aggro, undefined, 'units');
    target = unit ?? target ?? nearestEnemy(s, u, st.aggro, undefined, 'buildings');
  }
  // A hunter drops anyone else for its prey, but keeps the one it is after.
  if (hunts && (s.tick + u.id) % 4 === 0) {
    if (target?.kind !== 'hero') target = nearestEnemy(s, u, st.aggro, (t) => t.kind === 'hero', 'units') ?? target;
  }
  if ((target?.id ?? null) !== u.target) {
    u.target = target?.id ?? null;
    u.path = [];
    u.goal = null;
    u.repath = 0;
  }
  if (target) return fight(s, u, target);

  const lane = LANES[o.lane];
  // Spread out across the lane instead of walking in single file.
  const side = u.team === 'good' ? 2 : -2;
  const stop = { x: lane[o.next].x + ((u.id % 5) - 2) * side, z: lane[o.next].z + (((u.id * 3) % 5) - 2) * side };
  const last = u.team === 'good' ? lane.length - 1 : 0;
  if (approach(s, u, stop, o.next === last ? BUILDINGS.keep.radius + 8 : 5) && o.next !== last) o.next += u.team === 'good' ? 1 : -1;
}

/** Raiders ride for one camp, only stopping for whoever gets in their way. Once it is broken they go home and leave. */
function thinkRaid(s: GameState, u: Unit, o: Order & { kind: 'raid' }) {
  const target = buildingById(s, o.target);
  if (target && canRaid(target, u.team as Team)) {
    return fight(s, u, nearestEnemy(s, u, SOLDIERS.raider.aggro, (t) => t.kind !== 'worker', 'units') ?? target);
  }
  const home = buildingById(s, o.home);
  if (!home || approach(s, u, home, radiusOf(home) + 3)) u.hp = 0;
}

function thinkWorker(s: GameState, u: Unit) {
  if (u.order.kind === 'build') {
    const b = buildingById(s, u.order.building);
    if (!b || b.built >= 1) return setOrder(u, { kind: 'idle' });
    const st = BUILDINGS[b.kind];
    if (!approach(s, u, b, st.radius + 1.8)) return;
    face(u, b);
    u.working = true;
    const share = DT / st.buildSeconds;
    b.built = Math.min(1, b.built + share);
    b.hp = Math.min(st.hp, b.hp + st.hp * 0.9 * share);
    if (b.built > 1 - 1e-9) {
      b.built = 1;
      s.events.push({ type: 'built', id: b.id, kind: b.kind, owner: b.owner });
    }
    return;
  }
  if (u.order.kind === 'move') {
    walk(s, u);
    if (u.path.length) return;
    // From here on this is their place, even if walls kept them from the exact spot.
    u.post = { x: u.x, z: u.z };
    setOrder(u, { kind: 'idle' });
  }
  if (!u.job) {
    const any = u.post && nodeNearest(s, u.post, null);
    if (any === null) return;
    u.job = NODES[any].res;
  }
  const o = u.order;
  const node = o.kind === 'gather' ? o.node : null;
  const usable = node !== null && NODES[node].res === u.job && s.nodes[node].amount > 0 && !isGuarded(s, node);
  if (!usable) {
    const next = nextNode(s, u, u.job);
    if (next !== null) {
      const returning = u.returning;
      setOrder(u, { kind: 'gather', node: next });
      u.returning = returning;
    } else if (u.carry) {
      u.returning = true;
    } else {
      u.path = [];
      return;
    }
  }
  gather(s, u, u.order.kind === 'gather' ? u.order.node : null);
}

export function isGuarded(s: GameState, node: number): boolean {
  const at = NODES[node];
  const { units } = s;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.camp !== null && Math.abs(u.x - at.x) < GUARD_RADIUS && Math.abs(u.z - at.z) < GUARD_RADIUS && isAlive(u) && !isPeaceful(u) && dist(u, at) < GUARD_RADIUS) return true;
  }
  return false;
}

/** The team's closest place to hand over resources. */
function dropOff(s: GameState, team: Team, from: Point): Point & { radius: number } {
  let best = { ...BASES[team], radius: BUILDINGS.keep.radius };
  for (const b of s.buildings) {
    if (b.team === team && b.kind === 'storehouse' && b.built >= 1 && dist(b, from) < dist(best, from)) {
      best = { x: b.x, z: b.z, radius: BUILDINGS.storehouse.radius };
    }
  }
  return best;
}

const LARGE_WALK = (WORKER.carry / WORKER.gatherPerSecond) * (1 / LARGE_NODE.speed - 1) * WORKER.speed / 2;
/**
 * The best node with something left and no monsters: close to a drop-off, then close to the unit.
 * A large node counts as farther away, by the walk that takes as long as the extra time spent at it.
 * With `near`, the closest one to that spot instead. Otherwise only on the unit's own half.
 */
function pickNode(s: GameState, u: Unit, res: Resource, near?: Point): number | null {
  const team = u.team as Team;
  let best: number | null = null;
  let bestScore = near ? 40 : Infinity;
  NODES.forEach((n, i) => {
    if (n.res !== res || s.nodes[i].amount <= 0) return;
    if (!near && dist(n, BASES[team]) > dist(n, BASES[enemyOf(team)])) return;
    const score = near ? dist(n, near) : dist(n, dropOff(s, team, n)) + dist(n, u) * 0.3 + (n.endless ? LARGE_WALK : 0);
    if (score < bestScore && !isGuarded(s, i)) { best = i; bestScore = score; }
  });
  return best;
}

const nextNode = (s: GameState, u: Unit, job: Resource) => (u.post ? nodeNearest(s, u.post, job) : pickNode(s, u, job));

/** Whether a worker stands around because there is nothing left for its job. */
function isIdle(s: GameState, u: Unit): boolean {
  const o = u.order;
  if (!u.job || u.carry || o.kind === 'move' || o.kind === 'build') return false;
  if (o.kind === 'gather' && s.nodes[o.node].amount > 0 && !isGuarded(s, o.node)) return false;
  return nextNode(s, u, u.job) === null;
}

/** The node with something left and no monsters that is the shortest walk from a point, wherever on the map it is. Any kind will do when `res` is null. */
function nodeNearest(s: GameState, from: Point, res: Resource | null): number | null {
  const open = NODES.filter((n, i) => (!res || n.res === res) && s.nodes[i].amount > 0 && !isGuarded(s, i))
    .map((n) => ({ n, straight: dist(n, from) }))
    .sort((a, b) => a.straight - b.straight || a.n.id - b.n.id);
  let best: number | null = null;
  let shortest = Infinity;
  for (const { n, straight } of open) {
    if (straight >= shortest) break; // no walk is shorter than the straight line
    let length = 0;
    let at = from;
    for (const p of [...findPath(from, n, n.radius + 2.8), n]) { length += dist(at, p); at = p; }
    if (length < shortest) { best = n.id; shortest = length; }
  }
  return best;
}

/** The gathering loop shared by heroes and workers: fill up, walk home, hand over, go back. */
function gather(s: GameState, u: Unit, node: number | null) {
  const st = u.kind === 'hero' ? HERO : WORKER;
  const spot = node === null ? null : NODES[node];
  if (u.carry && (u.carry.amount >= st.carry || (spot && u.carry.res !== spot.res))) u.returning = true;

  if (u.returning) {
    const home = dropOff(s, u.team as Team, u);
    if (!approach(s, u, home, home.radius + 3)) return;
    if (u.carry) earn(s, u.owner!, u.carry.res, Math.round(u.carry.amount * incomeOf(s)), u);
    u.carry = null;
    u.returning = false;
    // Workers choose again after each trip, so they find new storehouses by themselves.
    if (u.kind === 'worker') setOrder(u, { kind: 'idle' });
    return;
  }
  if (!spot || node === null || !approach(s, u, spot, spot.radius + 2.8)) return;
  const n = s.nodes[node];
  if (n.amount <= 0) return;
  face(u, spot);
  u.working = true;
  const have = u.carry?.amount ?? 0;
  const take = Math.min(st.gatherPerSecond * (spot.endless ? LARGE_NODE.speed : 1) * DT, n.amount, st.carry - have);
  if (!spot.endless) n.amount -= take;
  if (n.amount < 1e-6) n.amount = 0;
  u.carry = { res: spot.res, amount: have + take };
  if (u.carry.amount >= st.carry - 1e-6) u.carry.amount = st.carry;
}

/** A struck camp turns on whoever did it, so nobody can wear it down from out of its sight. */
function rouse(s: GameState, camp: number, by: Unit, struck?: Unit) {
  if (struck && struck.order.kind !== 'idle') return;
  for (const g of s.units) if (g.camp === camp && g.kind !== 'lookout' && isAlive(g) && g.order.kind === 'idle' && reaches(s, g, by)) setOrder(g, { kind: 'attack', target: by.id });
}

/** Guards of an outpost attack everyone, other camps only heroes, and raiders only whoever struck them. All give up if led too far from home. */
function thinkMonster(s: GameState, u: Unit) {
  if (u.kind === 'lookout') return thinkLookout(s, u);
  const st = { leash: GOBLIN.leash, ...(statsOf(u) as { aggro: number; leash?: number }) };
  const home = CAMPS[u.camp!];
  if (u.order.kind === 'move') { // heading home after a chase, healing up
    u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.25 * DT);
    // Each has a place of its own, so they stand around the camp and not in a heap.
    const place = monsterHome(u.camp!, s.units.filter((g) => g.camp === u.camp && g.kind !== 'lookout' && g.id < u.id).length);
    if (approach(s, u, place, home.outpost ? 1.5 : 2.5)) setOrder(u, { kind: 'idle' });
    return;
  }
  const o = u.order;
  // At rest, a few looks around each second are plenty.
  if (o.kind !== 'attack' && (s.tick + u.id) % 4) return;
  const t = o.kind === 'attack' ? unitById(s, o.target) : home.kind === 'raider' ? undefined
    : nearestEnemy(s, u, st.aggro, (x) => x.kind === 'hero' || (!!home.outpost && !isBuilding(x)));
  if (t && !isBuilding(t) && isAlive(t) && dist(t, home) < st.leash) {
    if (o.kind !== 'attack') {
      // The whole camp joins in.
      for (const g of s.units) if (g.camp === u.camp && g.kind !== 'lookout' && g.order.kind === 'idle' && reaches(s, g, t)) setOrder(g, { kind: 'attack', target: t.id });
    }
    fight(s, u, t);
  } else if (o.kind === 'attack') {
    setOrder(u, { kind: 'move', x: home.x, z: home.z });
  }
}

/** An archer on a wall shoots whoever comes close and never climbs down. */
function thinkLookout(s: GameState, u: Unit) {
  if (u.cooldown > 0 || (s.tick + u.id) % 4) return;
  const t = nearestEnemy(s, u, LOOKOUT.range, (o) => !isBuilding(o));
  if (!t) return;
  face(u, t);
  u.cooldown = LOOKOUT.attackEvery;
  strike(s, u, t, damageOf(s, u), true, 0, undefined, 'attack');
}

/** Nudge overlapping units apart. Workers pass through each other so they never jam. */
function separate(s: GameState) {
  const us = s.units.filter((u) => isAlive(u) && u.kind !== 'worker' && u.kind !== 'lookout');
  const n = us.length;
  const wide = us.map((u) => statsOf(u).radius);
  const high = us.map(isFlying);
  // Nearly every pair is far apart, so their places stand side by side for a quick look.
  const [xs, zs] = [Float64Array.from(us, (u) => u.x), Float64Array.from(us, (u) => u.z)];
  for (let i = 0; i < n; i++) {
    const a = us[i];
    const own = wide[i];
    for (let j = i + 1; j < n; j++) {
      const need = own + wide[j];
      if (Math.abs(xs[i] - xs[j]) >= need || Math.abs(zs[i] - zs[j]) >= need) continue;
      if (high[i] !== high[j]) continue; // they pass over and under each other
      const b = us[j];
      if (a.team !== b.team && ((a.path.length && tramples(s, a)) || (b.path.length && tramples(s, b)))) continue;
      const d = dist(a, b);
      if (d >= need) continue;
      const nx = d > 1e-4 ? (a.x - b.x) / d : 1;
      const nz = d > 1e-4 ? (a.z - b.z) / d : 0;
      const push = Math.min(need - d, 0.2) / 2;
      const na = { x: a.x + nx * push, z: a.z + nz * push };
      const nb = { x: b.x - nx * push, z: b.z - nz * push };
      if (!isBlocked(na)) { a.x = xs[i] = na.x; a.z = zs[i] = na.z; }
      if (!isBlocked(nb)) { b.x = xs[j] = nb.x; b.z = zs[j] = nb.z; }
    }
  }
}

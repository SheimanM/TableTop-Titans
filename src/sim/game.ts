// The rules of the game. Nothing here knows about graphics, the browser or the clock:
// the state is plain data, and it only changes when step() is given commands.
// That lets the same code run on a server when the game goes online.

import {
  ARMY_MAX, BUFFS, BUILDABLE, BUILDINGS, BUILD_GAP, CAMP_RESPAWN, DT, FOUNTAIN, GOBLIN, GUARD_RADIUS, HERO, LEVEL_MAX, METEOR,
  NODE, OGRE, QUEUE_MAX, RECALL_SECONDS, RESOURCES, REVEAL_SECONDS, RICH_MULTIPLIER, SIGHT, SOLDIERS, SPELLS, SPELL_KINDS, SPELL_RANKS, START_STOCK,
  UPGRADES, UPGRADE_MAX, WORKER, XP, XP_ARMY_SHARE, counter, upgradeCost, xpToNext,
  type BuffKind, type BuildingKind, type Resource, type SoldierKind, type SpellKind, type Stock, type UpgradeKind,
} from './balance';
import { BASES, CAMPS, FOUNTAINS, GATE_SITES, HALF, LANES, NODES, dist, openness, towerSpot, type Point, type Team } from './map';
import { findPath, isBlocked, nearestFree } from './nav';
import { canSee, isHidden, lookAround } from './sight';

export type MonsterKind = 'goblin' | 'ogre';
export type UnitKind = 'hero' | 'worker' | SoldierKind | MonsterKind;
export type Lane = keyof typeof LANES;
export type Order =
  | { kind: 'idle' }
  | { kind: 'move'; x: number; z: number }
  | { kind: 'attack'; target: number }
  | { kind: 'gather'; node: number }
  | { kind: 'build'; building: number }
  | { kind: 'march'; lane: Lane; next: number };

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
  job: Resource | null; // workers only
  camp: number | null; // camp monsters only
  target: number | null; // lane units only: who they have stopped to fight
  buffs: Partial<Record<BuffKind, number>>; // heroes only: seconds left
  dash: { x: number; z: number; left: number } | null; // heroes only: direction and distance still to go
  recall: number; // heroes only: seconds until they are sent home, 0 when not recalling
  revealed: number; // heroes only: seconds that tall grass won't hide them
}

export interface Building {
  id: number;
  kind: BuildingKind;
  team: Team;
  owner: number | null;
  x: number;
  z: number;
  hp: number;
  built: number; // 0 to 1; it does nothing until it reaches 1
  lane: Lane; // where its units go
  queue: Array<{ unit: SoldierKind; left: number }>;
  repeat: SoldierKind | null; // keeps training this while there are resources
  cooldown: number;
}

export interface Player {
  id: number;
  team: Team;
  heroId: number;
  training: number[]; // seconds left for each queued worker
  upgrades: Record<UpgradeKind, number>;
  gathered: Stock;
  spent: Stock;
  kills: number;
  deaths: number;
  mana: number;
  level: number;
  xp: number; // towards the next level
  points: number; // spell ranks not chosen yet
  spells: Record<SpellKind, number>; // rank, 0 when not learned
  cooldowns: Record<SpellKind, number>; // seconds left
}

/** A meteor on its way down. */
export interface Meteor extends Point { id: number; team: Team; by: number; left: number }

export interface GameState {
  tick: number;
  nextId: number;
  winner: Team | null;
  players: Player[];
  /** One stockpile per team. Every teammate adds to it and may spend from it. */
  stock: Record<Team, Stock>;
  units: Unit[];
  buildings: Building[];
  meteors: Meteor[];
  nodes: Array<{ amount: number; regrow: number }>; // same order as NODES
  camps: Array<{ respawn: number }>; // same order as CAMPS
  events: GameEvent[]; // what happened during the last step
}

export type GameEvent =
  | { type: 'deliver'; team: Team; player: number; res: Resource; amount: number; x: number; z: number }
  | { type: 'hit'; target: number; by: number; ranged: boolean }
  | { type: 'death'; id: number; kind: UnitKind | BuildingKind; team: Unit['team']; owner: number | null; by: number | null; x: number; z: number }
  | { type: 'built'; id: number; kind: BuildingKind; owner: number | null }
  | { type: 'cast'; player: number; spell: SpellKind; x: number; z: number; facing: number; reach: number; to: Point }
  | { type: 'meteor'; x: number; z: number }
  | { type: 'level'; player: number; level: number }
  | { type: 'recalled'; player: number }
  | { type: 'buff'; player: number; buff: BuffKind }
  | { type: 'refused'; player: number; reason: string };

export type Command = { player: number } & (
  | { type: 'move'; x: number; z: number }
  | { type: 'attack'; target: number }
  | { type: 'gather'; node: number }
  | { type: 'stop' }
  | { type: 'assignWorker'; job: Resource }
  | { type: 'trainWorker' }
  | { type: 'build'; kind: BuildingKind; x: number; z: number; lane?: Lane }
  | { type: 'train'; building: number; unit: SoldierKind }
  | { type: 'repeat'; building: number; unit: SoldierKind | null }
  | { type: 'setLane'; building: number; lane: Lane }
  | { type: 'upgrade'; kind: UpgradeKind }
  | { type: 'learn'; spell: SpellKind }
  | { type: 'cast'; spell: SpellKind; x: number; z: number }
  | { type: 'recall' }
);

const STATS = { hero: HERO, worker: WORKER, goblin: GOBLIN, ogre: OGRE, ...SOLDIERS };
export const statsOf = (u: Unit) => STATS[u.kind];
export const isBuilding = (t: Unit | Building): t is Building => 'built' in t;
export const isMonster = (u: Unit) => u.camp !== null;
export const isSoldier = (u: Unit): u is Unit & { kind: SoldierKind } => u.kind in SOLDIERS;
export const isAlive = (t: Unit | Building) => t.hp > 0;
export const radiusOf = (t: Unit | Building) => (isBuilding(t) ? BUILDINGS[t.kind].radius : statsOf(t).radius);
export const maxHpOf = (t: Unit | Building) => (isBuilding(t) ? BUILDINGS[t.kind].hp : t.maxHp);
export const enemyOf = (t: Team): Team => (t === 'good' ? 'evil' : 'good');
const emptyStock = (): Stock => ({ food: 0, wood: 0, gold: 0 });

export const unitById = (s: GameState, id: number) => s.units.find((u) => u.id === id);
export const buildingById = (s: GameState, id: number) => s.buildings.find((b) => b.id === id);
export const targetById = (s: GameState, id: number): Unit | Building | undefined => unitById(s, id) ?? buildingById(s, id);
export const heroOf = (s: GameState, player: number) => unitById(s, s.players[player].heroId)!;
export const keepOf = (s: GameState, team: Team) => s.buildings.find((b) => b.kind === 'keep' && b.team === team);
export const workersOf = (s: GameState, player: number) => s.units.filter((u) => u.kind === 'worker' && u.owner === player);
export const armyOf = (s: GameState, player: number) => s.units.filter((u) => isSoldier(u) && u.owner === player);
export const armySize = (s: GameState, player: number) => armyOf(s, player).length
  + s.buildings.reduce((n, b) => n + (b.owner === player ? b.queue.length : 0), 0);

// ---------------------------------------------------------------- setting up

export function createGame(teams: Team[]): GameState {
  const s: GameState = {
    tick: 0, nextId: 1, winner: null, players: [],
    stock: { good: { ...START_STOCK }, evil: { ...START_STOCK } },
    units: [], buildings: [], meteors: [],
    nodes: NODES.map((n) => ({ amount: n.amount, regrow: 0 })),
    camps: CAMPS.map(() => ({ respawn: 0 })),
    events: [],
  };
  for (const team of ['good', 'evil'] as const) addBuilding(s, 'keep', team, null, BASES[team], 'top').built = 1;
  // Each base starts with a wizard tower at both of its gates.
  for (const p of GATE_SITES) addBuilding(s, 'wizard', nearerTeam(p), null, p, 'top').built = 1;
  for (const b of s.buildings) b.hp = BUILDINGS[b.kind].hp;
  teams.forEach((team, id) => {
    const seat = teams.slice(0, id).filter((t) => t === team).length;
    const hero = addUnit(s, 'hero', team, id, fountainPoint(team, seat));
    s.players.push({
      id, team, heroId: hero.id, training: [], upgrades: { weapon: 0, armor: 0, vigor: 0, boots: 0 },
      gathered: emptyStock(), spent: emptyStock(), kills: 0, deaths: 0,
      mana: HERO.mana, level: 1, xp: 0, points: 1,
      spells: { cleave: 0, thrust: 0, dash: 0, execute: 0 }, cooldowns: { cleave: 0, thrust: 0, dash: 0, execute: 0 },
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
  return nearestFree({ x: f.x + side, z: f.z + side });
}

function addUnit(s: GameState, kind: UnitKind, team: Unit['team'], owner: number | null, at: Point): Unit {
  const u: Unit = {
    id: s.nextId++, kind, team, owner, x: at.x, z: at.z, facing: 0, hp: STATS[kind].hp, maxHp: STATS[kind].hp,
    order: { kind: 'idle' }, path: [], repath: 0, goal: null, cooldown: 0, respawn: 0,
    carry: null, returning: false, working: false, job: null, camp: null, target: null, buffs: {}, dash: null, recall: 0, revealed: 0,
  };
  s.units.push(u);
  return u;
}

function addBuilding(s: GameState, kind: BuildingKind, team: Team, owner: number | null, at: Point, lane: Lane): Building {
  const b: Building = {
    id: s.nextId++, kind, team, owner, x: at.x, z: at.z, hp: BUILDINGS[kind].hp * 0.1, built: 0,
    lane, queue: [], repeat: null, cooldown: 0,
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
  for (let i = 0; i < c.size; i++) {
    addUnit(s, c.kind, 'neutral', null, monsterHome(camp, i)).camp = camp;
  }
}
function monsterHome(camp: number, i: number): Point {
  const c = CAMPS[camp];
  const a = Math.atan2(-c.z, -c.x) + (i / c.size) * Math.PI * 2;
  const r = c.size > 1 ? 1.8 : 0;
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

function levelOf(s: GameState, u: Unit, kind: UpgradeKind) {
  return u.kind === 'hero' ? s.players[u.owner!].upgrades[kind] : 0;
}
export const heroMaxHp = (p: Player) => HERO.hp + p.upgrades.vigor * 150;
export function damageOf(s: GameState, u: Unit): number {
  const boost = (u.buffs.power ? 0.3 : 0) + (u.buffs.ogre ? 0.3 : 0);
  return statsOf(u).damage * (1 + levelOf(s, u, 'weapon') * 0.25) * (1 + boost);
}
/** The share of incoming damage that gets through. */
export function damageTaken(s: GameState, u: Unit): number {
  return (1 - levelOf(s, u, 'armor') * 0.12) * (u.buffs.armor ? 0.75 : 1);
}
export function speedOf(s: GameState, u: Unit): number {
  return statsOf(u).speed * (1 + levelOf(s, u, 'boots') * 0.07) * (u.buffs.haste ? 1.25 : 1);
}
const healingOf = (s: GameState, u: Unit) => HERO.regen + levelOf(s, u, 'vigor') * 3 + (u.buffs.ogre ? 15 : 0);

// ---------------------------------------------------------------- commands

function setOrder(u: Unit, order: Order) {
  u.order = order;
  u.path = [];
  u.repath = 0;
  u.goal = null;
  u.returning = false;
  u.working = false;
}

/** Why a building can't go here, or null if it can. */
export function placementProblem(s: GameState, team: Team, kind: BuildingKind, at: Point): string | null {
  const r = BUILDINGS[kind].radius;
  const spot = towerSpot(at);
  if (kind === 'tower') {
    if (!spot) return 'Towers go in the stone circles';
    if (nearerTeam(spot) !== team) return 'Build on your own half of the map';
    return s.buildings.some((b) => dist(b, spot) < r + radiusOf(b) + BUILD_GAP) ? 'That circle is taken' : null;
  }
  if (spot?.large) return 'This circle is kept for a tower';
  if (nearerTeam(at) !== team || Math.abs(dist(at, BASES.good) - dist(at, BASES.evil)) < 20) return 'Build on your own half of the map';
  if (Math.max(Math.abs(at.x), Math.abs(at.z)) > HALF - r - 2 || openness(at) < r + BUILD_GAP) return 'Needs more open ground';
  if (s.buildings.some((b) => dist(b, at) < r + radiusOf(b) + BUILD_GAP)) return 'Too close to another building';
  if (NODES.some((n) => dist(n, at) < r + n.radius + BUILD_GAP)) return 'Too close to a resource';
  if (s.units.some((u) => isMonster(u) && dist(u, at) < r + 9)) return 'Clear the monsters first';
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
      // Take from the busiest other job, and prefer someone with empty hands.
      const hands = (w: Unit) => crew.filter((m) => m.job === w.job).length;
      others.sort((a, b) => hands(b) - hands(a) || Number(!!a.carry) - Number(!!b.carry) || a.id - b.id);
      others[0].job = c.job;
      if (others[0].order.kind !== 'build') setOrder(others[0], { kind: 'idle' });
      return;
    }
    case 'build': {
      if (!(BUILDABLE as readonly string[]).includes(c.kind) || !Number.isFinite(c.x) || !Number.isFinite(c.z)) return;
      const problem = placementProblem(s, p.team, c.kind, c);
      if (problem) return refuse(problem);
      if (!pay(BUILDINGS[c.kind].cost)) return;
      const lane = isLane(c.lane) ? c.lane : c.x + c.z < 0 ? 'top' : 'bottom';
      // Towers always stand in the middle of their circle.
      addBuilding(s, c.kind, p.team, p.id, (c.kind === 'tower' && towerSpot(c)) || c, lane);
      return;
    }
    case 'train': {
      const b = mine(c.building);
      if (b) train(s, p, b, c.unit, refuse);
      return;
    }
    case 'repeat': {
      const b = mine(c.building);
      if (b && (c.unit === null || canTrain(b, c.unit))) b.repeat = c.unit;
      return;
    }
    case 'setLane': {
      const b = mine(c.building);
      if (b && isLane(c.lane)) b.lane = c.lane;
      return;
    }
    case 'upgrade': {
      if (!Object.hasOwn(UPGRADES, c.kind)) return;
      const level = p.upgrades[c.kind];
      if (level >= UPGRADE_MAX) return refuse('Already at the highest level');
      if (!pay(upgradeCost(c.kind, level))) return;
      p.upgrades[c.kind]++;
      const gain = heroMaxHp(p) - hero.maxHp;
      hero.maxHp += gain;
      if (isAlive(hero)) hero.hp += gain;
      return;
    }
    case 'learn': {
      if (!Object.hasOwn(SPELLS, c.spell)) return;
      const problem = learnProblem(p, c.spell);
      if (problem) return refuse(problem);
      p.points--;
      p.spells[c.spell]++;
      return;
    }
  }

  if (!isAlive(hero)) return;
  if (c.type === 'recall') {
    if (hero.recall > 0) return;
    setOrder(hero, { kind: 'idle' });
    hero.recall = RECALL_SECONDS;
    return;
  }
  hero.recall = 0; // any other order breaks it off
  switch (c.type) {
    case 'cast':
      if (Object.hasOwn(SPELLS, c.spell) && Number.isFinite(c.x) && Number.isFinite(c.z)) cast(s, p, hero, c.spell, c, refuse);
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
      if (t && isAlive(t) && t.team !== hero.team && (isBuilding(t) || canSee(s, hero.team, t))) setOrder(hero, { kind: 'attack', target: t.id });
      return;
    }
    case 'gather':
      if (NODES[c.node]) setOrder(hero, { kind: 'gather', node: c.node });
      return;
  }
}

// ---------------------------------------------------------------- levels and spells

/** Why a player can't raise a spell now, or null if they can. */
export function learnProblem(p: Player, spell: SpellKind): string | null {
  const rank = p.spells[spell];
  if (p.points <= 0) return 'No spell points left. Reach the next level first';
  if (rank >= SPELL_RANKS) return 'Already at the highest rank';
  if (spell === 'execute' && p.level < SPELLS.execute.needs[rank]) return `Needs hero level ${SPELLS.execute.needs[rank]}`;
  return null;
}

function gainXp(s: GameState, p: Player, amount: number) {
  if (p.level >= LEVEL_MAX) return;
  p.xp += amount;
  while (p.level < LEVEL_MAX && p.xp >= xpToNext(p.level)) {
    p.xp -= xpToNext(p.level);
    p.level++;
    p.points++;
    s.events.push({ type: 'level', player: p.id, level: p.level });
  }
  if (p.level >= LEVEL_MAX) p.xp = 0;
}

/** Enemies a spell can touch: units only, never buildings. */
const spellTargets = (s: GameState, hero: Unit) => s.units.filter((o) => o.team !== hero.team && isAlive(o));

/** The enemy Execute would hit when aimed at a point. */
export function executeTarget(s: GameState, hero: Unit, aim: Point): Unit | undefined {
  const near = (o: Unit) => dist(o, aim) - radiusOf(o);
  return spellTargets(s, hero)
    .filter((o) => dist(o, hero) - radiusOf(o) - HERO.radius < SPELLS.execute.range && near(o) < 4 && canSee(s, hero.team, o))
    .sort((a, b) => near(a) - near(b))[0];
}

/** Who a cleave or thrust would hit when aimed at a point. */
export function spellHits(s: GameState, hero: Unit, spell: 'cleave' | 'thrust', aim: Point): Unit[] {
  const a = Math.atan2(aim.x - hero.x, aim.z - hero.z);
  const [dx, dz] = [Math.sin(a), Math.cos(a)];
  return spellTargets(s, hero).filter((o) => {
    const [x, z] = [o.x - hero.x, o.z - hero.z];
    const r = radiusOf(o);
    const ahead = x * dx + z * dz;
    if (spell === 'thrust') return ahead > 0 && ahead - r < SPELLS.thrust.range && Math.abs(x * dz - z * dx) - r < SPELLS.thrust.width / 2;
    const d = Math.hypot(x, z);
    return d - r < SPELLS.cleave.range && (d < r + HERO.radius || Math.acos(Math.min(1, ahead / d)) < SPELLS.cleave.arc / 2);
  });
}

function cast(s: GameState, p: Player, hero: Unit, spell: SpellKind, aim: Point, refuse: (why: string) => void) {
  const rank = p.spells[spell];
  const st = SPELLS[spell];
  if (!rank) return refuse(`${st.name} is not learned yet`);
  if (hero.dash) return;
  if (p.cooldowns[spell] > 0) return refuse(`${st.name} is not ready`);
  if (p.mana < st.mana) return refuse('Not enough mana');
  const target = spell === 'execute' ? executeTarget(s, hero, aim) : undefined;
  if (spell === 'execute' && !target) return refuse('No enemy there in reach');
  p.mana -= st.mana;
  p.cooldowns[spell] = st.cooldown[rank - 1];
  face(hero, target ?? aim);
  if (spell !== 'dash') hero.revealed = REVEAL_SECONDS;
  const [dx, dz] = [Math.sin(hero.facing), Math.cos(hero.facing)];
  const reach = spell === 'dash' ? SPELLS.dash.distance[rank - 1] : SPELLS[spell].range;
  s.events.push({ type: 'cast', player: p.id, spell, x: hero.x, z: hero.z, facing: hero.facing, reach, to: { x: (target ?? aim).x, z: (target ?? aim).z } });

  if (spell === 'dash') hero.dash = { x: dx, z: dz, left: reach };
  else if (target) {
    // The killing blow ignores armor.
    if (target.hp < target.maxHp * SPELLS.execute.below) blows.push({ by: hero, target, damage: Infinity });
    else strike(s, hero, target, target.maxHp * SPELLS.execute.share, false);
  } else if (spell !== 'execute') {
    for (const o of spellHits(s, hero, spell, aim)) strike(s, hero, o, SPELLS[spell].damage[rank - 1] * counter('hero', o.kind), false);
  }
}

/** Dashes pass through units but stop at walls. */
function runDash(u: Unit) {
  const d = u.dash!;
  let go = Math.min(d.left, SPELLS.dash.speed * DT);
  d.left -= go;
  while (go > 0) {
    const n = Math.min(go, 0.4);
    const at = { x: u.x + d.x * n, z: u.z + d.z * n };
    if (isBlocked(at)) { d.left = 0; break; }
    u.x = at.x;
    u.z = at.z;
    go -= n;
  }
  if (d.left > 1e-6) return;
  u.dash = null;
  // Old paths start from the wrong place now.
  u.path = u.order.kind === 'move' ? findPath(u, u.order) : [];
  u.goal = null;
  u.repath = 0;
}

/** Wizard towers reach their own surroundings and the ground around their keep. They aim at whoever has the most company, and the spell lands a moment later. */
function castMeteor(s: GameState, b: Building) {
  const foes = s.units.filter((u) => u.team === enemyOf(b.team) && isAlive(u) && canSee(s, b.team, u)
    && (dist(u, b) - radiusOf(u) < BUILDINGS[b.kind].range || dist(u, BASES[b.team]) < METEOR.keepRange));
  let best: Unit | undefined;
  let most = 0;
  for (const u of foes) {
    const n = foes.filter((o) => dist(o, u) < METEOR.radius).length + (u.kind === 'hero' ? 1.5 : 0);
    if (n > most) { best = u; most = n; }
  }
  if (!best) return;
  b.cooldown = BUILDINGS[b.kind].attackEvery;
  s.meteors.push({ id: s.nextId++, x: best.x, z: best.z, team: b.team, by: b.id, left: METEOR.delay });
}

function dropMeteors(s: GameState) {
  s.meteors = s.meteors.filter((m) => {
    const by = buildingById(s, m.by);
    if (!by) return false; // the wizard fell first
    m.left -= DT;
    if (m.left > 0) return true;
    s.events.push({ type: 'meteor', x: m.x, z: m.z });
    for (const u of s.units) {
      if (u.team !== enemyOf(m.team) || !isAlive(u) || dist(u, m) - radiusOf(u) * 0.5 > METEOR.radius) continue;
      blows.push({ by, target: u, damage: u.kind === 'hero' ? u.maxHp * METEOR.heroShare : Infinity });
    }
    return false;
  });
}

const canTrain = (b: Building, unit: SoldierKind) => (BUILDINGS[b.kind].trains as SoldierKind[]).includes(unit);

function train(s: GameState, p: Player, b: Building, unit: SoldierKind, refuse: (why: string) => void) {
  if (!canTrain(b, unit)) return;
  if (b.queue.length >= QUEUE_MAX) refuse('The queue is full');
  else if (armySize(s, p.id) >= ARMY_MAX) refuse(`Your army is full at ${ARMY_MAX}`);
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
    for (const k of SPELL_KINDS) p.cooldowns[k] = Math.max(0, p.cooldowns[k] - DT);
    const h = heroOf(s, p.id);
    if (!isAlive(h)) continue;
    const share = dist(h, FOUNTAINS[p.team]) < FOUNTAIN.range ? FOUNTAIN.heal * HERO.mana : 0;
    p.mana = Math.min(HERO.mana, p.mana + (HERO.manaRegen + share) * DT);
  }
  sendBuilders(s);
  for (const b of s.buildings) if (isAlive(b) && b.built >= 1) runBuilding(s, b);

  for (const u of s.units) {
    if (u.respawn > 0) {
      u.respawn -= DT;
      if (u.respawn <= 0) revive(s, u);
    }
    if (!isAlive(u)) continue;
    u.cooldown = Math.max(0, u.cooldown - DT);
    u.repath = Math.max(0, u.repath - DT);
    u.revealed = Math.max(0, u.revealed - DT);
    u.working = false;
    for (const k of Object.keys(u.buffs) as BuffKind[]) {
      u.buffs[k]! -= DT;
      if (u.buffs[k]! <= 0) delete u.buffs[k];
    }
    if (isMonster(u)) thinkMonster(s, u);
    else if (u.kind === 'worker') thinkWorker(s, u);
    else if (u.dash) runDash(u);
    else if (u.recall > 0) runRecall(s, u);
    else if (u.kind === 'hero') thinkHero(s, u);
    else thinkSoldier(s, u);
    if (u.kind === 'hero') u.hp = Math.min(u.maxHp, u.hp + healingOf(s, u) * DT);
    if (u.team !== 'neutral' && dist(u, FOUNTAINS[u.team]) < FOUNTAIN.range) {
      u.hp = Math.min(u.maxHp, u.hp + u.maxHp * FOUNTAIN.heal * DT);
    }
  }
  dropMeteors(s);
  landBlows(s);
  separate(s);
  for (const u of s.units) if (isAlive(u)) keepOutOfBuildings(s, u);
  s.units = s.units.filter((u) => isAlive(u) || u.kind === 'hero');
  s.buildings = s.buildings.filter(isAlive);

  s.nodes.forEach((n, i) => {
    if (n.amount > 0) return;
    n.regrow -= DT;
    if (n.regrow <= 0) { n.amount = NODES[i].amount; n.regrow = 0; }
  });
  s.camps.forEach((c, i) => {
    if (s.units.some((u) => u.camp === i)) return;
    if (c.respawn <= 0) c.respawn = CAMP_RESPAWN;
    c.respawn -= DT;
    if (c.respawn <= 0) { c.respawn = 0; fillCamp(s, i); }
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
  s.players[u.owner!].mana = HERO.mana;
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

/** Every unfinished building gets its owner's nearest free worker. */
function sendBuilders(s: GameState) {
  for (const b of s.buildings) {
    if (b.built >= 1 || b.owner === null) continue;
    if (s.units.some((u) => u.order.kind === 'build' && u.order.building === b.id)) continue;
    const free = workersOf(s, b.owner).filter((w) => w.order.kind !== 'build');
    if (!free.length) continue;
    const nearest = free.reduce((a, c) => (dist(c, b) < dist(a, b) ? c : a));
    setOrder(nearest, { kind: 'build', building: b.id });
  }
}

function runBuilding(s: GameState, b: Building) {
  const st = BUILDINGS[b.kind];
  b.cooldown = Math.max(0, b.cooldown - DT);
  if (b.kind === 'wizard' && b.cooldown <= 0) castMeteor(s, b);
  if (st.damage && b.cooldown <= 0) {
    const t = nearestEnemy(s, b, st.range, (o) => !isBuilding(o));
    if (t) {
      b.cooldown = st.attackEvery;
      strike(s, b, t, st.damage * counter(b.kind, t.kind), true);
    }
  }
  if (b.owner === null) return;
  const p = s.players[b.owner];
  if (b.repeat && !b.queue.length) train(s, p, b, b.repeat, () => {});
  if (!b.queue.length) return;
  b.queue[0].left -= DT;
  if (b.queue[0].left > 0) return;
  const { unit } = b.queue.shift()!;
  const lane = LANES[b.lane];
  const toward = lane[firstStop(b, b.lane, b.team)];
  const d = Math.max(1, dist(b, toward));
  const out = st.radius + 2;
  const at = nearestFree({ x: b.x + ((toward.x - b.x) / d) * out, z: b.z + ((toward.z - b.z) / d) * out });
  const u = addUnit(s, unit, b.team, b.owner, at);
  setOrder(u, { kind: 'march', lane: b.lane, next: firstStop(b, b.lane, b.team) });
}

/** The lane point to head for first: the next one towards the enemy from here. */
function firstStop(from: Point, lane: Lane, team: Team): number {
  const points = LANES[lane];
  let near = 0;
  points.forEach((p, i) => { if (dist(p, from) < dist(points[near], from)) near = i; });
  const on = team === 'good' ? 1 : -1;
  const next = Math.max(0, Math.min(points.length - 1, near + on));
  // Skip the nearest point only when it is behind us.
  return dist(from, points[next]) < dist(points[near], points[next]) ? next : near;
}

/** Slide units around buildings. Building spots always leave room to pass. */
function keepOutOfBuildings(s: GameState, u: Unit) {
  for (const b of s.buildings) {
    if (b.kind === 'keep') continue; // path finding already goes around these
    const need = BUILDINGS[b.kind].radius + statsOf(u).radius * 0.8;
    const d = dist(u, b);
    if (d >= need) continue;
    const nx = d > 1e-3 ? (u.x - b.x) / d : 1;
    const nz = d > 1e-3 ? (u.z - b.z) / d : 0;
    // A small sideways nudge, so nobody gets stuck walking straight at it.
    const side = u.id % 2 ? 0.12 : -0.12;
    const at = { x: b.x + (nx - nz * side) * need, z: b.z + (nz + nx * side) * need };
    if (!isBlocked(at)) { u.x = at.x; u.z = at.z; }
    // A stop that is inside the building can never be reached, so drop it.
    while (u.path.length > 0 && dist(u.path[0], b) < need) u.path.shift();
  }
}

// ---------------------------------------------------------------- moving and fighting

function face(u: Unit, p: Point) {
  if (p.x !== u.x || p.z !== u.z) u.facing = Math.atan2(p.x - u.x, p.z - u.z);
}

function walk(s: GameState, u: Unit) {
  let left = speedOf(s, u) * DT;
  while (left > 0 && u.path.length) {
    const next = u.path[0];
    const d = dist(u, next);
    face(u, next);
    if (d <= left) {
      u.x = next.x;
      u.z = next.z;
      u.path.shift();
      left -= d;
    } else {
      u.x += ((next.x - u.x) / d) * left;
      u.z += ((next.z - u.z) / d) * left;
      left = 0;
    }
  }
}

/** Walk until within `reach` of a point. True once there. */
function approach(s: GameState, u: Unit, goal: Point, reach: number): boolean {
  if (dist(u, goal) <= reach) {
    u.path = [];
    return true;
  }
  // Only look again when the target has moved, because long paths are costly to find.
  const moved = !u.goal || dist(u.goal, goal) > 0.5;
  if ((!u.path.length || moved) && u.repath <= 0) {
    // A little inside the reach, so arriving always counts as arrived.
    u.path = findPath(u, goal, reach * 0.95);
    u.goal = { x: goal.x, z: goal.z };
    u.repath = 0.5;
  }
  walk(s, u);
  return false;
}

function fight(s: GameState, u: Unit, target: Unit | Building) {
  const st = statsOf(u);
  if (!approach(s, u, target, st.range + st.radius + radiusOf(target))) return;
  face(u, target);
  if (u.cooldown > 0) return;
  u.cooldown = st.attackEvery;
  strike(s, u, target, damageOf(s, u) * counter(u.kind, target.kind), st.range > 5);
}

function strike(s: GameState, by: Unit | Building, target: Unit | Building, damage: number, ranged: boolean) {
  if (!isBuilding(by) && by.kind === 'hero') by.revealed = REVEAL_SECONDS;
  blows.push({ by, target, damage: damage * (isBuilding(target) ? 1 : damageTaken(s, target)) });
  s.events.push({ type: 'hit', target: target.id, by: by.id, ranged });
}

/** Blows struck this tick. They all land together at the end, so nobody gains by acting first. */
let blows: Array<{ by: Unit | Building; target: Unit | Building; damage: number }> = [];

function landBlows(s: GameState) {
  for (const { by, target, damage } of blows) {
    if (!isAlive(target)) continue;
    target.hp -= damage;
    if (!isBuilding(target)) target.recall = 0;
    if (target.hp <= 0) kill(s, target, by);
    else if (!isBuilding(target) && isMonster(target) && !isBuilding(by) && by.kind === 'hero') rouse(s, target, by);
  }
  blows = [];
}

function kill(s: GameState, t: Unit | Building, by: Unit | Building) {
  t.hp = 0;
  s.events.push({ type: 'death', id: t.id, kind: t.kind, team: t.team, owner: t.owner, by: by.owner, x: t.x, z: t.z });
  const slayer = !isBuilding(by) && by.kind === 'hero' ? by : null;
  if (isBuilding(t)) {
    if (t.kind === 'keep') s.winner = enemyOf(t.team);
    // Anyone's kill pays for a building, because rams do most of that work.
    // Unfinished ones pay nothing, or they would be free gold.
    else if (by.owner !== null && t.built >= 1) earn(s, by.owner, 'gold', BUILDINGS[t.kind].bounty, t);
    return;
  }
  if (by.owner !== null) {
    const xp = isSoldier(t) ? SOLDIERS[t.kind].xp : XP[t.kind as keyof typeof XP];
    gainXp(s, s.players[by.owner], xp * (slayer ? 1 : XP_ARMY_SHARE));
  }
  if (t.kind === 'hero') {
    const p = s.players[t.owner!];
    p.deaths++;
    t.respawn = Math.min(HERO.respawnMax, HERO.respawn + (HERO.respawnPerMinute * s.tick * DT) / 60);
    t.carry = null;
    t.buffs = {};
    t.dash = null;
    t.recall = 0;
    t.revealed = 0;
    setOrder(t, { kind: 'idle' });
    if (by.owner !== null) {
      s.players[by.owner].kills++;
      earn(s, by.owner, 'gold', HERO.bounty, t);
    }
    return;
  }
  // Only a hero's own final blow pays for ordinary kills.
  if (!slayer) return;
  const bounty = t.kind === 'worker' ? 10 : (STATS[t.kind] as { bounty: number }).bounty;
  earn(s, slayer.owner!, 'gold', bounty, t);
  const buff = t.camp === null ? null : CAMPS[t.camp].buff;
  if (buff && !s.units.some((o) => o.camp === t.camp && isAlive(o))) {
    const lucky = buff === 'ogre' ? s.players.filter((p) => p.team === slayer.team) : [s.players[slayer.owner!]];
    for (const p of lucky) {
      const h = heroOf(s, p.id);
      if (!isAlive(h)) continue;
      h.buffs[buff] = BUFFS[buff].seconds;
      s.events.push({ type: 'buff', player: p.id, buff });
    }
  }
}

/** The closest enemy in sight whose edge is within range. Camp monsters and lane armies ignore each other. */
function nearestEnemy(s: GameState, u: Unit | Building, range: number, wanted: (t: Unit | Building) => boolean = () => true) {
  let best: Unit | Building | undefined;
  let bestD = range;
  const consider = (o: Unit | Building) => {
    if (o.team === u.team || !isAlive(o) || !wanted(o)) return;
    const d = dist(u, o) - radiusOf(o);
    if (d < bestD && canSee(s, u.team, o)) { best = o; bestD = d; }
  };
  const neutralSeen = !isBuilding(u) && u.kind === 'hero';
  for (const o of s.units) if (neutralSeen || o.team !== 'neutral') consider(o);
  if (u.team !== 'neutral') for (const b of s.buildings) consider(b);
  return best;
}

function thinkHero(s: GameState, u: Unit) {
  const o = u.order;
  if (o.kind === 'move') {
    walk(s, u);
    if (!u.path.length) setOrder(u, { kind: 'idle' });
  } else if (o.kind === 'attack') {
    const t = targetById(s, o.target);
    if (!t || !isAlive(t)) setOrder(u, { kind: 'idle' });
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
  } else {
    // Striking gives away a hero in tall grass, so they wait for an order.
    const lurking = isHidden(s, u);
    const t = nearestEnemy(s, u, HERO.aggro, (e) => !lurking || e.team === 'neutral');
    if (t) setOrder(u, { kind: 'attack', target: t.id });
  }
}

/** Lane units march along their lane and fight whatever enemy they meet. */
function thinkSoldier(s: GameState, u: Unit) {
  const st = SOLDIERS[u.kind as SoldierKind];
  const o = u.order;
  if (o.kind !== 'march') return;
  const current = u.target === null ? undefined : targetById(s, u.target);
  let target = current && isAlive(current) && canSee(s, u.team, current) && dist(u, current) - radiusOf(current) < st.aggro + 6 ? current : undefined;
  // Look around a few times a second, and always prefer enemies that can fight back over walls.
  if (!target || (isBuilding(target) && u.kind !== 'ram' && (s.tick + u.id) % 8 === 0)) {
    const unit = u.kind === 'ram' ? undefined : nearestEnemy(s, u, st.aggro, (t) => !isBuilding(t));
    target = unit ?? target ?? nearestEnemy(s, u, st.aggro, isBuilding);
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
  if (!u.job) return;
  const o = u.order;
  const node = o.kind === 'gather' ? o.node : null;
  const usable = node !== null && NODES[node].res === u.job && s.nodes[node].amount > 0 && !isGuarded(s, node);
  if (!usable) {
    const next = pickNode(s, u, u.job);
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
  return s.units.some((u) => isMonster(u) && isAlive(u) && dist(u, NODES[node]) < GUARD_RADIUS);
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

/**
 * The best node with something left and no monsters: close to a drop-off, then close to the unit.
 * With `near`, the closest one to that spot instead. Otherwise only on the unit's own half.
 */
function pickNode(s: GameState, u: Unit, res: Resource, near?: Point): number | null {
  const team = u.team as Team;
  let best: number | null = null;
  let bestScore = near ? 40 : Infinity;
  NODES.forEach((n, i) => {
    if (n.res !== res || s.nodes[i].amount <= 0) return;
    if (!near && dist(n, BASES[team]) > dist(n, BASES[enemyOf(team)])) return;
    const score = near ? dist(n, near) : dist(n, dropOff(s, team, n)) + dist(n, u) * 0.3;
    if (score < bestScore && !isGuarded(s, i)) { best = i; bestScore = score; }
  });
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
    if (u.carry) earn(s, u.owner!, u.carry.res, u.carry.amount, u);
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
  const rate = st.gatherPerSecond * (spot.rich ? RICH_MULTIPLIER : 1);
  const take = Math.min(rate * DT, n.amount, st.carry - have);
  n.amount -= take;
  if (n.amount < 1e-6) { n.amount = 0; n.regrow = NODE[spot.res].regrow; }
  u.carry = { res: spot.res, amount: have + take };
  if (u.carry.amount >= st.carry - 1e-6) u.carry.amount = st.carry;
}

/** A struck camp turns on the hero, so nobody can wear it down from out of its sight. */
function rouse(s: GameState, struck: Unit, by: Unit) {
  if (struck.order.kind !== 'idle') return;
  for (const g of s.units) if (g.camp === struck.camp && isAlive(g) && g.order.kind === 'idle') setOrder(g, { kind: 'attack', target: by.id });
}

/** Camp monsters only care about heroes, and give up if led too far from home. */
function thinkMonster(s: GameState, u: Unit) {
  const st = STATS[u.kind as MonsterKind];
  const home = CAMPS[u.camp!];
  if (u.order.kind === 'move') { // heading home after a chase, healing up
    u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.25 * DT);
    if (approach(s, u, home, 2.5)) setOrder(u, { kind: 'idle' });
    return;
  }
  const o = u.order;
  const t = o.kind === 'attack' ? unitById(s, o.target) : nearestEnemy(s, u, st.aggro, (x) => x.kind === 'hero');
  if (t && !isBuilding(t) && isAlive(t) && dist(t, home) < st.leash) {
    if (o.kind !== 'attack') {
      // The whole camp joins in.
      for (const g of s.units) if (g.camp === u.camp && g.order.kind === 'idle') setOrder(g, { kind: 'attack', target: t.id });
    }
    fight(s, u, t);
  } else if (o.kind === 'attack') {
    setOrder(u, { kind: 'move', x: home.x, z: home.z });
  }
}

/** Nudge overlapping units apart. Workers pass through each other so they never jam. */
function separate(s: GameState) {
  const us = s.units.filter((u) => isAlive(u) && u.kind !== 'worker');
  for (let i = 0; i < us.length; i++) {
    for (let j = i + 1; j < us.length; j++) {
      const a = us[i];
      const b = us[j];
      const need = statsOf(a).radius + statsOf(b).radius;
      if (Math.abs(a.x - b.x) >= need || Math.abs(a.z - b.z) >= need) continue;
      const d = dist(a, b);
      if (d >= need) continue;
      const nx = d > 1e-4 ? (a.x - b.x) / d : 1;
      const nz = d > 1e-4 ? (a.z - b.z) / d : 0;
      const push = Math.min(need - d, 0.2) / 2;
      const na = { x: a.x + nx * push, z: a.z + nz * push };
      const nb = { x: b.x - nx * push, z: b.z - nz * push };
      if (!isBlocked(na)) { a.x = na.x; a.z = na.z; }
      if (!isBlocked(nb)) { b.x = nb.x; b.z = nb.z; }
    }
  }
}

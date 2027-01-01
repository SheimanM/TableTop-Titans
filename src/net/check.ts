// Nothing another browser sends is trusted. Commands are rebuilt from checked parts, and a whole
// match state is only accepted when every field holds something the rules could have put there.

import { POTIONS, TOWER_KIT, ITEM_KINDS, BOSSES, BUFFS, BUILDABLE, BUILDINGS, HIRES, LEVELS, LEVEL_MAX, QUEUE_MAX, RESOURCES, SOLDIERS, WORKER, isBoss, isLoadout } from '../sim/balance';
import { BODY, CALM, GEAR, GEAR_KINDS, RESTS } from '../sim/gear';
import { TEAM_SIZES, claimOf, takesKits, type Command, type GameState } from '../sim/game';
import type { Loaded } from './room';
import { CAMPS, HALF, LANES, NODES } from '../sim/map';
import { FX, PETS, SLOTS, SPELL_RANKS, WARDENS, WARDEN_IDS, wardenOf, type WardenId } from '../sim/wardens';

const TEAMS = ['good', 'evil'] as const;
const LANE_NAMES = ['top', 'bottom'] as const;
const SOLDIER_KINDS = Object.keys(SOLDIERS) as Array<keyof typeof SOLDIERS>;
const PET_KINDS = Object.keys(PETS);
const OUTPOSTS: readonly string[] = ['mercs', 'raiders', 'guardhouse', 'supplies'];
const BUILDING_KINDS = Object.keys(BUILDINGS) as Array<keyof typeof BUILDINGS>;

/** Plain text only: a number or an object here never becomes a name. */
export const cleanName = (raw: unknown) =>
  (typeof raw === 'string' ? raw.slice(0, 200) : '').replace(/[^\p{L}\p{N} ._'-]/gu, '').trim().slice(0, 16) || 'Player';

export type ChatTo = 'team' | 'all';
export const isChatTo = (raw: unknown): raw is ChatTo => raw === 'team' || raw === 'all';
export const CHAT_LONGEST = 120;
/** One line of plain text, or null when nothing is left of it. Signs like < are fine, because the chat never reads a message as HTML. */
export const cleanChat = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const text = raw.slice(0, CHAT_LONGEST * 4).normalize('NFC')
    .replace(/[\p{Cf}\p{Cs}]/gu, '') // invisible signs, such as those that turn the writing direction around
    .replace(/[\p{C}\p{Z}]+/gu, ' ')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1'); // accents piled up over other lines
  return [...text].slice(0, CHAT_LONGEST).join('').trim() || null;
};

/** How far everyone is with loading, or null when that isn't what it is. */
export const cleanLoading = (raw: unknown, players: number): Loaded[] | null =>
  Array.isArray(raw) && raw.length === players
    ? raw.map((l) => (l === 'computer' || l === 'away' ? l : typeof l === 'number' ? Math.max(0, Math.min(1, l)) || 0 : 0))
    : null;

/** Rebuild a command, or return null. Cleaning a clean command changes nothing. */
export function cleanCommand(raw: unknown, player: number): Command | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const c = raw as Record<string, unknown>;
  const id = (k: string) => (Number.isSafeInteger(c[k]) ? (c[k] as number) : null);
  const spot = (k: string) => {
    const v = c[k];
    // Aiming a little off the map is normal. Far off it is not, and huge numbers break sums.
    return typeof v === 'number' && Number.isFinite(v) ? Math.max(-HALF * 4, Math.min(HALF * 4, v)) + 0 : null;
  };
  const one = <T extends string>(k: string, list: readonly T[]) => list.find((v) => v === c[k]) ?? null;
  const crew = () => {
    const v = c.workers;
    return Array.isArray(v) && v.length > 0 && v.length <= WORKER.max && v.every((n) => Number.isSafeInteger(n)) ? (v.slice() as number[]) : null;
  };
  const [x, z] = [spot('x'), spot('z')];
  switch (c.type) {
    case 'stop': case 'recall': case 'trainWorker': return { player, type: c.type };
    case 'auto': return typeof c.on === 'boolean' ? { player, type: 'auto', on: c.on } : null;
    case 'move': return x === null || z === null ? null : { player, type: 'move', x, z };
    case 'attack': { const target = id('target'); return target === null ? null : { player, type: 'attack', target }; }
    case 'gather': { const node = id('node'); return node === null || !NODES[node] ? null : { player, type: 'gather', node }; }
    case 'assignWorker': { const job = one('job', RESOURCES); return job && { player, type: 'assignWorker', job }; }
    case 'sendWorkers': { const workers = crew(); return !workers || x === null || z === null ? null : { player, type: 'sendWorkers', workers, x, z }; }
    case 'workersGather': { const [workers, node] = [crew(), id('node')]; return !workers || node === null || !NODES[node] ? null : { player, type: 'workersGather', workers, node }; }
    case 'build': {
      const kind = one('kind', BUILDABLE);
      const lane = one('lane', LANE_NAMES);
      return !kind || x === null || z === null ? null : { player, type: 'build', kind, x, z, ...(lane && { lane }) };
    }
    case 'buy': { const item = one('item', ITEM_KINDS); return item && { player, type: 'buy', item }; }
    case 'sell': { const slot = one('slot', BODY); return slot && { player, type: 'sell', slot }; }
    case 'use': { const target = id('target'); return target === null ? null : { player, type: 'use', target }; }
    case 'drink': { const potion = id('potion'); return potion === null || !POTIONS[potion] ? null : { player, type: 'drink', potion }; }
    case 'learn': { const spell = one('spell', SLOTS); return spell && { player, type: 'learn', spell }; }
    case 'hold': return typeof c.on === 'boolean' ? { player, type: 'hold', on: c.on } : null;
    case 'cast': { const spell = one('spell', SLOTS); return !spell || x === null || z === null ? null : { player, type: 'cast', spell, x, z }; }
  }
  const building = id('building');
  if (building === null) return null;
  const unit = one('unit', SOLDIER_KINDS);
  if (c.type === 'train') return unit && { player, type: 'train', building, unit };
  if (c.type === 'hire') return unit && { player, type: 'hire', building, unit, ...(c.now === true ? { now: true } : {}) };
  if (c.type === 'raid') { const target = id('target'); return target === null ? null : { player, type: 'raid', building, target }; }
  if (c.type === 'improve') return { player, type: 'improve', building };
  if (c.type === 'repeat') return { player, type: 'repeat', building, unit };
  if (c.type === 'setLane') { const lane = one('lane', LANE_NAMES); return lane && { player, type: 'setLane', building, lane }; }
  return null;
}

/**
 * Only the last walk of a tick counts, for a warden and for each worker. Finding a way is slow, so the earlier ones are left out:
 * otherwise a few hundred orders in one tick would stop the match for everyone. Thinning a thin list changes nothing.
 */
export function thin(all: readonly Command[]): Command[] {
  const sent = new Map<number, { walks: boolean; workers: Set<number> }>();
  const out: Command[] = [];
  for (let i = all.length - 1; i >= 0; i--) {
    const c = all[i];
    let p = sent.get(c.player);
    if (!p) sent.set(c.player, (p = { walks: false, workers: new Set() }));
    if (c.type === 'move') {
      if (p.walks) continue;
      p.walks = true;
    } else if (c.type === 'sendWorkers' || c.type === 'workersGather') {
      const { workers } = p;
      const left = [...new Set(c.workers)].filter((id) => !workers.has(id));
      if (!left.length) continue;
      for (const id of left) workers.add(id);
      out.push({ ...c, workers: left });
      continue;
    }
    out.push(c);
  }
  return out.reverse();
}

// ---------------------------------------------------------------- whole states

type Check = (v: unknown) => boolean;
const num = (lo: number, hi: number): Check => (v) => typeof v === 'number' && v >= lo && v <= hi;
const int = (lo: number, hi: number): Check => (v) => Number.isInteger(v) && num(lo, hi)(v);
const word = (list: readonly string[]): Check => (v) => typeof v === 'string' && list.includes(v);
const bool: Check = (v) => typeof v === 'boolean';
const maybe = (check: Check): Check => (v) => v === null || check(v);
const list = (check: Check, min: number, max: number): Check => (v) => Array.isArray(v) && v.length >= min && v.length <= max && v.every(check);
/** Exactly these fields. The type makes a new field in the rules fail to build until it is checked here. */
const obj = <T>(fields: { [K in keyof T]-?: Check }): Check => (v) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const names = Object.keys(fields);
  return Object.keys(v).length === names.length
    && names.every((k) => Object.hasOwn(v, k) && fields[k as keyof T]((v as Record<string, unknown>)[k]));
};
const each = <K extends string>(names: readonly K[], check: Check): Check =>
  obj<Record<string, unknown>>(Object.fromEntries(names.map((n) => [n, check])));

type Of<K extends keyof GameState> = GameState[K] extends Array<infer T> ? T : never;
type UnitState = Of<'units'>;

const ID = int(1, 1e9);
const AT = num(-HALF * 4, HALF * 4);
const SECONDS = num(-1, 1000);
const AMOUNT = num(0, 1e9);
const STOCK = each(RESOURCES, AMOUNT);
const POINT = obj<{ x: number; z: number }>({ x: AT, z: AT });
const PLAYERS_MAX = TEAM_SIZES[TEAM_SIZES.length - 1] * 2;
const OWNER = int(0, PLAYERS_MAX - 1);

const ORDERS: Record<UnitState['order']['kind'], Check> = {
  idle: obj({ kind: word(['idle']) }),
  move: obj({ kind: word(['move']), x: AT, z: AT }),
  attack: obj({ kind: word(['attack']), target: ID }),
  gather: obj({ kind: word(['gather']), node: int(0, NODES.length - 1) }),
  build: obj({ kind: word(['build']), building: ID }),
  raid: obj({ kind: word(['raid']), target: ID, home: ID }),
  march: (v) => {
    const o = v as { lane: 'top' | 'bottom'; next: number };
    return obj({ kind: word(['march']), lane: word(LANE_NAMES), next: int(0, 1000), wave: bool })(v) && o.next < LANES[o.lane].length;
  },
};
const LAND = obj<{ slot: string; rank: number }>({ slot: word(SLOTS), rank: int(1, SPELL_RANKS) });
const fx: Check = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)
  && Object.entries(v).every(([k, e]) => (FX as readonly string[]).includes(k) && obj({ left: SECONDS, power: num(0, 1e4), by: int(0, 1e9) })(e));
const order: Check = (v) => {
  const kind = (v as { kind?: unknown } | null)?.kind;
  return typeof kind === 'string' && Object.hasOwn(ORDERS, kind) && ORDERS[kind as keyof typeof ORDERS](v);
};
const buffs: Check = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)
  && Object.entries(v).every(([k, left]) => Object.hasOwn(BUFFS, k) && SECONDS(left));

const UNIT = obj<UnitState>({
  id: ID, kind: word(['hero', 'worker', 'goblin', 'brute', 'lookout', ...Object.keys(BOSSES), ...SOLDIER_KINDS, ...PET_KINDS]), team: word([...TEAMS, 'neutral']), owner: maybe(OWNER),
  x: AT, z: AT, facing: num(-7, 7), hp: num(-1e6, 1e6), maxHp: num(1, 1e6), order, path: list(POINT, 0, 2000),
  repath: SECONDS, goal: maybe(POINT), cooldown: SECONDS, respawn: SECONDS,
  carry: maybe(obj({ res: word(RESOURCES), amount: num(0, 1000) })), returning: bool, working: bool, job: maybe(word(RESOURCES)), post: maybe(POINT),
  camp: maybe(int(0, CAMPS.length - 1)), target: maybe(ID), buffs,
  dash: maybe(obj({ x: num(-1.01, 1.01), z: num(-1.01, 1.01), left: num(-1, 100), speed: num(0, 100), land: maybe(LAND) })), recall: SECONDS, revealed: SECONDS, fired: int(0, 1),
  swing: maybe(obj({ target: ID, left: num(-1, 10), struck: bool })),
  fx, warden: maybe(word(WARDEN_IDS)),
});
const BUILDING = obj<Of<'buildings'>>({
  id: ID, kind: word(BUILDING_KINDS), team: word([...TEAMS, 'neutral']), owner: maybe(OWNER), x: AT, z: AT, hp: num(-1e6, 1e6), built: num(0, 1), level: int(0, Math.max(LEVELS.costs.length, TOWER_KIT.most)),
  lane: word(LANE_NAMES), queue: list(obj({ unit: word(SOLDIER_KINDS), left: SECONDS }), 0, QUEUE_MAX), repeat: maybe(word(SOLDIER_KINDS)), cooldown: SECONDS, charges: int(0, HIRES.charges),
  claim: maybe(num(-1, 1)), camp: maybe(int(0, CAMPS.length - 1)),
});
/** Every place on the body, with nothing where it doesn't belong. */
const gear: Check = (v) => each(BODY, maybe(word(GEAR_KINDS)))(v)
  && BODY.every((k) => { const g = (v as GameState['players'][number]['gear'])[k]; return !g || GEAR[g].slot === k; });
const potions: Check = (v) => list(SECONDS, POTIONS.length, POTIONS.length)(v) && POTIONS.every((o, i) => (v as number[])[i] >= 0 && (v as number[])[i] <= o.refill);
const PLAYER = obj<Of<'players'>>({
  id: OWNER, team: word(TEAMS), heroId: ID, training: list(SECONDS, 0, WORKER.max),
  ready: list(obj({ unit: word(SOLDIER_KINDS), count: int(1, 12), from: ID, lane: word(LANE_NAMES) }), 0, 200), hold: bool, gear, rests: obj({ wind: num(0, RESTS.wind), ward: num(0, RESTS.ward), veil: num(0, RESTS.veil) }), calm: num(0, CALM), potions, kits: int(0, TOWER_KIT.stack),
  gathered: STOCK, spent: STOCK, kills: int(0, 1e6), deaths: int(0, 1e6), assists: int(0, 1e6), soldiers: int(0, 1e6), workers: int(0, 1e6), lately: list(int(0, 1.1e8), 1, PLAYERS_MAX), mana: num(0, 1e4), kept: num(0, 1e4),
  level: int(1, LEVEL_MAX), xp: num(0, 1e6), points: int(0, LEVEL_MAX), warden: word(WARDEN_IDS), mercs: isLoadout, spells: each(SLOTS, int(0, SPELL_RANKS)), cooldowns: each(SLOTS, SECONDS),
  busy: maybe(obj({ slot: word(SLOTS), left: num(0, 10), prey: maybe(ID) })), next: maybe(obj({ slot: word(SLOTS), x: AT, z: AT })), auto: bool,
});
const STATE = obj<GameState>({
  tick: int(0, 1e8), nextId: ID, winner: maybe(word(TEAMS)), players: list(PLAYER, 1, PLAYERS_MAX), stock: each(TEAMS, STOCK),
  gems: each(TEAMS, int(0, 1e6)), bosses: int(0, 1e6),
  units: list(UNIT, 1, 900), buildings: list(BUILDING, 0, 500),
  meteors: list(obj<Of<'meteors'>>({ id: ID, x: AT, z: AT, team: word(TEAMS), by: ID, left: SECONDS }), 0, 50),
  shots: list(obj<Of<'shots'>>({
    id: ID, x: AT, z: AT, by: ID, player: OWNER, slot: word(SLOTS), rank: int(1, SPELL_RANKS),
    dx: num(-1.01, 1.01), dz: num(-1.01, 1.01), left: num(-1, 500), wait: SECONDS, hit: list(ID, 0, 500), extra: num(0, 1e4),
  }), 0, 100),
  zones: list(obj<Of<'zones'>>({
    id: ID, x: AT, z: AT, by: ID, player: OWNER, slot: word(SLOTS), rank: int(1, SPELL_RANKS), lands: bool, left: SECONDS, wait: SECONDS, turn: num(-7, 7), tail: bool,
  }), 0, 100),
  nodes: list(obj({ amount: num(0, 1e5) }), NODES.length, NODES.length),
  camps: list(obj({ respawn: SECONDS, cleared: bool }), CAMPS.length, CAMPS.length),
  events: list(() => false, 0, 0),
});

/** Everyone who can be on a player's side. The models of anybody else were never loaded, and drawing them would stop the page. */
const serves = (p: GameState['players'][number], kind: string) =>
  kind === 'hero' || kind === 'worker' || kind === 'raider' || TRAINED.has(kind) || (p.mercs as readonly string[]).includes(kind) || SLOTS.some((k) => wardenOf(p.warden).abilities[k].summon?.kind === kind);
const TRAINED = new Set<string>(Object.values(BUILDINGS).flatMap((b) => b.trains));

/** Whether a state can be a later moment of the same match. The wardens and mercenaries of a match never change. */
export const isSameMatch = (a: GameState, b: GameState) => a.players.length === b.players.length
  && a.players.every((p, i) => { const q = b.players[i]; return p.team === q.team && p.warden === q.warden && p.mercs.every((m, k) => m === q.mercs[k]); });

/** True when a state from another browser is safe to run and to draw. */
export function isGameState(raw: unknown): raw is GameState {
  if (!STATE(raw)) return false;
  const s = raw as GameState;
  // Newer ones stand further back, which is how the rules find them.
  const inOrder = (l: ReadonlyArray<{ id: number }>) => l.every((t, i) => !i || l[i - 1].id < t.id);
  if (!inOrder(s.units) || !inOrder(s.buildings)) return false;
  const ids = [...s.units, ...s.buildings].map((t) => t.id);
  if (new Set(ids).size !== ids.length || ids.some((id) => id >= s.nextId)) return false;
  // Whatever flies or lies on the ground must come from an ability that makes such things.
  const made = (m: { player: number; slot: 'q' | 'w' | 'e' | 'r' }) => { const p = s.players[m.player]; return p && wardenOf(p.warden).abilities[m.slot]; };
  const throwable = (m: (typeof s.shots)[number]) => {
    const a = made(m);
    if (a?.shape?.kind === 'one') return !!a.shape.speed && m.wait <= (a.windup ?? 0);
    return a?.shape?.kind === 'shot' ? m.wait <= (a.windup ?? 0) : (a?.shape?.kind === 'arc' || a?.shape?.kind === 'line' || a?.shape?.kind === 'nova') && m.wait > 0 && m.wait <= (a.windup ?? 0);
  };
  if (!s.shots.every(throwable) || !s.zones.every((z) => (z.lands ? made(z)?.shape?.kind === 'area' || !!made(z)?.zone?.after : !!made(z)?.zone || !!made(z)?.trap || !!made(z)?.wall || !!made(z)?.drops))) return false;
  const ownerFits = (t: { owner: number | null; team: string }) => t.owner === null || s.players[t.owner]?.team === t.team;
  if (!TEAMS.every((t) => s.players.some((p) => p.team === t)) && s.players.length > 1) return false;
  return s.players.every((p, i) => p.id === i && p.ready.every((r) => (p.mercs as readonly string[]).includes(r.unit) || TRAINED.has(r.unit)) && p.lately.length === s.players.length && (!p.busy || p.busy.left <= wardenOf(p.warden).abilities[p.busy.slot].takes) && s.units.some((u) => u.id === p.heroId && u.kind === 'hero' && u.owner === i && u.warden === p.warden))
    && s.units.every((u) => {
      if (!ownerFits(u)) return false;
      const hero = u.kind === 'hero';
      if (u.post && u.kind !== 'worker') return false;
      if (!hero && (u.respawn !== 0 || u.warden !== null || u.dash?.land || u.recall !== 0 || Object.keys(u.buffs).length)) return false;
      // Monsters belong to a camp and nobody else does. Everyone else has an owner.
      if (u.kind === 'lookout') return u.camp !== null && CAMPS[u.camp].outpost === 'guardhouse' && u.owner === null;
      if (u.camp !== null) return (CAMPS[u.camp].kind === 'boss' ? isBoss(u.kind) : CAMPS[u.camp].crew?.some((k) => k === u.kind) ?? u.kind === CAMPS[u.camp].kind) && u.team === 'neutral' && u.owner === null;
      if (u.kind === 'goblin' || isBoss(u.kind) || u.kind === 'brute') return false;
      return u.owner !== null && serves(s.players[u.owner], u.kind) && (!hero || s.players[u.owner].heroId === u.id);
    })
    // Only halfway wizard towers and outposts can be claimed, and only they can be nobody's.
    && s.buildings.every((b) => ownerFits(b) && [...b.queue.map((q) => q.unit), ...(b.repeat ? [b.repeat] : [])].every((k) => (BUILDINGS[b.kind].trains as readonly string[]).includes(k)) && (b.level === 0 || b.kind === 'barracks' || (takesKits(b.kind) && b.level <= TOWER_KIT.most && b.team !== 'neutral')) && (b.claim === null ? b.team !== 'neutral' : b.owner === null && (b.kind === 'guardhouse' || !!claimOf(b.kind)))
      && (b.camp === null ? !OUTPOSTS.includes(b.kind) : CAMPS[b.camp].outpost === b.kind && b.claim !== null))
    && CAMPS.every((c) => s.buildings.filter((b) => b.camp === c.id).length <= 1);
}

/** A warden someone chose, or null for a surprise. */
export const cleanWarden = (raw: unknown): WardenId | null => (typeof raw === 'string' && Object.hasOwn(WARDENS, raw) ? (raw as WardenId) : null);

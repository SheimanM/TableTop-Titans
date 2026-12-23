// Nothing another browser sends is trusted. Commands are rebuilt from checked parts, and a whole
// match state is only accepted when every field holds something the rules could have put there.

import { BUFFS, BUILDABLE, BUILDINGS, LEVEL_MAX, QUEUE_MAX, RESOURCES, SOLDIERS, SPELL_KINDS, SPELL_RANKS, UPGRADES, UPGRADE_MAX, WORKER } from '../sim/balance';
import type { Command, GameState } from '../sim/game';
import { CAMPS, HALF, LANES, NODES } from '../sim/map';

const TEAMS = ['good', 'evil'] as const;
const LANE_NAMES = ['top', 'bottom'] as const;
const SOLDIER_KINDS = Object.keys(SOLDIERS) as Array<keyof typeof SOLDIERS>;
const UPGRADE_KINDS = Object.keys(UPGRADES) as Array<keyof typeof UPGRADES>;
const BUILDING_KINDS = Object.keys(BUILDINGS) as Array<keyof typeof BUILDINGS>;

/** Plain text only: a number or an object here never becomes a name. */
export const cleanName = (raw: unknown) =>
  (typeof raw === 'string' ? raw.slice(0, 200) : '').replace(/[^\p{L}\p{N} ._'-]/gu, '').trim().slice(0, 16) || 'Player';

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
  const [x, z] = [spot('x'), spot('z')];
  switch (c.type) {
    case 'stop': case 'recall': case 'trainWorker': return { player, type: c.type };
    case 'move': return x === null || z === null ? null : { player, type: 'move', x, z };
    case 'attack': { const target = id('target'); return target === null ? null : { player, type: 'attack', target }; }
    case 'gather': { const node = id('node'); return node === null || !NODES[node] ? null : { player, type: 'gather', node }; }
    case 'assignWorker': { const job = one('job', RESOURCES); return job && { player, type: 'assignWorker', job }; }
    case 'build': {
      const kind = one('kind', BUILDABLE);
      const lane = one('lane', LANE_NAMES);
      return !kind || x === null || z === null ? null : { player, type: 'build', kind, x, z, ...(lane && { lane }) };
    }
    case 'upgrade': { const kind = one('kind', UPGRADE_KINDS); return kind && { player, type: 'upgrade', kind }; }
    case 'learn': { const spell = one('spell', SPELL_KINDS); return spell && { player, type: 'learn', spell }; }
    case 'cast': { const spell = one('spell', SPELL_KINDS); return !spell || x === null || z === null ? null : { player, type: 'cast', spell, x, z }; }
  }
  const building = id('building');
  if (building === null) return null;
  const unit = one('unit', SOLDIER_KINDS);
  if (c.type === 'train') return unit && { player, type: 'train', building, unit };
  if (c.type === 'repeat') return { player, type: 'repeat', building, unit };
  if (c.type === 'setLane') { const lane = one('lane', LANE_NAMES); return lane && { player, type: 'setLane', building, lane }; }
  return null;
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
const OWNER = int(0, 3);

const ORDERS: Record<UnitState['order']['kind'], Check> = {
  idle: obj({ kind: word(['idle']) }),
  move: obj({ kind: word(['move']), x: AT, z: AT }),
  attack: obj({ kind: word(['attack']), target: ID }),
  gather: obj({ kind: word(['gather']), node: int(0, NODES.length - 1) }),
  build: obj({ kind: word(['build']), building: ID }),
  march: (v) => {
    const o = v as { lane: 'top' | 'bottom'; next: number };
    return obj({ kind: word(['march']), lane: word(LANE_NAMES), next: int(0, 1000) })(v) && o.next < LANES[o.lane].length;
  },
};
const order: Check = (v) => {
  const kind = (v as { kind?: unknown } | null)?.kind;
  return typeof kind === 'string' && Object.hasOwn(ORDERS, kind) && ORDERS[kind as keyof typeof ORDERS](v);
};
const buffs: Check = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)
  && Object.entries(v).every(([k, left]) => Object.hasOwn(BUFFS, k) && SECONDS(left));

const UNIT = obj<UnitState>({
  id: ID, kind: word(['hero', 'worker', 'goblin', 'ogre', ...SOLDIER_KINDS]), team: word([...TEAMS, 'neutral']), owner: maybe(OWNER),
  x: AT, z: AT, facing: num(-7, 7), hp: num(-1e6, 1e6), maxHp: num(1, 1e6), order, path: list(POINT, 0, 2000),
  repath: SECONDS, goal: maybe(POINT), cooldown: SECONDS, respawn: SECONDS,
  carry: maybe(obj({ res: word(RESOURCES), amount: num(0, 1000) })), returning: bool, working: bool, job: maybe(word(RESOURCES)),
  camp: maybe(int(0, CAMPS.length - 1)), target: maybe(ID), buffs,
  dash: maybe(obj({ x: num(-1.01, 1.01), z: num(-1.01, 1.01), left: num(-1, 100) })), recall: SECONDS, revealed: SECONDS,
});
const BUILDING = obj<Of<'buildings'>>({
  id: ID, kind: word(BUILDING_KINDS), team: word(TEAMS), owner: maybe(OWNER), x: AT, z: AT, hp: num(-1e6, 1e6), built: num(0, 1),
  lane: word(LANE_NAMES), queue: list(obj({ unit: word(SOLDIER_KINDS), left: SECONDS }), 0, QUEUE_MAX), repeat: maybe(word(SOLDIER_KINDS)), cooldown: SECONDS,
});
const PLAYER = obj<Of<'players'>>({
  id: OWNER, team: word(TEAMS), heroId: ID, training: list(SECONDS, 0, WORKER.max), upgrades: each(UPGRADE_KINDS, int(0, UPGRADE_MAX)),
  gathered: STOCK, spent: STOCK, kills: int(0, 1e6), deaths: int(0, 1e6), mana: num(0, 1e4),
  level: int(1, LEVEL_MAX), xp: num(0, 1e6), points: int(0, LEVEL_MAX), spells: each(SPELL_KINDS, int(0, SPELL_RANKS)), cooldowns: each(SPELL_KINDS, SECONDS),
});
const STATE = obj<GameState>({
  tick: int(0, 1e8), nextId: ID, winner: maybe(word(TEAMS)), players: list(PLAYER, 1, 4), stock: each(TEAMS, STOCK),
  units: list(UNIT, 1, 500), buildings: list(BUILDING, 0, 500),
  meteors: list(obj<Of<'meteors'>>({ id: ID, x: AT, z: AT, team: word(TEAMS), by: ID, left: SECONDS }), 0, 50),
  nodes: list(obj({ amount: num(0, 1e5), regrow: SECONDS }), NODES.length, NODES.length),
  camps: list(obj({ respawn: SECONDS }), CAMPS.length, CAMPS.length),
  events: list(() => false, 0, 0),
});

/** True when a state from another browser is safe to run and to draw. */
export function isGameState(raw: unknown): raw is GameState {
  if (!STATE(raw)) return false;
  const s = raw as GameState;
  const ids = [...s.units, ...s.buildings].map((t) => t.id);
  if (new Set(ids).size !== ids.length || ids.some((id) => id >= s.nextId)) return false;
  const ownerFits = (t: { owner: number | null; team: string }) => t.owner === null || s.players[t.owner]?.team === t.team;
  return s.players.every((p, i) => p.id === i && s.units.some((u) => u.id === p.heroId && u.kind === 'hero' && u.owner === i))
    && s.units.every((u) => {
      if (!ownerFits(u)) return false;
      const hero = u.kind === 'hero';
      if (!hero && (u.respawn !== 0 || u.dash || u.recall !== 0 || u.revealed !== 0 || Object.keys(u.buffs).length)) return false;
      // Monsters belong to a camp and nobody else does. Everyone else has an owner.
      if (u.kind === 'goblin' || u.kind === 'ogre') return u.camp !== null && u.team === 'neutral' && u.owner === null;
      return u.camp === null && u.owner !== null && (!hero || s.players[u.owner].heroId === u.id);
    })
    && s.buildings.every(ownerFits);
}

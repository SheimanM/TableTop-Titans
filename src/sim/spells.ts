// How abilities work. wardens.ts says what each one does; this carries it out:
// who is hit, what flies, what lies on the ground, and every effect that lasts a while.

import { DT, HERO, REVEAL_SECONDS, counter, isBoss } from './balance';
import {
  addUnit, approach, blow, face, fight, heroOf, isAlive, isBuilding, nearestEnemy, radiusOf, setOrder, statsOf, strike, targetById, unitById,
  type GameState, type Player, type Unit,
} from './game';
import { HALF, dist, type Point } from './map';
import { isBlocked, nearestFree } from './nav';
import { canSee } from './sight';
import { PET_GROWTH, wardenOf, type Ability, type Boost, type FxKind, type Hit, type Shape, type Slot } from './wardens';

const PUSH_SPEED = 45;
/** How far lightning and spirits leap to the next enemy. */
const JUMP = 9;
/** How far beside someone the pointer may be and still mean them. */
const NEARBY = 4;

export const abilityOf = (p: Player, slot: Slot): Ability => wardenOf(p.warden).abilities[slot];

// ---------------------------------------------------------------- lasting effects

export const has = (u: Unit, kind: FxKind) => kind in u.fx;
export const power = (u: Unit, kind: FxKind) => u.fx[kind]?.power ?? 0;
const HOLDS: FxKind[] = ['stun', 'root', 'silence', 'slow'];

/** The stronger of two alike effects counts, for the longer of both times. */
export function give(u: Unit, kind: FxKind, seconds: number, strength = 1, by = 0) {
  if (seconds <= 0 || (HOLDS.includes(kind) && has(u, 'immune'))) return;
  const old = u.fx[kind];
  u.fx[kind] = old && old.power > strength ? { ...old, left: Math.max(old.left, seconds) } : { left: Math.max(old?.left ?? 0, seconds), power: strength, by };
  if (kind === 'immune') for (const k of HOLDS) delete u.fx[k];
}

/** One tick of everything at work on a unit. */
export function runFx(u: Unit) {
  if (u.fx.regen) heal(u, u.fx.regen.power * DT);
  for (const k of Object.keys(u.fx) as FxKind[]) {
    u.fx[k]!.left -= DT;
    if (u.fx[k]!.left > 1e-9) continue;
    delete u.fx[k];
    if (k === 'life') u.hp = 0; // a summoned creature's time is up
  }
}

/** A shield takes damage first. Returns what gets through. A killing blow ignores it. */
export function soak(u: Unit, damage: number): number {
  const shield = u.fx.shield;
  if (!shield || damage === Infinity) return damage;
  const taken = Math.min(shield.power, damage);
  shield.power -= taken;
  if (shield.power <= 1e-9) delete u.fx.shield;
  return damage - taken;
}

const heal = (u: Unit, amount: number) => { u.hp = Math.min(u.maxHp, u.hp + amount); };

function boost(u: Unit, b: Boost, rank: number) {
  if (b.immune) give(u, 'immune', b.seconds);
  if (b.heal) heal(u, b.heal[rank - 1]);
  if (b.shield) give(u, 'shield', b.seconds, b.shield[rank - 1]);
  if (b.regen) give(u, 'regen', b.seconds, b.regen[rank - 1]);
  for (const k of ['speed', 'rage', 'frenzy', 'tough', 'leech'] as const) if (b[k]) give(u, k, b.seconds, b[k]);
  if (b.hidden) { give(u, 'hidden', b.seconds); u.revealed = 0; }
}

/** `from` is the middle of the blast, or the caster: pushes go away from it and pulls towards it. */
function applyHit(s: GameState, by: Unit, t: Unit, hit: Hit, rank: number, from: Point) {
  const i = rank - 1;
  const damage = (hit.damage?.[i] ?? 0) * counter('hero', t.kind) + (hit.share ?? 0) * t.maxHp + (hit.missing?.[i] ?? 0) * (t.maxHp - t.hp);
  // The killing blow ignores armor.
  if (hit.below && t.hp < t.maxHp * hit.below) blow(by, t, Infinity);
  else if (damage) strike(s, by, t, damage, false, hit.drain);
  if (hit.stun) give(t, 'stun', hit.stun[i]);
  if (hit.root) give(t, 'root', hit.root[i]);
  if (hit.silence) give(t, 'silence', hit.silence[i]);
  if (hit.slow) give(t, 'slow', hit.slow.seconds, hit.slow.by);
  if (hit.weak) give(t, 'weak', hit.weak.seconds, hit.weak.by);
  if (hit.burn) give(t, 'burn', hit.burn.seconds, hit.burn.each[i], by.id);
  if (!hit.push || isBoss(t.kind) || !statsOf(t).speed || has(t, 'immune')) return;
  const d = dist(from, t);
  const away = hit.push > 0 ? 1 : -1;
  const left = away > 0 ? hit.push : Math.min(-hit.push, d - (from === by ? radiusOf(by) + radiusOf(t) + 0.5 : 0));
  if (left > 0.1 && d > 0.01) t.dash = { x: ((t.x - from.x) / d) * away, z: ((t.z - from.z) / d) * away, left, speed: PUSH_SPEED, land: null };
}

/** Burning goes on wherever the one who lit it is. */
function runBurns(s: GameState) {
  for (const u of s.units) {
    const by = u.fx.burn && isAlive(u) ? unitById(s, u.fx.burn.by) : undefined;
    if (by) blow(by, u, u.fx.burn!.power * DT);
  }
}

// ---------------------------------------------------------------- who is hit

const foesOf = (s: GameState, hero: Unit) => s.units.filter((o) => o.team !== hero.team && isAlive(o));
const inside = (foes: Unit[], at: Point, radius: number) => foes.filter((o) => dist(o, at) - radiusOf(o) < radius);
const aheadOf = (from: Point, aim: Point) => { const a = Math.atan2(aim.x - from.x, aim.z - from.z); return [Math.sin(a), Math.cos(a)]; };
const reachTo = (from: Point, aim: Point, range: number): Point => {
  const d = dist(from, aim);
  return d <= range ? { x: aim.x, z: aim.z } : { x: from.x + ((aim.x - from.x) / d) * range, z: from.z + ((aim.z - from.z) / d) * range };
};

/** The one enemy meant by a point, for abilities that need one. */
export function aimedEnemy(s: GameState, hero: Unit, aim: Point, range: number): Unit | undefined {
  const near = (o: Unit) => dist(o, aim) - radiusOf(o);
  return foesOf(s, hero)
    .filter((o) => near(o) < NEARBY && dist(o, hero) - radiusOf(o) - HERO.radius < range && canSee(s, hero.team, o))
    .sort((a, b) => near(a) - near(b))[0];
}
/** The friendly warden meant by a point, or the caster. */
export function aimedFriend(s: GameState, hero: Unit, aim: Point, range: number): Unit {
  const near = (o: Unit) => dist(o, aim) - radiusOf(o);
  return s.units.filter((o) => o.kind === 'hero' && o.team === hero.team && isAlive(o) && near(o) < NEARBY && dist(o, hero) < range)
    .sort((a, b) => near(a) - near(b))[0] ?? hero;
}

/** Everyone a shape would hit if used now and nobody moved. */
export function shapeHits(s: GameState, hero: Unit, shape: Shape, aim: Point): Unit[] {
  const foes = foesOf(s, hero);
  const [dx, dz] = aheadOf(hero, aim);
  const along = (range: number, width: number) => foes
    .map((o) => ({ o, ahead: (o.x - hero.x) * dx + (o.z - hero.z) * dz, off: Math.abs((o.x - hero.x) * dz - (o.z - hero.z) * dx), r: radiusOf(o) }))
    .filter(({ ahead, off, r }) => ahead > 0 && ahead - r < range && off - r < width / 2)
    .sort((a, b) => a.ahead - b.ahead).map(({ o }) => o);
  switch (shape.kind) {
    case 'line': return along(shape.range, shape.width);
    case 'shot': {
      if (shape.fan) return shapeHits(s, hero, { kind: 'arc', range: shape.range, arc: shape.fan.arc }, aim);
      const all = along(shape.range, shape.width).filter((o) => !shape.wardens || o.kind === 'hero'); 
      return shape.pierce ? all : all.slice(0, 1);
    }
    case 'arc': return foes.filter((o) => {
      const [x, z, r] = [o.x - hero.x, o.z - hero.z, radiusOf(o)];
      const d = Math.hypot(x, z);
      return d - r < shape.range && (d < r + HERO.radius || Math.acos(Math.max(-1, Math.min(1, (x * dx + z * dz) / d))) < shape.arc / 2);
    });
    case 'area': return inside(foes, reachTo(hero, aim, shape.range), shape.radius);
    case 'nova': return inside(foes, hero, shape.radius);
    case 'everywhere': return foes.filter((o) => o.kind === 'hero' && canSee(s, hero.team, o));
    case 'one': {
      const first = aimedEnemy(s, hero, aim, shape.range);
      const chain = first ? [first] : [];
      for (let i = 0; first && i < (shape.jumps ?? 0); i++) {
        const last = chain[chain.length - 1];
        const next = foes.filter((o) => !chain.includes(o) && dist(o, last) < JUMP && canSee(s, hero.team, o)).sort((a, b) => dist(a, last) - dist(b, last))[0];
        if (!next) break;
        chain.push(next);
      }
      return chain;
    }
  }
}

// ---------------------------------------------------------------- casting

/** Gathering an ability that is about to leave their hands. They stand still for it. */
export const isWindingUp = (s: GameState, u: Unit) => s.shots.some((m) => m.by === u.id && m.wait > 0);

export const stillBusy = (p: Player) => `${abilityOf(p, p.busy!.slot).name} is not finished yet`;

export function cast(s: GameState, p: Player, hero: Unit, slot: Slot, aim: Point, refuse: (why: string) => void) {
  const rank = p.spells[slot];
  const a = abilityOf(p, slot);
  const { shape } = a;
  if (!rank) return refuse(`${a.name} is not learned yet`);
  // Abilities always run to their end, so none can start on top of another.
  if (p.busy) return refuse(stillBusy(p));
  if (hero.dash) return;
  if (has(hero, 'stun')) return refuse('Stunned');
  if (has(hero, 'silence')) return refuse('Silenced');
  if (has(hero, 'root') && (a.dash || a.blink || a.leap)) return refuse('Something holds your feet');
  if (p.cooldowns[slot] > 0) return refuse(`${a.name} is not ready`);
  if (p.mana < a.mana) return refuse('Not enough mana');
  const chosen = shape?.kind === 'one' || shape?.kind === 'everywhere' ? shapeHits(s, hero, shape, aim) : null;
  if (chosen && !chosen.length) return refuse(shape!.kind === 'one' ? 'No enemy there in reach' : 'No enemy warden in sight');
  const friend = typeof a.gives === 'object' && 'friend' in a.gives ? aimedFriend(s, hero, aim, a.gives.friend) : null;

  p.mana -= a.mana;
  p.cooldowns[slot] = a.cooldown[rank - 1];
  p.busy = { slot, left: a.takes };
  if (friend !== hero && a.gives !== 'self') face(hero, chosen?.[0] ?? friend ?? aim);
  if ((a.dash && !a.sidestep) || a.blink || a.leap) face(hero, aim);
  delete hero.fx.hidden;
  if (a.hit || a.zone?.hit || a.summon) hero.revealed = REVEAL_SECONDS;
  const start = { x: hero.x, z: hero.z };
  const to = chosen?.[0] ?? friend ?? aim;
  s.events.push({ type: 'cast', player: p.id, spell: slot, rank, x: hero.x, z: hero.z, facing: hero.facing, to: { x: to.x, z: to.z } });

  const made = { by: hero.id, player: p.id, slot, rank };
  const moves = !!(a.dash || a.blink);
  // Those that strike where they land stop at the pointer. The others always go all the way.
  const lands = shape?.kind === 'nova' && !shape.start;
  const far = a.dash ? (lands ? Math.min(a.dash[rank - 1], Math.max(1, dist(start, aim))) : a.dash[rank - 1]) : 0;
  if (shape && a.hit) {
    if (shape.kind === 'shot' || ((shape.kind === 'line' || shape.kind === 'nova') && a.windup)) {
      const [dx, dz] = aheadOf(hero, aim);
      const { count, arc } = (shape.kind === 'shot' && shape.fan) || { count: 1, arc: 0 };
      for (let i = 0; i < count; i++) {
        const turn = count > 1 ? (i / (count - 1) - 0.5) * arc : 0;
        const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
        s.shots.push({ id: s.nextId++, ...made, x: hero.x, z: hero.z, dx: dx * cos + dz * sin, dz: dz * cos - dx * sin, left: shape.kind === 'nova' ? far : shape.range, wait: a.windup ?? 0, hit: [] });
      }
    } else if (shape.kind === 'area') {
      const at = a.leap ? nearestFree(reachTo(hero, aim, shape.range)) : reachTo(hero, aim, shape.range);
      s.zones.push({ id: s.nextId++, ...made, x: at.x, z: at.z, lands: true, left: shape.delay, wait: 0 });
      if (a.leap) {
        const d = dist(hero, at);
        hero.dash = { x: d > 0.01 ? (at.x - hero.x) / d : 0, z: d > 0.01 ? (at.z - hero.z) / d : 0, speed: d / (shape.delay - a.leap), left: d, land: null };
      }
    } else if (shape.kind !== 'nova' || !moves || shape.start) {
      let from: Point = start;
      for (const o of shapeHits(s, hero, shape, aim)) {
        applyHit(s, hero, o, a.hit, rank, hero);
        if (shape.kind === 'one') s.events.push({ type: 'zap', player: p.id, spell: slot, x: from.x, z: from.z, to: { x: o.x, z: o.z } });
        from = { x: o.x, z: o.z };
      }
    }
  }
  if (a.boost) {
    if (a.gives === 'self') boost(hero, a.boost, rank);
    else if (friend) boost(friend, a.boost, rank);
    else if (typeof a.gives === 'object' && 'friends' in a.gives) for (const o of friendsNear(s, hero, hero, a.gives.friends)) boost(o, a.boost, rank);
  }
  if (a.zone) {
    const at = a.zone.range ? reachTo(hero, aim, a.zone.range) : start;
    s.zones.push({ id: s.nextId++, ...made, x: at.x, z: at.z, lands: false, left: a.zone.seconds, wait: 0 });
  }
  // With a windup they set off when that is over. See runShots().
  const [ax, az] = a.sidestep && dist(hero, aim) > 0.01 ? aheadOf(hero, aim) : [Math.sin(hero.facing), Math.cos(hero.facing)];
  if (a.dash && !(lands && a.windup)) hero.dash = { x: ax, z: az, speed: a.pace ?? HERO.dashSpeed, left: far, land: lands ? { slot, rank } : null };
  if (a.blink) {
    const at = nearestFree(reachTo(hero, aim, a.blink[rank - 1]));
    if (!isBlocked(at)) { hero.x = at.x; hero.z = at.z; }
    setOrder(hero, { kind: 'idle' });
    if (shape?.kind === 'nova') landDash(s, hero, slot, rank);
  }
  if (a.summon?.throw) s.zones.push({ id: s.nextId++, ...made, ...nearestFree(reachTo(hero, aim, a.summon.throw.range)), lands: true, left: a.summon.throw.delay, wait: 0 });
  else if (a.summon) callPets(s, hero, a.summon, rank);
}

/** `at` is where the only one of them comes down. Otherwise they appear around the caster. */
function callPets(s: GameState, hero: Unit, { kind, count, seconds }: NonNullable<Ability['summon']>, rank: number, at?: Point) {
  // A second call replaces the first.
  for (const u of s.units) if (u.kind === kind && u.owner === hero.owner) u.hp = 0;
  const n = count[rank - 1];
  for (let i = 0; i < n; i++) {
    const turn = hero.facing + (n === 1 ? 0 : ((i + 0.5) / n - 0.5) * Math.PI * (n > 2 ? 2 : 1));
    const u = addUnit(s, kind, hero.team, hero.owner!, nearestFree(at ?? { x: hero.x + Math.sin(turn) * 4, z: hero.z + Math.cos(turn) * 4 }));
    const size = 1 + (rank - 1) * PET_GROWTH;
    u.hp = u.maxHp = Math.round(u.maxHp * size);
    u.facing = turn;
    if (at) u.cooldown = 0.5; // it finds its feet first
    give(u, 'life', seconds);
    if (rank > 1) give(u, 'rage', seconds, size - 1);
  }
}

const friendsNear = (s: GameState, hero: Unit, at: Point, radius: number) =>
  s.units.filter((o) => o.team === hero.team && isAlive(o) && dist(o, at) - radiusOf(o) < radius);

/** The end of a dash or blink that hurts whoever stands there. */
export function landDash(s: GameState, hero: Unit, slot: Slot, rank: number) {
  const { shape, hit } = abilityOf(s.players[hero.owner!], slot);
  if (shape?.kind !== 'nova' || !hit) return;
  s.events.push({ type: 'boom', player: hero.owner!, spell: slot, x: hero.x, z: hero.z });
  for (const o of shapeHits(s, hero, shape, hero)) applyHit(s, hero, o, hit, rank, hero);
}

/** Seconds until someone who jumped leaves the ground, and until they come down. Null for everyone else. */
export function leapOf(s: GameState, u: Unit): { off: number; down: number } | null {
  const busy = u.kind === 'hero' ? s.players[u.owner!].busy : null;
  const a = busy && abilityOf(s.players[u.owner!], busy.slot);
  if (!a?.leap || a.shape?.kind !== 'area') return null;
  const age = a.takes - busy!.left;
  return { off: a.leap - age, down: a.shape.delay - age };
}

export function runShots(s: GameState) {
  runBurns(s);
  s.shots = s.shots.filter((m) => {
    const { shape, hit, dash } = abilityOf(s.players[m.player], m.slot);
    const hero = unitById(s, m.by);
    if (!hit || !hero) return false;
    if (m.wait > 0) {
      if (!isAlive(hero)) return false;
      m.x = hero.x;
      m.z = hero.z;
      m.wait -= DT;
      if (m.wait > 1e-9) return true;
      m.wait = 0;
      if (dash) {
        hero.dash = { x: m.dx, z: m.dz, speed: HERO.dashSpeed, left: m.left, land: { slot: m.slot, rank: m.rank } };
        return false;
      }
      s.events.push({ type: 'boom', player: m.player, spell: m.slot, x: m.x, z: m.z });
      if (shape?.kind === 'line' || shape?.kind === 'nova') for (const o of shapeHits(s, hero, shape, { x: m.x + m.dx, z: m.z + m.dz })) applyHit(s, hero, o, hit, m.rank, hero);
    }
    if (shape?.kind !== 'shot') return false;
    const go = Math.min(m.left, shape.speed * DT);
    const met = foesOf(s, hero).filter((o) => !shape.wardens || o.kind === 'hero').map((o) => ({ o, ahead: (o.x - m.x) * m.dx + (o.z - m.z) * m.dz, off: Math.abs((o.x - m.x) * m.dz - (o.z - m.z) * m.dx), r: radiusOf(o) }))
      .filter(({ o, ahead, off, r }) => ahead > -r && ahead - r < go && off - r < shape.width / 2 && !m.hit.includes(o.id))
      .sort((a, b) => a.ahead - b.ahead);
    for (const { o } of shape.pierce ? met : met.slice(0, 1)) {
      applyHit(s, hero, o, hit, m.rank, hero);
      m.hit.push(o.id);
    }
    if (met.length && !shape.pierce) return false;
    m.x += m.dx * go;
    m.z += m.dz * go;
    m.left -= go;
    return m.left > 1e-6 && Math.abs(m.x) < HALF && Math.abs(m.z) < HALF;
  });
}

export function runZones(s: GameState) {
  s.zones = s.zones.filter((z) => {
    const a = abilityOf(s.players[z.player], z.slot);
    const hero = unitById(s, z.by);
    if (!hero) return false;
    z.left -= DT;
    if (z.lands) {
      if (z.left > 1e-9) return true;
      s.events.push({ type: 'boom', player: z.player, spell: z.slot, x: z.x, z: z.z });
      if (a.shape?.kind === 'area' && a.hit) for (const o of inside(foesOf(s, hero), z, a.shape.radius)) applyHit(s, hero, o, a.hit, z.rank, z);
      if (a.summon) callPets(s, hero, a.summon, z.rank, z);
      return false;
    }
    if (!a.zone) return false;
    if (!a.zone.range) {
      if (!isAlive(hero)) return false;
      z.x = hero.x;
      z.z = hero.z;
    }
    z.wait -= DT;
    if (z.wait <= 1e-9) {
      z.wait += a.zone.every;
      if (a.zone.hit) for (const o of inside(foesOf(s, hero), z, a.zone.radius)) applyHit(s, hero, o, a.zone.hit, z.rank, z);
      if (a.zone.boost) for (const o of friendsNear(s, hero, z, a.zone.radius)) boost(o, a.zone.boost, z.rank);
    }
    return z.left > 1e-9;
  });
}

// ---------------------------------------------------------------- summoned creatures

/** They fight what is near, help with what their warden attacks, and otherwise keep close. */
export function thinkPet(s: GameState, u: Unit) {
  const hero = heroOf(s, u.owner!);
  const st = statsOf(u);
  const meant = isAlive(hero) && hero.order.kind === 'attack' ? targetById(s, hero.order.target) : undefined;
  const helps = meant && isAlive(meant) && meant.team !== u.team && dist(meant, u) < (st.speed ? 24 : st.range + radiusOf(meant)) && canSee(s, u.team, meant) ? meant : undefined;
  const target = helps ?? nearestEnemy(s, u, st.aggro, (t) => !isBuilding(t));
  if (target) return fight(s, u, target);
  if (!st.speed || !isAlive(hero)) return;
  if (dist(u, hero) > 40) { const at = nearestFree(hero); u.x = at.x; u.z = at.z; u.path = []; } // left behind by a recall or a blink
  else approach(s, u, hero, 5 + (u.id % 3));
}

/** Kept here for the computer players: whether an ability is meant for enemies, and how far it reaches. */
export function reachOf(a: Ability): number {
  const shape = a.shape;
  if (shape && 'range' in shape) return shape.range + (shape.kind === 'area' ? shape.radius : 0);
  const moves = a.dash?.[0] ?? a.blink?.[0] ?? 0;
  if (shape?.kind === 'nova') return shape.radius + (shape.start ? 0 : moves);
  return a.zone ? a.zone.range + a.zone.radius : moves;
}

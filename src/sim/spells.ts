// How abilities work. wardens.ts says what each one does; this carries it out:
// who is hit, what flies, what lies on the ground, and every effect that lasts a while.

import { DT, HERO, REVEAL_SECONDS, counter, isBoss } from './balance';
import {
  addUnit, approach, blow, face, fight, heroOf, involve, mightOf, through, isAlive, isBuilding, isFlying, isSoldier, nearestEnemy, radiusOf, reaches, setOrder, statsOf, strike, targetById, traitOf, unitById, wornOf,
  type Building, type GameState, type Player, type Unit,
} from './game';
import { RESTS } from './gear';
import { HALF, dist, type Point } from './map';
import { isBlocked, nearestFree } from './nav';
import { canSee } from './sight';
import { NO_MIGHT, worthOf, type Might } from './scaling';
import { PET_GROWTH, RULES, manaOf, wardenOf, type Ability, type Boost, type FxKind, type Hit, SLOTS, type Shape, type Slot } from './wardens';

const PUSH_SPEED = 45;
/** How far lightning and spirits leap to the next enemy. */
const JUMP = 9;
/** How far something flies after someone before it gives up. */
const CHASE = 90;
/** How far beside someone the pointer may be and still mean them. */
const NEARBY = 4;

export const abilityOf = (p: Player, slot: Slot): Ability => wardenOf(p.warden).abilities[slot];

// ---------------------------------------------------------------- lasting effects

export const has = (u: Unit, kind: FxKind) => kind in u.fx;
export const power = (u: Unit, kind: FxKind) => u.fx[kind]?.power ?? 0;
const HOLDS: FxKind[] = ['stun', 'root', 'silence', 'slow'];

/** The stronger of two alike effects counts, for the longer of both times. */
export function give(s: GameState, u: Unit, kind: FxKind, seconds: number, strength = 1, by = 0) {
  if (seconds <= 0 || (HOLDS.includes(kind) && has(u, 'immune'))) return;
  if (u.kind === 'hero' && BAD.includes(kind)) {
    const p = s.players[u.owner!];
    seconds *= 1 - wornOf(p, 'grit');
    const angry = traitOf(p, 'Retaliate');
    if (angry) lend(s, u, 'frenzy', 3, angry);
  }
  const old = u.fx[kind];
  u.fx[kind] = old && old.power > strength ? { ...old, left: Math.max(old.left, seconds) } : { left: Math.max(old?.left ?? 0, seconds), power: strength, by };
  if (kind === 'immune') for (const k of HOLDS) delete u.fx[k];
}

/** The same for what comes from items, which never prolongs something stronger. */
export function lend(s: GameState, u: Unit, kind: FxKind, seconds: number, strength: number, by = 0) {
  if (power(u, kind) <= strength) give(s, u, kind, seconds, strength, by);
}
/** What items can shorten. */
const BAD: FxKind[] = ['stun', 'root', 'silence', 'slow', 'weak', 'burn', 'blight', 'heavy'];

/** What an ability costs a player. */
export const manaFor = (p: Player, a: Ability, rank: number) => manaOf(a, rank) * (1 - traitOf(p, 'Thrift'));

/** One tick of everything at work on a unit. */
export function runFx(u: Unit) {
  if (u.fx.regen) mend(u, u.fx.regen.power * DT);
  if (u.fx.wind) mend(u, u.fx.wind.power * DT);
  for (const k of Object.keys(u.fx) as FxKind[]) {
    u.fx[k]!.left -= DT;
    if (u.fx[k]!.left > 1e-9) continue;
    delete u.fx[k];
    if (k === 'life') u.hp = 0; // a summoned creature's time is up
  }
}

/** A shield takes damage first. Returns what gets through. A killing blow ignores it. */
export function soak(u: Unit, damage: number, s?: GameState, from?: Unit | Building): number {
  const shield = u.fx.shield;
  if (damage === Infinity) return damage;
  if (!shield) return chip(u, damage);
  const taken = Math.min(shield.power, damage);
  if (s && shield.by) { // someone keeps what it blocks
    const p = s.players.find((o) => o.heroId === shield.by);
    if (p) p.kept = Math.min(KEPT_MOST, p.kept + taken);
  }
  if (s && u.fx.rime && from && !isBuilding(from) && !has(from, 'thawed') && dist(u, from) - radiusOf(u) - radiusOf(from) < 4) {
    give(s, from, 'root', u.fx.rime.power);
    give(s, from, 'thawed', 2.5);
  }
  shield.power -= taken;
  if (shield.power <= 1e-9) { delete u.fx.shield; delete u.fx.rime; }
  return chip(u, damage - taken);
}
/** Armor is worn off after any shield. */
function chip(u: Unit, damage: number): number {
  const { plate } = u.fx;
  if (!plate) return damage;
  const taken = Math.min(plate.power, damage);
  plate.power -= taken;
  if (plate.power <= 1e-9) delete u.fx.plate;
  return damage - taken;
}

/** All healing goes through here except the fountain's. */
export const mend = (u: Unit, amount: number) => { u.hp = Math.min(u.maxHp, u.hp + amount * (1 - power(u, 'blight'))); };
/** The most that can be saved up. */
const KEPT_MOST = 250;
const STACKS = 3;
/** What the ability that spends it does on top, with what a player has saved up. */
export function saved(p: Player): number {
  const from = SLOTS.find((k) => abilityOf(p, k).keeps === 'stacks');
  if (!from) return p.kept;
  const { boost: b, scales } = abilityOf(p, from);
  return (p.kept / STACKS) * (b!.heal![Math.max(1, p.spells[from]) - 1] + worthOf(scales?.heal, mightOf(p)));
}
/** Armor has no time limit, so it gets one longer than any fight. */
const AGES = 900;

/** `more` is what makes it stronger, and `m` what the caster has of that. */
function boost(s: GameState, u: Unit, b: Boost, rank: number, by = 0, more: Ability['scales'] = {}, m: Might = NO_MIGHT) {
  const seconds = b.lasts?.[rank - 1] ?? b.seconds;
  if (b.immune) give(s, u, 'immune', seconds);
  if (b.heal) mend(u, b.heal[rank - 1] + worthOf(more.heal, m));
  if (b.shield) give(s, u, 'shield', seconds, b.shield[rank - 1] + worthOf(more.shield, m), by);
  if (b.plate) {
    const each = b.plate.each[rank - 1] + worthOf(more.shield, m);
    u.fx.plate = { left: AGES, power: Math.min(each * b.plate.most, power(u, 'plate') + each), by };
  }
  if (b.rime) give(s, u, 'rime', seconds, b.rime[rank - 1]);
  if (b.gale) give(s, u, 'gale', seconds, b.gale);
  if (b.regen) give(s, u, 'regen', seconds, b.regen[rank - 1] + worthOf(more.regen, m));
  for (const k of ['speed', 'rage', 'frenzy', 'tough', 'leech'] as const) if (b[k]) give(s, u, k, seconds, b[k]);
  if (b.might) give(s, u, 'primed', seconds, b.might[rank - 1]);
  if (b.each) give(s, u, 'flame', seconds, b.each[rank - 1] + worthOf(more.each, m));
  if (b.next) give(s, u, 'edge', b.next.seconds, b.next.damage[rank - 1] + worthOf(more.next, m));
  if (b.hidden) { give(s, u, 'hidden', seconds); u.revealed = 0; }
}

/** What the next hit does on top. It is used up by asking. */
export function takeEdge(u: Unit, attacks = false): number {
  const more = power(u, 'edge') + (attacks ? power(u, 'charged') : 0);
  delete u.fx.edge;
  if (attacks) delete u.fx.charged;
  return more;
}

/** `from` is the middle of the blast, or the caster: pushes go away from it and pulls towards it. */
function applyHit(s: GameState, by: Unit, t: Unit, hit: Hit, rank: number, from: Point, scale = 1, extra = 0) {
  involve(s, by.owner!, t); // also when it only holds them
  const i = rank - 1;
  const near = hit.falloff && Math.min(1, Math.max(0, dist(by, t) - radiusOf(by) - radiusOf(t)) / hit.falloff.over);
  if (hit.falloff) scale *= hit.falloff.near + (hit.falloff.far - hit.falloff.near) * near!;
  const m = mightOf(s.players[by.owner!], by);
  const damage = (((hit.damage?.[i] ?? 0) + worthOf(hit.scale, m)) * counter('hero', t.kind) + (hit.share ?? 0) * t.maxHp + (hit.missing?.[i] ?? 0) * (t.maxHp - t.hp)) * scale + extra;
  // The killing blow ignores armor.
  if (hit.below && t.hp < t.maxHp * hit.below) blow(by, t, Infinity);
  else if (hit.dooms) give(s, t, 'doom', hit.dooms, damage, by.id);
  else if (damage) strike(s, by, t, damage + takeEdge(by) * counter('hero', t.kind), false, hit.drain, hit.deals, 'ability');
  if (hit.stun && (!hit.kindled || t.fx.burn?.by === by.id)) give(s, t, 'stun', hit.stun[i], 1, by.id);
  if (hit.blight) give(s, t, 'blight', hit.blight.seconds, hit.blight.by);
  if (hit.tie) tie(s, by, t, hit.tie);
  if (hit.collects && t.fx.marked?.by === by.id) {
    delete t.fx.marked;
    s.players[by.owner!].cooldowns[hit.collects] = 0;
  }
  if (hit.marks && t.kind === 'hero') give(s, t, 'marked', hit.marks, 1, by.id);
  if (damage && by.warden && wardenOf(by.warden).embers) ember(s, by, t);
  if (hit.root) give(s, t, 'root', hit.root[i]);
  if (hit.silence) give(s, t, 'silence', hit.silence[i]);
  if (hit.slow) give(s, t, 'slow', hit.slow.seconds, hit.slow.by);
  if (hit.weak) give(s, t, 'weak', hit.weak.seconds, hit.weak.by, by.id);
  if (hit.burn) give(s, t, 'burn', hit.burn.seconds, (hit.burn.each[i] + worthOf(hit.burn.scale, m)) * through(s, t, hit.deals ?? 'true'), by.id);
  if (!hit.push || isBoss(t.kind) || !statsOf(t).speed || has(t, 'immune')) return;
  const d = dist(from, t);
  const away = hit.push > 0 ? 1 : -1;
  const left = away > 0 ? hit.push : Math.min(-hit.push, d - (from === by ? radiusOf(by) + radiusOf(t) + 0.5 : 0));
  if (left > 0.1 && d > 0.01) t.dash = { x: ((t.x - from.x) / d) * away, z: ((t.z - from.z) / d) * away, left, speed: PUSH_SPEED, land: null };
}

function tie(s: GameState, by: Unit, t: Unit, { share, seconds, reach }: NonNullable<Hit['tie']>) {
  const other = foesOf(s, by).filter((o) => o !== t && dist(o, t) < reach && canSee(s, by.team, o))
    .sort((a, b) => Number(b.kind === 'hero') - Number(a.kind === 'hero') || dist(a, t) - dist(b, t))[0];
  if (!other) return;
  t.fx.tie = { left: seconds, power: share, by: other.id };
  other.fx.tie = { left: seconds, power: share, by: t.id };
}

/** One more hit by someone whose third one erupts. */
export function ember(s: GameState, by: Unit, t: Unit) {
  const e = wardenOf(by.warden!).embers!;
  const n = power(t, 'ember') + 1;
  if (n < 3) { t.fx.ember = { left: 4, power: n, by: by.id }; return; }
  delete t.fx.ember;
  const damage = e.base + e.each * s.players[by.owner!].level + worthOf(e.scale, mightOf(s.players[by.owner!], by));
  for (const o of inside(foesOf(s, by), t, e.radius)) strike(s, by, o, damage * counter('hero', o.kind), false, 0, undefined, 'ability');
  s.events.push({ type: 'erupt', x: t.x, z: t.z, radius: e.radius });
}

/** Times the damage for whoever strikes someone in the back. */
export function fromBehind(by: Unit | Building, t: Unit): number {
  const extra = !isBuilding(by) && by.warden ? wardenOf(by.warden).backstab : undefined;
  if (!extra) return 1;
  const d = dist(by, t);
  return d > 0.01 && ((by.x - t.x) * Math.sin(t.facing) + (by.z - t.z) * Math.cos(t.facing)) / d < -0.5 ? 1 + extra : 1;
}

/** Whether the wind of an enemy of `team` blows here. */
export const galeAt = (s: GameState, team: Unit['team'], at: Point) =>
  s.units.some((u) => u.fx.gale && u.team !== team && isAlive(u) && dist(u, at) < u.fx.gale.power);

// Walls are zones that lie along `turn`.
const THICK = 1.2;
interface Wall { a: Point; b: Point; dx: number; dz: number; /** Who raised it, and walks through. */ by: number }
function wallsOf(s: GameState): Wall[] {
  const out: Wall[] = [];
  for (const z of s.zones) {
    const { wall, shape } = abilityOf(s.players[z.player], z.slot);
    if (!wall || shape?.kind !== 'line') continue;
    const [dx, dz, half] = [Math.sin(z.turn), Math.cos(z.turn), (shape.range - wall.from) / 2];
    out.push({ a: { x: z.x - dx * half, z: z.z - dz * half }, b: { x: z.x + dx * half, z: z.z + dz * half }, dx, dz, by: z.by });
  }
  return out;
}
const flies = (u: Unit, s: GameState) => !!u.dash && !!leapOf(s, u);
const across = (p: Point, q: Point, w: Wall) => {
  const side = (o: Point) => (o.x - w.a.x) * w.dz - (o.z - w.a.z) * w.dx;
  const [n, m] = [side(p), side(q)];
  if (n * m >= 0) return false;
  const t = n / (n - m);
  const along = (p.x + (q.x - p.x) * t - w.a.x) * w.dx + (p.z + (q.z - p.z) * t - w.a.z) * w.dz;
  return along > -0.3 && along < dist(w.a, w.b) + 0.3;
};
/** Where to walk first when a wall stands between someone and where they are going, or null. */
export function aroundWalls(s: GameState, u: Unit, to: Point): Point | null {
  if (!s.zones.length) return null;
  for (const w of wallsOf(s)) {
    if (w.by === u.id || !across(u, to, w)) continue;
    const out = THICK + radiusOf(u) * 0.8 + 0.4;
    const ends = [{ x: w.a.x - w.dx * out, z: w.a.z - w.dz * out }, { x: w.b.x + w.dx * out, z: w.b.z + w.dz * out }].filter((e) => !isBlocked(e));
    return ends.sort((e, f) => dist(u, e) + dist(e, to) - dist(u, f) - dist(f, to))[0] ?? null;
  }
  return null;
}
const pushedOff = (w: Wall, u: Unit, at: Point): Point | null => {
  const need = THICK + radiusOf(u) * 0.8;
  const along = Math.max(0, Math.min(dist(w.a, w.b), (at.x - w.a.x) * w.dx + (at.z - w.a.z) * w.dz));
  const near = { x: w.a.x + w.dx * along, z: w.a.z + w.dz * along };
  const d = dist(near, at);
  if (d >= need) return null;
  const [x, z] = d > 0.01 ? [(at.x - near.x) / d, (at.z - near.z) / d] : u.id % 2 ? [w.dz, -w.dx] : [-w.dz, w.dx];
  return { x: near.x + x * need, z: near.z + z * need };
};
/** Whether a dash runs into a wall here. One that starts inside may leave. */
export const atWall = (s: GameState, u: Unit, at: Point) => s.zones.length > 0 && wallsOf(s).some((w) => w.by !== u.id && across(u, at, w));
export function keepOffWalls(s: GameState) {
  if (!s.zones.length) return;
  for (const w of wallsOf(s)) for (const u of s.units) {
    if (w.by === u.id || !isAlive(u) || !statsOf(u).speed || isFlying(u) || flies(u, s)) continue;
    const at = pushedOff(w, u, u);
    if (at && !isBlocked(at)) { u.x = at.x; u.z = at.z; }
  }
}

/** Burning goes on wherever the one who lit it is, and so does the wait for lightning. */
function runBurns(s: GameState) {
  for (const u of s.units) {
    const by = u.fx.burn && isAlive(u) ? unitById(s, u.fx.burn.by) : undefined;
    if (by) blow(by, u, u.fx.burn!.power * DT);
    // The cloud above them lets go in the last step before it is gone.
    const doom = u.fx.doom;
    const storm = doom && isAlive(u) && doom.left > DT * 0.5 && doom.left <= DT * 1.5 ? unitById(s, doom.by) : undefined;
    if (storm) strike(s, storm, u, doom!.power, false, 0, undefined, 'ability');
  }
}

// ---------------------------------------------------------------- who is hit

/** Everyone they can hurt. A warden without Flak misses what flies with every ability. */
const foesOf = (s: GameState, hero: Unit) => s.units.filter((o) => o.team !== hero.team && isAlive(o) && reaches(s, hero, o));
const inside = (foes: Unit[], at: Point, radius: number) => foes.filter((o) => dist(o, at) - radiusOf(o) < radius);
const aheadOf = (from: Point, aim: Point) => { const a = Math.atan2(aim.x - from.x, aim.z - from.z); return [Math.sin(a), Math.cos(a)]; };
const reachTo = (from: Point, aim: Point, range: number): Point => {
  const d = dist(from, aim);
  return d <= range ? { x: aim.x, z: aim.z } : { x: from.x + ((aim.x - from.x) / d) * range, z: from.z + ((aim.z - from.z) / d) * range };
};

/** The one enemy meant by a point, for abilities that need one. */
export function aimedEnemy(s: GameState, hero: Unit, aim: Point, range: number, wanted = (_: Unit) => true): Unit | undefined {
  const near = (o: Unit) => dist(o, aim) - radiusOf(o);
  return foesOf(s, hero)
    .filter((o) => wanted(o) && near(o) < NEARBY && dist(o, hero) - radiusOf(o) - HERO.radius < range && canSee(s, hero.team, o))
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
      const d = Math.sqrt(x * x + z * z);
      return d - r < shape.range && (d < r + HERO.radius || Math.acos(Math.max(-1, Math.min(1, (x * dx + z * dz) / d))) < shape.arc / 2);
    });
    case 'area': return inside(foes, reachTo(hero, aim, shape.range), shape.radius);
    case 'nova': return inside(foes, hero, shape.radius);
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
export const isWindingUp = (s: GameState, u: Unit) =>
  !walksOn(s, u) && (s.shots.some((m) => m.by === u.id && m.wait > 0) || (u.kind === 'hero' && s.players[u.owner!].busy?.prey != null));
/** Whether they are in the middle of an ability that lets them walk. */
const walksOn = (s: GameState, u: Unit) => {
  const p = RULES.standStill && u.kind === 'hero' ? s.players[u.owner!] : null;
  return !!p?.busy && abilityOf(p, p.busy.slot).kind === 'instant';
};

/** One of several blows that share out the damage of a hit. */
const shared = (h: Hit, n: number): Hit => ({
  ...h, damage: h.damage?.map((d) => d / n) as unknown as Hit['damage'], share: h.share && h.share / n,
  scale: h.scale && { ad: (h.scale.ad ?? 0) / n, ap: (h.scale.ap ?? 0) / n },
});

/** Three swings and a bash, each where they face by then. A stunned arm hits nobody. */
function runCombo(s: GameState, p: Player, a: Ability, rank: number) {
  const hero = unitById(s, p.heroId);
  if (!hero || !isAlive(hero) || has(hero, 'stun') || a.shape?.kind !== 'arc') return;
  const { at, bash } = a.combo!;
  const age = a.takes - p.busy!.left;
  const due = (t: number) => age < t - 1e-9 && age + DT >= t - 1e-9;
  const ahead = { x: hero.x + Math.sin(hero.facing), z: hero.z + Math.cos(hero.facing) };
  if (at.some(due)) for (const o of shapeHits(s, hero, a.shape, ahead)) applyHit(s, hero, o, shared(a.hit!, at.length), rank, hero);
  if (due(bash.at)) for (const o of shapeHits(s, hero, { kind: 'arc', range: bash.range, arc: bash.arc }, ahead)) applyHit(s, hero, o, bash.hit, rank, hero);
}

/** Call each tick while an ability is going on: whoever is being bitten loses their share at each bite. */
export function runBites(s: GameState, p: Player) {
  const { slot, left, prey } = p.busy!;
  const a = abilityOf(p, slot);
  if (a.combo) return runCombo(s, p, a, p.spells[slot]);
  if (prey === null) return;
  const hero = unitById(s, p.heroId);
  if (a.pounce) { if (hero && isAlive(hero)) feast(s, p, hero, a, a.takes - left, prey); return; }
  const target = unitById(s, prey);
  const age = a.takes - left;
  // Damage counts at the end of a step, so whether it ended them shows one step later.
  if (a.resets && target?.kind === 'hero' && !isAlive(target) && a.bites!.some((at) => Math.abs(age - DT - at) <= DT)) {
    p.cooldowns[slot] = 0;
    s.events.push({ type: 'reset', player: p.id, spell: slot, target: target.id, x: target.x, z: target.z });
  }
  // Those who can't be held may walk away from it. What isn't meant to hold them finds them anywhere.
  if (!hero || !isAlive(hero) || !target || !isAlive(target) || a.shape?.kind !== 'one' || (!!a.hit!.stun && dist(hero, target) - radiusOf(target) - radiusOf(hero) > a.shape.range + 2)) { p.busy!.prey = null; return; }
  const { damage, share, below, drain, scale, deals } = shared(a.hit!, a.bites!.length);
  const each: Hit = a.behind || a.late ? a.hit! : { damage, share, below, drain, scale, deals };
  for (const at of a.bites!) if (age < at - 1e-9 && age + DT >= at - 1e-9) applyHit(s, hero, target, each, p.spells[slot], hero);
}

/** The one someone leaps to by themselves: the nearest warden in reach, or else the nearest of the others. */
export function pouncedOn(s: GameState, hero: Unit, reach: number): Unit | undefined {
  const far = (o: Unit) => dist(o, hero) - radiusOf(o) - HERO.radius;
  return foesOf(s, hero).filter((o) => far(o) < reach && canSee(s, hero.team, o))
    .sort((a, b) => Number(b.kind === 'hero') - Number(a.kind === 'hero') || far(a) - far(b))[0];
}

/** After the leap everyone around loses a share at each bite, also when the one he drinks from is gone. */
function feast(s: GameState, p: Player, hero: Unit, a: Ability, age: number, prey: number) {
  const rank = p.spells[p.busy!.slot];
  const n = a.bites!.findIndex((at) => age < at - 1e-9 && age + DT >= at - 1e-9);
  if (n < 0 || a.shape?.kind !== 'nova') return;
  const target = unitById(s, prey);
  if (n === 0 && target && isAlive(target) && dist(target, hero) - radiusOf(target) < a.shape.radius) give(s, target, 'stun', a.pounce!.holds, 1, hero.id);
  const each = shared(a.hit!, a.bites!.length);
  for (const o of shapeHits(s, hero, a.shape, hero)) applyHit(s, hero, o, each, rank, hero);
}

/** Where someone in the air comes down: beside the one they leapt at, on the side they came from. */
export function trackPrey(s: GameState, u: Unit, d: NonNullable<Unit['dash']>) {
  const p = u.kind === 'hero' ? s.players[u.owner!] : null;
  const a = p?.busy && abilityOf(p, p.busy.slot);
  if (!a?.pounce || p!.busy!.prey === null) return;
  const down = a.pounce.down - (a.takes - p!.busy!.left);
  const prey = unitById(s, p!.busy!.prey);
  if (down <= 1e-9 || !prey || !isAlive(prey)) return;
  const far = dist(u, prey);
  const gap = radiusOf(prey) + HERO.radius + 0.5;
  const side = far > 0.01 ? { x: (u.x - prey.x) / far, z: (u.z - prey.z) / far } : { x: -Math.sin(u.facing), z: -Math.cos(u.facing) };
  const at = far <= gap ? u : nearestFree({ x: prey.x + side.x * gap, z: prey.z + side.z * gap });
  const left = dist(u, at);
  face(u, prey);
  d.x = left > 0.01 ? (at.x - u.x) / left : 0;
  d.z = left > 0.01 ? (at.z - u.z) / left : 0;
  d.left = left;
  d.speed = left / Math.max(DT, down);
}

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
  if (slowed(hero) && moving(a)) return refuse('You can\'t do that while slowed');
  if (has(hero, 'root') && moving(a)) return refuse('Something holds your feet');
  if (p.cooldowns[slot] > 0) return refuse(`${a.name} is not ready`);
  if (p.mana < manaFor(p, a, rank)) return refuse('Not enough mana');
  if (a.health && hero.hp <= a.health) return refuse('Not enough health');
  const pounced = a.pounce && pouncedOn(s, hero, a.pounce.reach);
  const chosen = a.pounce ? (pounced ? [pounced] : []) : shape && (shape.kind === 'one' || a.hit?.dooms) ? shapeHits(s, hero, shape, aim) : null;
  if (chosen && !chosen.length) return refuse(shape!.kind === 'one' ? 'No enemy there in reach' : 'No enemy close enough');
  const friend = typeof a.gives === 'object' && 'friend' in a.gives ? aimedFriend(s, hero, aim, a.gives.friend) : null;

  // An attack always runs to its end as well.
  if (hero.swing) { p.next = { slot, x: aim.x, z: aim.z }; return; }

  const { facing } = hero;
  const walking = RULES.standStill && a.kind === 'instant' && hero.order.kind === 'move';
  p.mana -= manaFor(p, a, rank);
  if (a.health) hero.hp -= a.health;
  let extra = a.spends ? saved(p) : 0;
  if (a.spends) p.kept = 0;
  if (a.drops && hero.fx.honed) { extra += (a.hit!.damage![rank - 1] + worthOf(a.hit!.scale, mightOf(p, hero))) * hero.fx.honed.power; delete hero.fx.honed; }
  p.cooldowns[slot] = a.cooldown[rank - 1] * (1 - traitOf(p, 'Quick mind'));
  p.busy = { slot, left: a.takes, prey: a.bites ? chosen![0].id : null };
  if (friend !== hero && a.gives !== 'self') face(hero, ((shape?.kind === 'one' || a.pounce) && chosen?.[0]) || friend || aim);
  if ((a.dash && !a.sidestep) || a.blink || a.leap) face(hero, aim);
  delete hero.fx.hidden;
  if (a.hit || a.zone?.hit || a.summon) hero.revealed = REVEAL_SECONDS;
  const start = { x: hero.x, z: hero.z };
  const to = ((shape?.kind === 'one' || a.pounce) && chosen?.[0]) || friend || aim;
  s.events.push({ type: 'cast', player: p.id, spell: slot, rank, x: hero.x, z: hero.z, facing: hero.facing, to: { x: to.x, z: to.z } });

  const made = { by: hero.id, player: p.id, slot, rank };
  const might = mightOf(p, hero);
  if (a.eats) swallow(s, hero, a.eats, rank, worthOf(a.scales?.heal, might));
  const moves = !!(a.dash || a.blink);
  // Those that strike where they land stop at the pointer. The others always go all the way.
  const lands = shape?.kind === 'nova' && !shape.start;
  const far = a.dash ? (lands && !a.rams ? Math.min(a.dash[rank - 1], Math.max(1, dist(start, aim))) : a.dash[rank - 1]) : 0;
  if (pounced) {
    hero.dash = { x: 0, z: 0, speed: 0, left: 0, land: null }; // see trackPrey()
    s.events.push({ type: 'zap', player: p.id, spell: slot, x: hero.x, z: hero.z, to: { x: pounced.x, z: pounced.z } });
  } else if (shape && a.hit) {
    if (shape.kind === 'shot' || ((shape.kind === 'arc' || shape.kind === 'line' || shape.kind === 'nova') && a.windup)) {
      const [dx, dz] = aheadOf(hero, aim);
      const { count, arc } = (shape.kind === 'shot' && shape.fan) || { count: 1, arc: 0 };
      for (let i = 0; i < count; i++) {
        const turn = count > 1 ? (i / (count - 1) - 0.5) * arc : 0;
        const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
        s.shots.push({ id: s.nextId++, ...made, x: hero.x, z: hero.z, dx: dx * cos + dz * sin, dz: dz * cos - dx * sin, left: shape.kind === 'nova' ? far : shape.range, wait: a.windup ?? 0, hit: [], extra });
      }
    } else if (shape.kind === 'one' && shape.speed) {
      const [dx, dz] = aheadOf(hero, chosen![0]);
      s.shots.push({ id: s.nextId++, ...made, x: hero.x, z: hero.z, dx, dz, left: CHASE, wait: a.windup ?? 0, hit: [chosen![0].id], extra });
    } else if (shape.kind === 'area') {
      const at = a.leap ? nearestFree(reachTo(hero, aim, shape.range)) : reachTo(hero, aim, shape.range);
      s.zones.push({ id: s.nextId++, ...made, x: at.x, z: at.z, lands: true, left: shape.delay, wait: 0, turn: 0, tail: false });
      if (a.leap) {
        const d = dist(hero, at);
        hero.dash = { x: d > 0.01 ? (at.x - hero.x) / d : 0, z: d > 0.01 ? (at.z - hero.z) / d : 0, speed: d / (shape.delay - a.leap), left: d, land: null };
      }
    } else if (!a.combo && (shape.kind !== 'nova' || !moves || shape.start)) {
      let from: Point = start;
      for (const o of shapeHits(s, hero, shape, aim)) {
        applyHit(s, hero, o, a.behind || a.late ? {} : a.bites ? { ...a.hit, damage: undefined, share: undefined, below: undefined, scale: undefined } : a.hit, rank, hero);
        if (shape.kind === 'one') s.events.push({ type: 'zap', player: p.id, spell: slot, x: from.x, z: from.z, to: { x: o.x, z: o.z } });
        from = { x: o.x, z: o.z };
      }
    }
  }
  if (a.boost) {
    if (a.gives === 'self') boost(s, hero, a.boost, rank, 0, a.scales, might);
    else if (friend) {
      involve(s, p.id, friend);
      boost(s, friend, a.boost, rank, a.keeps === 'blocked' ? hero.id : 0, a.scales, might);
      if (a.keeps === 'stacks') p.kept = Math.min(STACKS, p.kept + 1);
    }
    else if (typeof a.gives === 'object' && 'friends' in a.gives) for (const o of friendsNear(s, hero, hero, a.gives.friends)) { involve(s, p.id, o); boost(s, o, a.boost, rank, 0, a.scales, might); }
  }
  // What comes down first lies there from then on. See runZones().
  if (a.zone && shape?.kind !== 'area') {
    const at = a.zone.range ? reachTo(hero, aim, a.zone.range) : start;
    s.zones.push({ id: s.nextId++, ...made, x: at.x, z: at.z, lands: !!a.zone.after, left: a.zone.after ?? a.zone.seconds, wait: 0, turn: 0, tail: false });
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
  if (a.behind) {
    const [prey, [dx, dz]] = [chosen![0], aheadOf(start, chosen![0])];
    const gap = radiusOf(prey) + HERO.radius + 0.6;
    // Against a wall there may be no room behind them.
    const at = [gap, -gap].map((d) => ({ x: prey.x + dx * d, z: prey.z + dz * d })).find((p) => !isBlocked(p)) ?? nearestFree(prey);
    if (!isBlocked(at)) { hero.x = at.x; hero.z = at.z; }
    face(hero, prey);
    setOrder(hero, { kind: 'attack', target: prey.id });
  }
  if (a.summon) callPets(s, hero, a.summon, rank);
  // In mid-stride only the upper body takes part.
  if (walking) hero.facing = facing;
  onCast(s, p, hero, might.ap);
}

/** What a warden's items do once they have used an ability. */
function onCast(s: GameState, p: Player, hero: Unit, ap: number) {
  const [charge, ward, tough] = [traitOf(p, 'Spellstrike'), traitOf(p, 'Ward'), traitOf(p, 'Momentum')];
  if (charge) give(s, hero, 'charged', 6, charge * (20 + 0.2 * ap));
  if (tough) lend(s, hero, 'tough', 2, tough);
  if (!ward || p.rests.ward > 0) return;
  p.rests.ward = RESTS.ward;
  const more = ward * (40 + 0.2 * ap);
  // On top of a shield that is there already.
  if (hero.fx.shield) hero.fx.shield.power += more;
  else give(s, hero, 'shield', 3, more);
}

/** Slowed in a way that keeps their feet on the ground. */
const slowed = (u: Unit) => RULES.slowsHold && has(u, 'slow');
/** Whether they stand still because of the ability they are in the middle of. */
export const isCasting = (s: GameState, u: Unit) => {
  const p = RULES.standStill && u.kind === 'hero' ? s.players[u.owner!] : null;
  if (!p?.busy) return false;
  const a = abilityOf(p, p.busy.slot);
  return a.kind !== 'instant' && !a.roams && a.takes - p.busy.left < (a.frees ?? Infinity) - 1e-9;
};
const moving = (a: Ability) => !!(a.dash || a.blink || a.leap || a.behind || a.pounce);
/** Whether they have what it costs, with some health to spare for computer players. */
export const canPay = (p: Player, hero: Unit, a: Ability, rank: number, spare = 0) => p.mana >= manaFor(p, a, rank) && (!a.health || hero.hp > a.health + spare) && !(slowed(hero) && moving(a)) && (!a.recoil || hero.hp > hero.maxHp * (a.recoil + 0.1));

/** Whom Hookmaw would eat: a soldier of his own team, so that enemies can keep him hungry. */
export const mealOf = (s: GameState, hero: Unit, reach: number): Unit | undefined =>
  s.units.filter((o) => o.team === hero.team && isAlive(o) && isSoldier(o) && dist(o, hero) - radiusOf(o) - HERO.radius < reach).sort((a, b) => dist(a, hero) - dist(b, hero))[0];

/** That soldier is gone, and whoever ate it is healthier. */
function swallow(s: GameState, hero: Unit, { reach, heal }: NonNullable<Ability['eats']>, rank: number, more: number) {
  const prey = mealOf(s, hero, reach);
  if (!prey) return;
  face(hero, prey);
  blow(hero, prey, Infinity);
  mend(hero, heal[rank - 1] + more);
}

/** They appear around the caster. */
function callPets(s: GameState, hero: Unit, { kind, count, seconds }: NonNullable<Ability['summon']>, rank: number) {
  // A second call replaces the first.
  for (const u of s.units) if (u.kind === kind && u.owner === hero.owner) u.hp = 0;
  const n = count[rank - 1];
  for (let i = 0; i < n; i++) {
    const turn = hero.facing + (n === 1 ? 0 : ((i + 0.5) / n - 0.5) * Math.PI * (n > 2 ? 2 : 1));
    const u = addUnit(s, kind, hero.team, hero.owner!, nearestFree({ x: hero.x + Math.sin(turn) * 4, z: hero.z + Math.cos(turn) * 4 }));
    const size = 1 + (rank - 1) * PET_GROWTH;
    u.hp = u.maxHp = Math.round(u.maxHp * size);
    u.facing = turn;
    give(s, u, 'life', seconds);
    if (rank > 1) give(s, u, 'rage', seconds, size - 1);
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
  if (!a) return null;
  const age = a.takes - busy!.left;
  if (a.pounce) return age < a.pounce.down ? { off: a.pounce.off - age, down: a.pounce.down - age } : null;
  if (!a.leap || a.shape?.kind !== 'area') return null;
  return { off: a.leap - age, down: a.shape.delay - age };
}

/** Whether someone rushing along `d` has just met an enemy warden or boss. */
export function rammed(s: GameState, u: Unit, d: NonNullable<Unit['dash']>): boolean {
  if (!d.land || !abilityOf(s.players[u.owner!], d.land.slot).rams) return false;
  return foesOf(s, u).some((o) => (o.kind === 'hero' || isBoss(o.kind)) && dist(o, u) < radiusOf(o) + radiusOf(u) + 0.6 && (o.x - u.x) * d.x + (o.z - u.z) * d.z > 0);
}

/** Flies after the last one in `hit`, strikes them and goes on to the next. False once it is done. */
function hunt(s: GameState, hero: Unit, m: GameState['shots'][number], speed: number, jumps: number, hit: Hit): boolean {
  const next = () => foesOf(s, hero).filter((o) => !m.hit.includes(o.id) && dist(o, m) < JUMP && canSee(s, hero.team, o)).sort((a, b) => dist(a, m) - dist(b, m))[0];
  const prey = unitById(s, m.hit[m.hit.length - 1]);
  const lost = !prey || !isAlive(prey);
  const far = lost ? 0 : dist(prey, m);
  if (!lost && far > speed * DT) {
    [m.dx, m.dz] = [(prey.x - m.x) / far, (prey.z - m.z) / far];
    m.x += m.dx * speed * DT;
    m.z += m.dz * speed * DT;
    m.left -= speed * DT;
    return m.left > 0;
  }
  if (!lost) {
    [m.x, m.z] = [prey.x, prey.z];
    applyHit(s, hero, prey, hit, m.rank, hero);
  }
  const after = m.hit.length > jumps ? undefined : next();
  if (after) m.hit.push(after.id);
  return !!after;
}

export function runShots(s: GameState) {
  runBurns(s);
  s.shots = s.shots.filter((m) => {
    const { shape, hit, dash, drops, wall, kind } = abilityOf(s.players[m.player], m.slot);
    const hero = unitById(s, m.by);
    if (!hit || !hero) return false;
    if (m.wait > 0) {
      if (!isAlive(hero)) return false;
      // Whoever walks on leaves it behind: it comes from where it was called, which is also where its warning lies.
      if (!RULES.standStill || kind !== 'instant') [m.x, m.z] = [hero.x, hero.z];
      m.wait -= DT;
      if (m.wait > 1e-9) return true;
      m.wait = 0;
      if (dash) {
        hero.dash = { x: m.dx, z: m.dz, speed: HERO.dashSpeed, left: m.left, land: { slot: m.slot, rank: m.rank } };
        return false;
      }
      s.events.push({ type: 'boom', player: m.player, spell: m.slot, x: m.x, z: m.z });
      if (shape?.kind === 'arc' || shape?.kind === 'line' || shape?.kind === 'nova') for (const o of shapeHits(s, hero, shape, { x: m.x + m.dx, z: m.z + m.dz })) applyHit(s, hero, o, hit, m.rank, hero);
      if (wall && shape?.kind === 'line') {
        const middle = (wall.from + shape.range) / 2;
        s.zones.push({ id: s.nextId++, by: m.by, player: m.player, slot: m.slot, rank: m.rank, x: m.x + m.dx * middle, z: m.z + m.dz * middle, lands: false, left: wall.seconds, wait: 0, tail: false, turn: Math.atan2(m.dx, m.dz) });
      }
    }
    if ((shape?.kind === 'shot' || (shape?.kind === 'one' && shape.speed)) && galeAt(s, hero.team, m)) return false;
    if (shape?.kind === 'one' && shape.speed) return hunt(s, hero, m, shape.speed, shape.jumps ?? 0, hit);
    if (shape?.kind !== 'shot') return false;
    const go = Math.min(m.left, shape.speed * DT);
    const met = foesOf(s, hero).filter((o) => !shape.wardens || o.kind === 'hero').map((o) => ({ o, ahead: (o.x - m.x) * m.dx + (o.z - m.z) * m.dz, off: Math.abs((o.x - m.x) * m.dz - (o.z - m.z) * m.dx), r: radiusOf(o) }))
      .filter(({ o, ahead, off, r }) => ahead > -r && ahead - r < go && off - r < shape.width / 2 && !m.hit.includes(o.id))
      .sort((a, b) => a.ahead - b.ahead);
    for (const { o } of shape.pierce ? met : met.slice(0, 1)) {
      const flown = hit.grows && Math.min(1, (shape.range - m.left) / hit.grows.over);
      applyHit(s, hero, o, hit, m.rank, hero, hit.grows ? hit.grows.near + (hit.grows.far - hit.grows.near) * flown! : 1, m.extra);
      m.hit.push(o.id);
    }
    if (met.length && !shape.pierce) return false;
    m.x += m.dx * go;
    m.z += m.dz * go;
    m.left -= go;
    const flies = m.left > 1e-6 && Math.abs(m.x) < HALF && Math.abs(m.z) < HALF;
    if (!flies && drops) {
      const at = nearestFree(m);
      s.zones.push({ id: s.nextId++, by: m.by, player: m.player, slot: m.slot, rank: m.rank, x: at.x, z: at.z, lands: false, left: drops.seconds, wait: 0, turn: 0, tail: false });
    }
    return flies;
  });
}

export function runZones(s: GameState) {
  const left: GameState['zones'] = [];
  /** Whom each cloud and its trail have hurt just now, so that nobody takes it twice. */
  const met = new Set<string>();
  s.zones = s.zones.filter((z) => {
    const a = abilityOf(s.players[z.player], z.slot);
    const hero = unitById(s, z.by);
    if (!hero) return false;
    z.left -= DT;
    if (z.lands && a.trap) {
      if (z.left > 1e-9) return true;
      z.lands = false;
      z.left = a.trap.seconds;
      const mine = s.zones.filter((o) => o.player === z.player && o.slot === z.slot && !o.lands);
      if (mine.length > a.trap.most) mine.sort((o, q) => o.id - q.id)[0].left = 0;
      return true;
    }
    if (a.trap) {
      const first = inside(foesOf(s, hero), z, a.trap.radius).sort((o, q) => dist(o, z) - dist(q, z))[0];
      if (!first) return z.left > 1e-9;
      s.events.push({ type: 'boom', player: z.player, spell: z.slot, x: z.x, z: z.z });
      applyHit(s, hero, first, a.hit!, z.rank, z);
      return false;
    }
    if (a.wall) return z.left > 1e-9;
    if (a.drops) {
      if (isAlive(hero) && dist(hero, z) < a.drops.radius) { s.players[z.player].cooldowns[z.slot] = 0; give(s, hero, 'honed', 8, a.drops.hones); return false; }
      return z.left > 1e-9;
    }
    if (z.lands) {
      if (z.left > 1e-9) return true;
      const fire = a.fueled && s.zones.some((o) => o.player === z.player && o.slot === a.fueled!.by && !o.lands && dist(o, z) < abilityOf(s.players[z.player], o.slot).zone!.radius) ? a.fueled : null;
      if (fire) s.events.push({ type: 'erupt', x: z.x, z: z.z, radius: fire.radius });
      s.events.push({ type: 'boom', player: z.player, spell: z.slot, x: z.x, z: z.z });
      if (a.shape?.kind === 'area' && a.hit) for (const o of inside(foesOf(s, hero), z, fire ? fire.radius : a.shape.radius)) applyHit(s, hero, o, a.hit, z.rank, z, fire ? fire.times : 1);
      if (a.recoil && isAlive(hero)) blow(hero, hero, hero.maxHp * a.recoil);
      if (!a.zone) return false;
      // What it leaves behind begins now.
      z.id = s.nextId++;
      z.lands = false;
      z.left = a.zone.seconds;
      if (a.zone.after && a.zone.hit) z.wait = a.zone.every; // whoever is under it sees it coming
      return true;
    }
    if (!a.zone) return false;
    if (!a.zone.range && !z.tail) {
      if (!isAlive(hero)) return false;
      z.x = hero.x;
      z.z = hero.z;
    }
    z.wait -= DT;
    // Its beat is the cloud's, so that both hurt in the same moment.
    if (a.trail && !z.tail && !s.zones.concat(left).some((o) => o.tail && o.player === z.player && o.slot === z.slot && dist(o, z) < a.trail!.every))
      left.push({ ...z, id: s.nextId++, tail: true, left: a.trail.seconds, wait: z.wait <= 1e-9 ? z.wait + a.zone.every : z.wait });
    if (z.wait <= 1e-9) {
      z.wait += a.zone.every;
      if (a.zone.hit) for (const o of inside(foesOf(s, hero), z, z.tail ? a.trail!.radius : a.zone.radius)) {
        const once = `${z.player} ${z.slot} ${o.id}`;
        if (a.trail && met.has(once)) continue;
        met.add(once);
        applyHit(s, hero, o, a.zone.hit, z.rank, z);
      }
      if (a.zone.boost) for (const o of friendsNear(s, hero, z, a.zone.radius)) { involve(s, z.player, o); boost(s, o, a.zone.boost, z.rank, 0, a.scales, mightOf(s.players[z.player], hero)); }
    }
    return z.left > 1e-9;
  });
  s.zones.push(...left);
}

// ---------------------------------------------------------------- summoned creatures

/** They fight what is near, help with what their warden attacks, and otherwise keep close. */
export function thinkPet(s: GameState, u: Unit) {
  const hero = heroOf(s, u.owner!);
  const st = statsOf(u);
  const meant = isAlive(hero) && hero.order.kind === 'attack' ? targetById(s, hero.order.target) : undefined;
  const helps = meant && isAlive(meant) && meant.team !== u.team && reaches(s, u, meant) && dist(meant, u) < (st.speed ? 24 : st.range + radiusOf(meant)) && canSee(s, u.team, meant) ? meant : undefined;
  const target = helps ?? nearestEnemy(s, u, st.aggro, (t) => !isBuilding(t));
  if (target) return fight(s, u, target);
  if (!st.speed || !isAlive(hero)) return;
  if (dist(u, hero) > 40) { const at = nearestFree(hero); u.x = at.x; u.z = at.z; u.path = []; } // left behind by a recall or a blink
  else approach(s, u, hero, 5 + (u.id % 3));
}

/** Kept here for the computer players: whether an ability is meant for enemies, and how far it reaches. */
export function reachOf(a: Ability): number {
  const shape = a.shape;
  if (a.pounce) return a.pounce.reach;
  if (shape && 'range' in shape) return shape.range + (shape.kind === 'area' ? shape.radius : 0);
  const moves = a.dash?.[0] ?? a.blink?.[0] ?? 0;
  if (shape?.kind === 'nova') return shape.radius + (shape.start ? 0 : moves);
  return a.zone ? a.zone.range + a.zone.radius : moves;
}

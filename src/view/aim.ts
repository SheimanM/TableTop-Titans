// Aiming an ability: which key is held or waiting for a click, and what it shows on the ground until it goes off.
//   quick:   hold the key to see where it reaches, let go to use it at the pointer.
//   regular: press the key to see where it reaches, left-click to use it there.
// What works all around the caster shows its area in the same way. A right click or Escape calls it off either way.
// Only what the caster does to themselves goes off as soon as the key is pressed.

import * as THREE from 'three';
import { HERO } from '../sim/balance';
import { heroOf, isAlive, radiusOf, statsOf, unitById, type GameState, type Unit } from '../sim/game';
import { dist, type Point } from '../sim/map';
import { aimedEnemy, aimedFriend, pouncedOn } from '../sim/spells';
import { wardenOf, type Ability, type Slot } from '../sim/wardens';
import { circle, erase, outline, strip, wedge, type Outline } from './outline';

export type Targeting = 'quick' | 'regular';
const KEY = 'targeting';
/** Chosen before the match, and remembered on this computer. */
export const targeting = {
  get now(): Targeting { try { return localStorage.getItem(KEY) === 'regular' ? 'regular' : 'quick'; } catch { return this.kept; } },
  set now(how: Targeting) { this.kept = how; try { localStorage.setItem(KEY, how); } catch { /* it still counts until the page closes */ } },
  kept: 'quick' as Targeting,
};

const SHOWN = 'attack range';
/** Whether the range of attacks is always in the picture. Remembered on this computer as well. */
export const attackRange = {
  get on(): boolean { try { return localStorage.getItem(SHOWN) === 'on'; } catch { return this.kept; } },
  set on(is: boolean) { this.kept = is; try { localStorage.setItem(SHOWN, is ? 'on' : 'off'); } catch { /* as above */ } },
  kept: false,
};
/** A tap of Alt, and not Alt with another key or leaving the window with Alt+Tab. */
export const altTap = {
  clean: false,
  down(key: string) { this.clean = key === 'Alt'; },
  /** Whether that was one. */
  up(key: string): boolean { const tapped = key === 'Alt' && this.clean; if (tapped) this.clean = false; return tapped; },
};

const [REACH, NEAR, HITS, FRIEND, NOBODY, ATTACK] = [0x9fd8ff, 0xffe08a, 0xffffff, 0x6dff8a, 0xa8a8a8, 0xffb35a];
/** What flies to the edge of the map is drawn this far at most. */
const FARTHEST = 90;

export function needsAim(a: Ability): boolean {
  return !!(a.dash ?? a.blink ?? a.leap ?? a.shape ?? a.zone) || typeof a.gives === 'object';
}
/** Whether it is meant for somebody, instead of a place or a direction. */
const picks = (a: Ability): 'enemy' | 'friend' | null => (a.shape?.kind === 'one' ? 'enemy' : typeof a.gives === 'object' && 'friend' in a.gives ? 'friend' : null);

export interface Pointer {
  /** Where the pointer meets the ground. */
  at: Point;
  /** The enemy under it, and the friend. Apart, so that nobody hides one behind the other. */
  foe: number | null;
  friend: number | null;
}

/** One flat drawing. It is only built again when its shape changes. */
class Mark {
  private root: THREE.Group | null = null;
  private made = '';
  constructor(private scene: THREE.Object3D) {}
  show(key: string, points: () => Outline, color: number, at: Point, facing = 0, fill = 0.1, wide?: number) {
    if (this.made !== `${key} ${color}`) {
      this.hide();
      this.made = `${key} ${color}`;
      this.scene.add((this.root = outline(points(), color, fill, wide)));
    }
    this.root!.position.x = at.x;
    this.root!.position.z = at.z;
    this.root!.rotation.y = facing;
  }
  hide() { if (this.root) erase(this.root); this.root = null; this.made = ''; }
}

export class Aim {
  /** The ability that is being aimed. */
  slot: Slot | null = null;
  /** Outside a match nothing stays in the picture. */
  plays = true;
  private marks: Mark[];
  private used = 0;

  constructor(scene: THREE.Object3D, private fire: (slot: Slot, at: Point) => void) { this.marks = Array.from({ length: 12 }, () => new Mark(scene)); }

  /** Its key went down. `ready` is false when it can't be used now, and then the game says why. */
  press(slot: Slot, a: Ability, ready: boolean, state: GameState, me: number, p: Pointer | null) {
    const again = this.slot === slot;
    this.cancel();
    if (again && targeting.now === 'regular') return;
    if (ready && needsAim(a)) { this.slot = slot; return; }
    this.fire(slot, this.point(a, state, me, p));
  }
  /** Its key came up. */
  release(slot: Slot, state: GameState, me: number, p: Pointer | null) {
    if (this.slot === slot && targeting.now === 'quick') this.shoot(state, me, p);
  }
  /** The left button went down. Says whether that was meant for an ability. */
  click(state: GameState, me: number, p: Pointer | null): boolean {
    if (!this.slot) return false;
    // While a key is held the click has nothing to do, but it should not select anything either.
    if (targeting.now === 'regular') this.shoot(state, me, p);
    return true;
  }
  /** Says whether there was anything to call off. */
  cancel(): boolean { const had = !!this.slot; this.slot = null; return had; }

  private shoot(state: GameState, me: number, p: Pointer | null) {
    const slot = this.slot!;
    this.cancel();
    this.fire(slot, this.point(wardenOf(state.players[me].warden).abilities[slot], state, me, p));
  }

  /** The place that goes to the game: whoever is under the pointer for what is meant for somebody, and never a spot inside the caster's own body. */
  private point(a: Ability, state: GameState, me: number, p: Pointer | null): Point {
    const hero = heroOf(state, me);
    const ahead = { x: hero.x + Math.sin(hero.facing) * 8, z: hero.z + Math.cos(hero.facing) * 8 };
    if (!p) return ahead;
    const kind = picks(a);
    const under = kind === 'enemy' ? p.foe : kind === 'friend' ? p.friend : null;
    // Next to everyone the nearest is taken, but here too a warden goes first.
    const who = under !== null ? unitById(state, under) : a.shape?.kind === 'one' ? aimedEnemy(state, hero, p.at, a.shape.range, (u) => u.kind === 'hero') : undefined;
    if (who) return { x: who.x, z: who.z };
    if (kind) return p.at;
    const d = dist(hero, p.at);
    if (d >= HERO.radius) return p.at;
    const way = d > 0.01 ? { x: (p.at.x - hero.x) / d, z: (p.at.z - hero.z) / d } : { x: Math.sin(hero.facing), z: Math.cos(hero.facing) };
    return { x: hero.x + way.x * HERO.radius, z: hero.z + way.z * HERO.radius };
  }

  /** Call for each picture. `drawn` says where someone stands in it. */
  draw(state: GameState, me: number, p: Pointer | null, drawn: (id: number) => Point | null) {
    this.used = 0;
    const hero = heroOf(state, me);
    if (!isAlive(hero)) this.cancel();
    else {
      const here = drawn(hero.id) ?? hero;
      if (attackRange.on && this.plays) this.put(`c${statsOf(hero).range}`, () => circle(statsOf(hero).range + HERO.radius, 72), ATTACK, here, 0, 0.05);
      if (this.slot) this.preview(state, me, hero, here, wardenOf(hero.warden!).abilities[this.slot], p, drawn);
    }
    for (let i = this.used; i < this.marks.length; i++) this.marks[i].hide();
  }

  private put(key: string, points: () => Outline, color: number, at: Point, facing = 0, fill?: number, wide?: number) { this.marks[this.used++]?.show(key, points, color, at, facing, fill, wide); }
  private ring(r: number, color: number, at: Point, fill = 0) { this.put(`r${r} ${fill}`, () => circle(r, r > 12 ? 96 : 56), color, at, 0, fill); }

  private preview(state: GameState, me: number, hero: Unit, here: Point, a: Ability, p: Pointer | null, drawn: (id: number) => Point | null) {
    const rank = Math.max(1, state.players[me].spells[this.slot!]);
    const aim = this.point(a, state, me, p);
    const d = Math.max(0.01, dist(here, aim));
    const way = { x: (aim.x - here.x) / d, z: (aim.z - here.z) / d };
    const facing = Math.atan2(way.x, way.z);
    const upTo = (far: number): Point => { const k = Math.min(far, d); return { x: here.x + way.x * k, z: here.z + way.z * k }; };
    const { shape: s, zone: z } = a;
    // All around the caster, wherever the pointer is.
    if (a.pounce) {
      const prey = pouncedOn(state, hero, a.pounce.reach);
      this.ring(a.pounce.reach + HERO.radius, REACH, here);
      if (prey) this.ring(radiusOf(prey) + 0.35, HITS, drawn(prey.id) ?? prey, 0.3);
      if (s?.kind === 'nova') this.ring(s.radius, HITS, (prey && drawn(prey.id)) ?? here, 0.1);
      return;
    }
    if (!a.dash && !a.blink && !picks(a) && (s?.kind === 'nova' || (!s && !z?.range))) {
      const friends = typeof a.gives === 'object' && 'friends' in a.gives ? a.gives.friends : 0;
      if (s?.kind === 'nova') this.ring(s.radius, HITS, here, 0.14);
      if (z) this.ring(z.radius, z.hit ? HITS : FRIEND, here, 0.14);
      // Just inside the other one if both reach equally far.
      if (friends) this.ring(friends - 0.3, FRIEND, here, 0.04);
      return;
    }
    // Nothing can be aimed closer than this.
    this.ring(HERO.radius, NEAR, here);

    const kind = picks(a);
    if (kind) {
      const range = s?.kind === 'one' ? s.range : (a.gives as { friend: number }).friend;
      const whom = kind === 'enemy' ? aimedEnemy(state, hero, aim, range) : aimedFriend(state, hero, aim, range);
      const color = kind === 'friend' ? FRIEND : HITS;
      this.ring(range + (kind === 'enemy' ? HERO.radius : 0), REACH, here);
      if (whom) this.ring(radiusOf(whom) + 0.35, color, drawn(whom.id) ?? whom, 0.3);
      else this.ring(1.2, NOBODY, aim, 0.1);
      if (s?.kind === 'nova') this.ring(s.radius, HITS, here, 0.08);
      return;
    }
    const far = a.dash?.[rank - 1] ?? a.blink?.[rank - 1];
    if (far) {
      const lands = s?.kind === 'nova' && !s.start;
      const goes = a.dash && (!lands || a.rams) ? far : Math.min(far, d);
      const end = { x: here.x + way.x * goes, z: here.z + way.z * goes };
      this.ring(far, REACH, here);
      const long = Math.round(goes * 4) / 4;
      if (a.dash) this.put(`p${long}`, () => strip(long, HERO.radius * 2), REACH, here, facing, 0.12, 0.05);
      this.ring(HERO.radius, HITS, end, 0.15);
      if (s?.kind === 'nova') this.ring(s.radius, HITS, lands ? end : here, 0.12);
    }
    if (s?.kind === 'line') {
      this.ring(s.range, REACH, here);
      this.put(`l${s.range} ${s.width}`, () => strip(s.range, s.width), HITS, here, facing, 0.16);
    }
    if (s?.kind === 'arc') {
      this.ring(s.range, REACH, here);
      this.put(`a${s.range} ${s.arc}`, () => wedge(s.range, s.arc), HITS, here, facing, 0.16);
      const bash = a.combo?.bash;
      if (bash) this.put(`a${bash.range} ${bash.arc}`, () => wedge(bash.range, bash.arc), HITS, here, facing, 0.1);
    }
    if (s?.kind === 'shot') {
      const long = Math.min(s.range, FARTHEST);
      if (s.range < FARTHEST) this.ring(s.range, REACH, here);
      const { count, arc } = s.fan ?? { count: 1, arc: 0 };
      for (let i = 0; i < count; i++) this.put(`l${long} ${s.width}`, () => strip(long, s.width), HITS, here, facing + (count > 1 ? (i / (count - 1) - 0.5) * arc : 0), count > 1 ? 0.08 : 0.16);
    }
    if (s?.kind === 'area') {
      this.ring(s.range, REACH, here);
      this.ring(s.radius, HITS, upTo(s.range), 0.16);
      if (a.trap) this.ring(a.trap.radius, NEAR, upTo(s.range), 0.2);
    } else if (z?.range) {
      this.ring(z.range, REACH, here);
      this.ring(z.radius, z.hit ? HITS : FRIEND, upTo(z.range), 0.16);
    }
  }

  dispose() { for (const m of this.marks) m.hide(); }
}

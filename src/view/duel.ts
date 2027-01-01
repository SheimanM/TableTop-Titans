// The two wardens in the middle of the battle behind the menu. They fight by the rules of the game, with all their abilities, but nobody ever falls.

import { HERO, TICK_RATE } from '../sim/balance';
import { duel, pickSpell } from '../sim/bot';
import { createGame, heroOf, isPet, statsOf, step, type Command, type GameState } from '../sim/game';
import { dist, type Point } from '../sim/map';
import { SLOTS, wardenOf, type Slot, type WardenId } from '../sim/wardens';
import { SIDES, type Side } from './skirmish';

/** Open ground on the map of the game, large enough for a duel. The battle is drawn around it. */
export const STAGE: Point = { x: 148, z: -144 };
/** How far from its middle they may get, along the trail and across it. */
export const ROOM = { x: 8.5, z: 4.5 };
/** Where they come from. */
const ENTERS = 30;
/** So hurt that they have reason to use everything they can do, and not hurt enough to be finished off. */
const HEALTH = 0.6;
/** Seconds between two abilities, and between two ultimates. */
const [CASTS, ULTIMATES] = [2.2, 15];
/** Seconds between strolls to another spot, and how long one may take. Two archers would stand like statues otherwise. */
const [STAYS, STROLL] = [5, 1.1];

/** A blow that soldiers near it feel too. */
export interface Sweep { side: Side; x: number; z: number; radius: number; damage: number }

export class Duel {
  readonly state: GameState;
  private rests = [0, 0];
  private greats: number[];
  /** Seconds until each of them wanders off, below 0 while they do. */
  private stays = [STAYS, STAYS * 1.5];
  private turns = [0, 2];

  /** In a rehearsal they begin face to face and go through all they can do, one after the other. */
  constructor(readonly wardens: readonly [WardenId, WardenId], private chance: () => number = Math.random, private rehearsing = false) {
    const s = this.state = createGame(['good', 'evil'], wardens);
    s.buildings = [];
    s.units = s.players.map((p) => heroOf(s, p.id));
    this.greats = s.players.map(() => ULTIMATES * (0.3 + chance() * 0.6));
    s.players.forEach((p, i) => {
      for (const k of SLOTS) p.spells[k] = 1;
      Object.assign(heroOf(s, p.id), { x: STAGE.x + (i ? 1 : -1) * (rehearsing ? 5 : ENTERS), z: STAGE.z, facing: ((i ? -1 : 1) * Math.PI) / 2 });
    });
  }

  private orders(player: number): Command[] {
    const s = this.state;
    const p = s.players[player];
    const [me, foe] = [heroOf(s, player), heroOf(s, 1 - player)];
    const at = (spell: Slot): Command[] => [{ player, type: 'cast', spell, x: foe.x, z: foe.z }];
    if (this.rehearsing) {
      me.fx = 'stun' in me.fx || 'silence' in me.fx ? {} : me.fx;
      if (p.busy || me.dash) return [];
      const turn = this.turns[player]++ % 5;
      if (turn === 4) return [{ player, type: 'attack', target: foe.id }];
      p.cooldowns[SLOTS[turn]] = 0;
      return at(SLOTS[turn]);
    }
    if (Math.abs(me.x - STAGE.x) > ROOM.x) return me.order.kind === 'move' ? [] : [{ player, type: 'move', x: STAGE.x + Math.sign(me.x - STAGE.x) * 4, z: STAGE.z }];
    this.rests[player] -= 1 / TICK_RATE;
    this.greats[player] -= 1 / TICK_RATE;
    if (!p.busy && !me.dash && dist(me, foe) < Math.max(12, statsOf(me).range + 6)) {
      if (this.greats[player] <= 0) {
        this.greats[player] = ULTIMATES * (0.8 + this.chance() * 0.6);
        this.rests[player] = CASTS;
        p.cooldowns.r = 0;
        return at('r');
      }
      if (this.rests[player] <= 0) {
        this.rests[player] = CASTS * (0.6 + this.chance() * 0.9);
        const picked = pickSpell(s, player, null);
        if (picked) return [picked];
        // What the computer players would save for later is for showing here.
        const free = SLOTS.filter((k) => k !== 'r' && p.cooldowns[k] <= 0);
        if (free.length) return at(free[Math.floor(this.chance() * free.length)]);
      }
    }
    if (p.busy) return [];
    const stays = this.stays[player] -= 1 / TICK_RATE;
    if (stays < -STROLL) this.stays[player] = STAYS * (0.6 + this.chance() * 0.8);
    else if (stays < 0) {
      if (stays < -1 / TICK_RATE) return [];
      return [{ player, type: 'move', x: STAGE.x + (player ? 1 : -1) * (1 + this.chance() * 6), z: STAGE.z + (this.chance() - 0.5) * 2 * ROOM.z }];
    }
    return duel(s, player, foe);
  }

  /** Runs the game a step further, and tells what the soldiers around them get of it. */
  step(): Sweep[] {
    const s = this.state;
    for (const p of s.players) {
      const h = heroOf(s, p.id);
      h.hp = h.maxHp * HEALTH;
      p.mana = HERO.mana;
    }
    step(s, s.players.flatMap((p) => this.orders(p.id)));
    // Nothing else of the match takes place.
    s.units = s.units.filter((u) => u.kind === 'hero' || isPet(u));
    for (const u of s.units) {
      if (u.kind === 'hero' && Math.abs(u.x - STAGE.x) > ROOM.x + 4 && !this.inside[u.owner!]) continue;
      if (u.kind === 'hero') this.inside[u.owner!] = true;
      u.x = STAGE.x + Math.max(-ROOM.x, Math.min(ROOM.x, u.x - STAGE.x));
      u.z = STAGE.z + Math.max(-ROOM.z, Math.min(ROOM.z, u.z - STAGE.z));
    }
    return s.events.flatMap((e): Sweep[] => {
      if (e.type === 'hit') {
        const [by, hurt] = [s.units.find((u) => u.id === e.by), s.units.find((u) => u.id === e.target)];
        return by && hurt ? [{ side: by.team as Side, x: hurt.x, z: hurt.z, radius: 2.5, damage: 70 }] : [];
      }
      if (e.type !== 'cast') return [];
      const a = wardenOf(this.wardens[e.player]).abilities[e.spell];
      return a.hit || a.zone?.hit || a.summon ? [{ side: SIDES[e.player], x: e.to.x, z: e.to.z, radius: e.spell === 'r' ? 6 : 4, damage: e.spell === 'r' ? 400 : 160 }] : [];
    });
  }
  /** They are held back only once they have arrived. */
  private inside = [false, false];
}

// Shows the graphics card every warden, ability and death of a match once, behind the loading screen.
// The first time anything is drawn, a computer needs a moment to prepare for it, which would otherwise be a stutter in a fight.

import type * as THREE from 'three';
import { DT, HERO, KNACKS, MERCS, SOLDIERS } from '../sim/balance';
import { addUnit, createGame, heroOf, isAlive, step, strike, type Command, type GameState } from '../sim/game';
import type { Point, Team } from '../sim/map';
import { give } from '../sim/spells';
import { SLOTS } from '../sim/wardens';
import { buildAhead } from './buildings';
import { EVERYONE, type Cast } from './cast';
import { SceneView, type Ground } from './scene';
import { TeamSight } from './sight';

/** Open ground beside Good's base. */
const STAGE: Point = { x: -144, z: 144 };
/** Steps of play until everyone falls, and until it is over. */
const [CASTS, ENDS] = [200, 260];

const isReady = (p: THREE.WebGLProgram) => (p as unknown as { isReady(): boolean }).isReady();

export class Rehearsal {
  private sight = new TeamSight(false);
  private view: SceneView;
  private s!: GameState;
  /** First everything is announced, so the card can prepare many things side by side. Then it is drawn, on a single pixel. */
  private drawing = false;
  private turns: number[] = [];

  constructor(private renderer: THREE.WebGLRenderer, canvas: HTMLCanvasElement, ground: Ground, private cast: Cast = EVERYONE) {
    this.view = new SceneView(canvas, ground, this.sight, renderer);
    this.begin();
  }

  /** The same for others. */
  again(cast: Cast) {
    this.cast = cast;
    this.drawing = false;
    this.begin();
  }

  private begin() {
    // Everyone needs somebody to fight.
    const wardens = [...this.cast.wardens];
    while (wardens.length < 2 || wardens.length % 2) wardens.push(wardens[0]);
    const teams = wardens.map((_, i): Team => (i % 2 ? 'evil' : 'good'));
    this.s = createGame(teams, wardens);
    this.turns = teams.map(() => 0);
    this.s.players.forEach((p, i) => {
      for (const k of SLOTS) p.spells[k] = 1;
      Object.assign(heroOf(this.s, p.id), { x: STAGE.x + (i % 2 ? 6 : -6), z: STAGE.z + ((i >> 1) - 4.5) * 4 });
    });
    // Everyone who can turn up in a match, so that the first horse or ogre is no surprise to the card either.
    const { soldiers, monsters } = this.cast;
    for (const [i, kind] of soldiers.entries()) for (const team of ['good', 'evil'] as const) addUnit(this.s, kind, team, null, { x: STAGE.x + (team === 'good' ? -12 : 12), z: STAGE.z + (i - soldiers.length / 2) * 3 });
    for (const [i, kind] of monsters.entries()) addUnit(this.s, kind, 'evil', null, { x: STAGE.x + 16, z: STAGE.z + (i - monsters.length / 2) * 5 });
    this.sight.play(this.s, 'good');
    this.view.play(0, 'good');
    Object.assign(this.view.focus, STAGE);
  }

  private orders(): Command[] {
    const { s } = this;
    return s.players.flatMap((p, i): Command[] => {
      const hero = heroOf(s, p.id);
      const foe = heroOf(s, i ^ 1);
      if (!isAlive(hero)) return [];
      if (s.tick === CASTS) { hero.hp = 0.01; strike(s, foe, hero, 1e6, true); }
      if (s.tick >= CASTS) return [];
      hero.hp = hero.maxHp;
      hero.fx = 'stun' in hero.fx || 'silence' in hero.fx ? {} : hero.fx;
      p.mana = HERO.mana;
      if (p.busy || hero.dash) return [];
      const turn = this.turns[i]++;
      if (turn % 5 === 4) return [{ player: p.id, type: 'attack', target: foe.id }];
      const spell = SLOTS[turn % 5];
      p.cooldowns[spell] = 0;
      return [{ player: p.id, type: 'cast', spell, x: foe.x, z: foe.z }];
    });
  }

  /** Each kind strikes a warden, one after the other, because what flies and what is left behind only shows when they do. */
  private mercenaries() {
    const { s } = this;
    const kind = MERCS[(s.tick - 10) / 8];
    if (!kind) return;
    for (const u of s.units) {
      if (u.kind !== kind || !isAlive(u)) continue;
      const foe = heroOf(s, u.team === 'good' ? 1 : 0);
      strike(s, u, foe, 0, SOLDIERS[kind].range > 5);
      const { splash, slow } = KNACKS[kind] ?? {};
      if (slow) give(s, foe, 'slow', slow.seconds, slow.power, u.id);
      if (splash) s.events.push({ type: 'splash', kind, x: foe.x, z: foe.z, radius: splash.reach });
    }
    // Something bounces off a shield.
    const [archer, shield] = [s.units.find((u) => u.kind === 'archer'), s.units.find((u) => u.kind === 'shieldbearer')];
    if (kind === 'shieldbearer' && archer && shield) strike(s, archer, shield, 0, true);
  }

  /** How much is done, from 0 to 1. Preparing takes the card longer than drawing. */
  get share() {
    const played = Math.min(1, this.s.tick / ENDS);
    if (this.drawing) return 0.6 + 0.4 * played;
    const programs = this.renderer.info.programs!;
    return 0.3 * played + (played < 1 ? 0 : 0.3 * programs.filter(isReady).length / programs.length);
  }

  /** Does a little more. Call it before the real picture is drawn, because that covers it up. False once all is done. */
  next(): boolean {
    buildAhead(1);
    const { s, view, renderer } = this;
    if (s.tick >= ENDS) {
      if (this.drawing) { this.stop(); return false; }
      // Wait for the card, or drawing would have to.
      if (!renderer.info.programs!.every(isReady)) return true;
      this.drawing = true;
      this.begin();
      return true;
    }
    for (let i = 0; i < 3; i++) {
      step(s, this.orders());
      this.mercenaries();
      view.sync(s);
    }
    renderer.setScissorTest(true);
    renderer.setScissor(0, 0, 1, 1);
    view.render(s, 1, DT * 3, null, this.drawing ? 'draw' : 'announce');
    renderer.setScissorTest(false);
    return true;
  }

  stop() { this.view.play(0, 'good'); }
}

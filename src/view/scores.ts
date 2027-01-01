// The detailed scoreboard behind Tab: how everyone is doing, and what they carry.

import { POTIONS } from '../sim/balance';
import { BODY, BODY_NAMES, GEAR, TREES } from '../sim/gear';
import { ASSIST_SECONDS, drinking, enemyOf, type GameState, type Player } from '../sim/game';
import { wardenOf } from '../sim/wardens';
import { itemPicture, metalFor, potionPicture } from './items';
import { GEM_COLOR, TEAM_COLOR } from './models';
import { gearTip, kitTip, plainTip, potionTip } from './words';
import type { Tips } from './tips';

const css = (hex: number) => '#' + hex.toString(16).padStart(6, '0');
const COUNTS = [
  ['kills', 'Kills', 'Kills', 'Enemy wardens defeated, also by their soldiers'],
  ['deaths', 'Deaths', 'Deaths', 'How often their warden has fallen'],
  ['assists', 'Assists', 'Assists', `Enemy wardens a teammate defeated within ${ASSIST_SECONDS} seconds after they hurt that enemy, or healed or protected that teammate`],
  ['soldiers', 'CS', 'Soldiers killed', 'Enemy soldiers and mercenaries their warden finished off. Camp guards don\'t count'],
  ['workers', 'WS', 'Workers killed', 'Enemy workers their warden finished off'],
] as const;
/** Six pieces of equipment, two potions and the consumable. */
const SLOTS = BODY.length + POTIONS.length + 1;

export class Scores {
  private s: GameState | null = null;
  private me = 0;

  constructor(private root: HTMLElement, private tips: Tips) {}

  get open() { return !this.root.hidden; }

  show(open: boolean) {
    this.root.hidden = !open;
    if (open && this.s) this.draw(this.s);
  }

  /** A new match: a row for everyone, the player's own team first. */
  play(s: GameState, me: number, name: (id: number) => string) {
    this.s = s;
    this.me = me;
    const mine = s.players[me].team;
    this.root.innerHTML = [mine, enemyOf(mine)].map((team) => `<table style="--team:${css(TEAM_COLOR[team])}">
      <tr><th>${team === mine ? 'Your team' : 'Enemy team'}</th><th>Level</th>${COUNTS.map(([k, short]) => `<th data-count="${k}">${short}</th>`).join('')}<th>Equipment, potions and consumable</th></tr>
      ${s.players.filter((p) => p.team === team).map((p) => `<tr data-player="${p.id}" class="${p.id === me ? 'me' : ''}">
        <td><strong>${name(p.id)}</strong><span class="soft">${wardenOf(p.warden).name}</span></td><td data-n="level"></td>${COUNTS.map(([k]) => `<td data-n="${k}"></td>`).join('')}
        <td><div class="nine">${'<span class="slot"><span class="pic"></span><b></b></span>'.repeat(SLOTS)}</div></td></tr>`).join('')}</table>`).join('');
    for (const [k, , long, about] of COUNTS) for (const e of this.root.querySelectorAll<HTMLElement>(`[data-count=${k}]`)) this.tips.on(e, () => plainTip(long, about));
    for (const row of this.rows()) row.querySelectorAll<HTMLElement>('.slot').forEach((e, i) => this.tips.on(e, () => this.about(this.playerOf(row), i)));
  }

  private rows = () => [...this.root.querySelectorAll<HTMLElement>('[data-player]')];
  private playerOf = (row: HTMLElement) => this.s!.players[Number(row.dataset.player)];

  private about(p: Player, i: number): string {
    const at = BODY[i];
    if (at) { const worn = p.gear[at]; return worn ? gearTip(worn, p.warden) : plainTip(BODY_NAMES[at], 'Nothing yet'); }
    const potion = i - BODY.length;
    if (POTIONS[potion]) return potionTip(potion);
    return p.kits ? kitTip(p.kits) : plainTip('Consumable', 'Nothing yet');
  }

  draw(s: GameState) {
    this.s = s;
    if (!this.open) return;
    const { team } = s.players[this.me];
    for (const row of this.rows()) {
      const p = this.playerOf(row);
      for (const e of row.querySelectorAll<HTMLElement>('[data-n]')) {
        const n = String(p[e.dataset.n as 'level' | (typeof COUNTS)[number][0]]);
        if (e.textContent !== n) e.textContent = n;
      }
      row.querySelectorAll<HTMLElement>('.slot').forEach((e, i) => {
        const at = BODY[i];
        const potion = i - BODY.length;
        if (at) {
          const worn = p.gear[at];
          fill(e, itemPicture(worn ?? TREES[at][0][0]), worn ? '<i></i>'.repeat(GEAR[worn].tier) : '', worn ? metalFor(worn)[1] : null);
        } else if (POTIONS[potion]) {
          const o = POTIONS[potion];
          // Whether an enemy can drink again is for them to know.
          const left = p.team === team ? p.potions[potion] : 0;
          fill(e, potionPicture(potion, left && !drinking(p, potion) ? 1 - left / (o.refill - o.seconds) : 1), '', css(o.color));
        } else fill(e, itemPicture('kit'), p.kits ? String(p.kits) : '', p.kits ? css(GEM_COLOR) : null);
      });
    }
  }
}

/** Without a color the slot is empty. Nothing is touched unless it changed. */
function fill(e: HTMLElement, picture: string, mark: string, color: string | null) {
  const now = `${picture}|${mark}|${color}`;
  if (shown.get(e) === now) return;
  shown.set(e, now);
  e.querySelector('.pic')!.innerHTML = picture;
  e.querySelector('b')!.innerHTML = mark;
  e.classList.toggle('empty', !color);
  e.style.setProperty('--metal', color ?? 'transparent');
}
const shown = new WeakMap<HTMLElement, string>();

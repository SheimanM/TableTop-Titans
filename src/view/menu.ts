// The screens over the board: start, room, messages and the result.

import type { Skill } from '../sim/bot';
import { TEAM_SIZES, sidesOf, type GameState, type TeamSize } from '../sim/game';
import type { Lobby, Loaded } from '../net/room';
import { CODE_LENGTH, cleanCode } from '../net/peer';
import { SLOTS, WARDEN_IDS, abilityFacts, fromAfar, wardenOf, type WardenId } from '../sim/wardens';
import type { MercKind } from '../sim/balance';
import { targeting, type Targeting } from './aim';
import { SPELL_KEYS, kbd, keyText } from './keys';
import { loadoutBox } from './loadout';
import { portrait } from './portraits';
import { paint } from './words';

const abilityKeys = () => { const k = SPELL_KEYS.map(keyText); return `${k.slice(0, -1).join(', ')} or ${k.at(-1)}`; };
const TARGETING: Record<Targeting, [string, () => string]> = {
  quick: ['Quick', () => `Hold ${abilityKeys()} to see its range. Let go to use it at the pointer`],
  regular: ['Regular', () => `Press ${abilityKeys()} to see its range. Left-click to use it`],
};
const targetingHtml = () => `<div class="choices" role="group" aria-label="Targeting">${(Object.keys(TARGETING) as Targeting[]).map((k) => `<button data-targeting="${k}" class="${k === targeting.now ? 'on' : ''}" aria-pressed="${k === targeting.now}"><strong>${TARGETING[k][0]} targeting</strong>${TARGETING[k][1]()}</button>`).join('')}</div>
  <button class="keys">Change keybinds</button>`;

export interface MenuActions {
  solo(skill: Skill, warden: WardenId | null, size: TeamSize): void;
  host(name: string): void;
  join(code: string, name: string): void;
  leave(): void;
  /** Opens the window for choosing keys. */
  keys(): void;
  seat(seat: number): void;
  remove(seat: number): void;
  /** Null for a surprise. */
  warden(id: WardenId | null): void;
  mercs(list: MercKind[]): void;
  set(options: { fill?: boolean; skill?: Skill }): void;
  resize(size: TeamSize): void;
  start(): void;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class Menu {
  private el = (() => { const e = document.createElement('div'); e.id = 'cover'; document.body.append(e); return e; })();
  private lobbyHtml = '';
  /** The open warden screen, told when someone else takes one. */
  private picking: ((taken: Map<WardenId, string>) => void) | null = null;

  private lobby: { lobby: Lobby; mySeat: number; host: boolean; problem: string | null } | null = null;

  constructor(private act: MenuActions) {}

  hide() { this.el.hidden = true; this.el.className = ''; this.lobbyHtml = ''; this.picking = null; }

  /** `aside` leaves most of the picture free, for the battle behind the menu. */
  private show(html: string, where: '' | 'wide' | 'aside' | 'loading' = '') {
    this.lobbyHtml = '';
    this.picking = null;
    this.el.hidden = false;
    this.el.className = where;
    this.el.innerHTML = `<div class="panel ${where === 'wide' ? 'wide' : ''}">${html}</div>`;
  }
  private field = (q: string) => this.el.querySelector<HTMLInputElement>(q)!;
  private on(q: string, f: () => void) { this.el.querySelector(q)?.addEventListener('click', f); }

  private mercs = { open: false };
  private showMercs() { loadoutBox(this.el.querySelector('.mercs')!, this.act.mercs, this.mercs); }

  /** Your own way of aiming. It stays for the match and is remembered for the next one. */
  private listenTargeting() {
    this.on('.keys', this.act.keys);
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-targeting]')) b.addEventListener('click', () => {
      targeting.now = b.dataset.targeting as Targeting;
      for (const o of this.el.querySelectorAll<HTMLElement>('[data-targeting]')) { o.classList.toggle('on', o === b); o.setAttribute('aria-pressed', String(o === b)); }
    });
  }

  home(code = '', problem = '') {
    this.mercs.open = false;
    const name = localStorage.getItem('name') ?? '';
    let size = TEAM_SIZES.find((n) => String(n) === localStorage.getItem('size')) ?? 2;
    this.show(`
      <h1>TableTop Titans</h1>
      <p>Gather, build a barracks, send soldiers down the lanes and destroy the enemy keep.</p>
      <div class="mercs"></div>
      <h2>Play alone</h2>
      <div class="sizes" role="group" aria-label="Wardens on each side">${TEAM_SIZES.map((n) => `<button data-size="${n}">${n}v${n}</button>`).join('')}</div>
      <div class="choices">
        <button data-skill="easy"><strong>Easy</strong>Computer players build slowly and keep small armies</button>
        <button data-skill="normal"><strong>Normal</strong>Computer players play at full strength</button>
      </div>
      <h2>Play with friends</h2>
      <label>Your name <input id="name" maxlength="16" autocomplete="off" value="${esc(name)}"></label>
      <div class="online">
        <button id="create">Create a room</button>
        <form id="join"><input id="code" aria-label="Room code" placeholder="Room code" maxlength="${CODE_LENGTH + 2}" autocomplete="off" value="${esc(code)}"><button>Join</button></form>
      </div>
      <h2>Targeting</h2>
      ${targetingHtml()}
      <div class="problem" role="alert">${esc(problem)}</div>`, 'aside');
    const who = () => {
      const n = this.field('#name').value.trim() || 'Player';
      localStorage.setItem('name', n);
      return n;
    };
    this.listenTargeting();
    this.showMercs();
    const showSize = () => { for (const b of this.el.querySelectorAll<HTMLElement>('[data-size]')) { const on = Number(b.dataset.size) === size; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } };
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-size]')) b.addEventListener('click', () => { size = Number(b.dataset.size) as TeamSize; localStorage.setItem('size', String(size)); showSize(); });
    showSize();
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-skill]')) {
      b.addEventListener('click', () => {
        const last = localStorage.getItem('warden');
        this.wardens({
          chosen: WARDEN_IDS.find((id) => id === last) ?? null, taken: new Map(), done: 'Start match',
          pick: (id) => { localStorage.setItem('warden', id ?? ''); this.act.solo(b.dataset.skill as Skill, id, size); },
          back: () => this.home(code),
        });
      });
    }
    this.on('#create', () => this.act.host(who()));
    this.el.querySelector('#join')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const c = cleanCode(this.field('#code').value);
      if (c.length === CODE_LENGTH) this.act.join(c, who());
      else this.el.querySelector('.problem')!.textContent = `A room code has ${CODE_LENGTH} letters and numbers`;
    });
  }

  message(title: string, text: string, button = 'Cancel') {
    this.show(`<h1>${esc(title)}</h1><p>${esc(text)}</p><button id="leave">${esc(button)}</button>`, 'aside');
    this.on('#leave', this.act.leave);
  }

  /** All twenty wardens, with what each of them does. */
  private wardens(o: { chosen: WardenId | null; taken: Map<WardenId, string>; done: string; pick(id: WardenId | null): void; back(): void }) {
    let shown: WardenId | null = o.chosen;
    let { taken } = o;
    this.show(`
      <div class="row"><h1>Choose your warden</h1><button id="back">Back</button></div>
      <div class="roster">
        <div class="faces">
          ${WARDEN_IDS.map((id) => `<button data-warden="${id}"><img alt="" src="${portrait(id)}"><span>${esc(wardenOf(id).name)}</span></button>`).join('')}
          <button data-warden="" class="surprise"><b>?</b><span>Surprise me</span></button>
        </div>
        <div class="about"></div>
      </div>`, 'wide');
    const draw = () => {
      for (const b of this.el.querySelectorAll<HTMLButtonElement>('[data-warden]')) {
        const id = b.dataset.warden as WardenId | '';
        b.classList.toggle('on', (shown ?? '') === id);
        b.classList.toggle('taken', !!id && taken.has(id));
      }
      const who = shown && taken.get(shown);
      const w = shown && wardenOf(shown);
      // The bars compare with the strongest of all wardens.
      const bar = (label: string, v: number, most: number) => `<span>${label}</span><div class="xp"><i style="transform:scaleX(${(v / most).toFixed(2)})"></i></div>`;
      this.el.querySelector('.about')!.innerHTML = `
        ${w ? `<div class="who"><img alt="" src="${portrait(shown!)}"><div><h2>${esc(w.name)}</h2><div>${esc(w.title)}</div><div class="soft">${w.class ? paint(`${w.class} damage`) : ''}. ${w.role}, ${fromAfar(shown!) ? 'fights from afar. Has Flak, so abilities and attacks can hit what flies' : 'fights up close'}</div></div></div>
        <p>${paint(w.about)}.</p>
        <div class="bars">${bar('Health', w.hp, 760)}${bar('Attack', w.damage / w.attackEvery, 60)}${bar('Reach', w.range, 13.5)}</div>
        <dl>${SLOTS.map((k, i) => { const a = w.abilities[k]; return `<dt>${kbd(SPELL_KEYS[i])}</dt><dd><strong>${esc(a.name)}</strong> ${paint(a.about)}.<div class="soft">${paint(abilityFacts(a))}</div></dd>`; }).join('')}</dl>`
    : '<h2>Surprise me</h2><p>You get a random warden that nobody else has when the match starts.</p>'}
        <button id="done" ${who ? 'disabled' : ''}>${who ? `${esc(who)} has this warden` : o.done}</button>`;
      this.on('#done', () => o.pick(shown));
    };
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-warden]')) {
      b.addEventListener('click', () => { shown = (b.dataset.warden || null) as WardenId | null; draw(); });
      b.addEventListener('dblclick', () => { if (!shown || !taken.has(shown)) o.pick(shown); });
    }
    this.on('#back', o.back);
    this.picking = (now) => { taken = now; draw(); };
    draw();
  }

  room(lobby: Lobby, mySeat: number, host: boolean, problem: string | null) {
    const taken = () => new Map(lobby.seats.flatMap((s, i) => (s?.warden && i !== mySeat ? [[s.warden, s.name] as const] : [])));
    if (this.picking) { this.lobby = { lobby, mySeat, host, problem }; return this.picking(taken()); }
    const seat = (i: number) => {
      const s = lobby.seats[i];
      if (s) return `<div class="seat">${s.warden ? `<img alt="" src="${portrait(s.warden)}">` : '<b class="unknown">?</b>'}<div>${esc(s.name)}${i === mySeat ? ' (you)' : ''}<div class="soft">${s.warden ? esc(wardenOf(s.warden).name) : 'Random warden'}</div></div>${host && i !== mySeat ? `<button data-remove="${i}" aria-label="Remove ${esc(s.name)}">Remove</button>` : ''}</div>`;
      return `<button class="seat" data-seat="${i}">${lobby.fill ? 'Computer' : 'Empty'}<span>Move here</span></button>`;
    };
    const side = (team: 'good' | 'evil') => `<div class="side ${team}"><h2>${team === 'good' ? 'Good' : 'Evil'}</h2>
      ${sidesOf(lobby.size).map((t, i) => (t === team ? seat(i) : '')).join('')}</div>`;
    const link = location.protocol.startsWith('http') ? `${location.origin}${location.pathname}#room=${lobby.code}` : '';
    const html = `
      <h1>Room <span class="code">${esc(lobby.code)}</span></h1>
      <p>Give your friends this code. They choose Play with friends, type it in and join.</p>
      ${link ? '<button id="copy">Copy invite link</button>' : ''}
      <div class="sizes" role="group" aria-label="Wardens on each side">${TEAM_SIZES.map((n) => `<button data-size="${n}" class="${n === lobby.size ? 'on' : ''}" aria-pressed="${n === lobby.size}" ${host && lobby.seats.filter(Boolean).length <= n * 2 ? '' : 'disabled'}>${n}v${n}</button>`).join('')}</div>
      <div class="sides">${side('good')}${side('evil')}</div>
      <button id="warden">Choose your warden</button>
      <div class="mercs"></div>
      <h2>Your targeting</h2>
      ${targetingHtml()}
      <label class="tick"><input type="checkbox" id="fill" ${lobby.fill ? 'checked' : ''} ${host ? '' : 'disabled'}> Fill empty places with computer players</label>
      ${lobby.fill ? `<label>Computer strength <select id="skill" ${host ? '' : 'disabled'}>
        <option value="easy" ${lobby.skill === 'easy' ? 'selected' : ''}>Easy</option><option value="normal" ${lobby.skill === 'normal' ? 'selected' : ''}>Normal</option></select></label>` : ''}
      <div class="problem" role="status">${host ? esc(problem ?? '') : 'Waiting for the host to start'}</div>
      <div class="row"><button id="leave">Leave</button>${host ? `<button id="go" ${problem ? 'disabled' : ''}>Start match</button>` : ''}</div>`;
    // Redraw only on a change, so an open menu isn't closed under the pointer.
    if (html === this.lobbyHtml && !this.el.hidden) return;
    // And stay where they had scrolled to.
    const down = this.lobbyHtml ? this.el.firstElementChild!.scrollTop : 0;
    this.show(html, 'aside');
    this.lobbyHtml = html;
    this.listenTargeting();
    this.showMercs();
    this.el.firstElementChild!.scrollTop = down;
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-seat]')) b.addEventListener('click', () => this.act.seat(Number(b.dataset.seat)));
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-remove]')) b.addEventListener('click', () => this.act.remove(Number(b.dataset.remove)));
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-size]')) b.addEventListener('click', () => this.act.resize(Number(b.dataset.size) as TeamSize));
    this.on('#warden', () => {
      this.lobby = { lobby, mySeat, host, problem };
      // Back to the room as it is by then, since others may have come and gone.
      const close = () => { this.picking = null; const l = this.lobby!; this.room(l.lobby, l.mySeat, l.host, l.problem); };
      this.wardens({ chosen: lobby.seats[mySeat]?.warden ?? null, taken: taken(), done: 'Choose', back: close, pick: (id) => { close(); this.act.warden(id); } });
    });
    this.on('#copy', () => {
      const b = this.el.querySelector('#copy')!;
      navigator.clipboard.writeText(link).then(() => { b.textContent = 'Copied'; }, () => { b.textContent = link; });
    });
    this.el.querySelector('#fill')!.addEventListener('change', (e) => this.act.set({ fill: (e.target as HTMLInputElement).checked }));
    this.el.querySelector('#skill')?.addEventListener('change', (e) => this.act.set({ skill: (e.target as HTMLSelectElement).value as Skill }));
    this.on('#leave', this.act.leave);
    this.on('#go', this.act.start);
  }

  /** Hides the board while it is made ready. */
  loading(state: GameState, me: number, names: string[] | null) {
    const seat = (p: GameState['players'][number]) => {
      const name = names?.[p.id] ?? (p.id === me ? 'You' : 'Computer');
      return `<div class="seat" data-load="${p.id}"><img alt="" src="${portrait(p.warden)}"><div>${esc(name)}${names && p.id === me ? ' (you)' : ''}<div class="soft">${esc(wardenOf(p.warden).name)}</div>
        <div class="xp" role="progressbar" aria-label="${esc(name)}" aria-valuemin="0" aria-valuemax="100"><i></i></div></div><em></em></div>`;
    };
    const side = (team: 'good' | 'evil') => `<div class="side ${team}"><h2>${team === 'good' ? 'Good' : 'Evil'}</h2>${state.players.map((p) => (p.team === team ? seat(p) : '')).join('')}</div>`;
    this.show(`<h1>Getting the match ready</h1><div class="sides">${side('good')}${side('evil')}</div>
      <div class="row"><span class="soft" id="wait" role="status"></span><button id="leave">Leave</button></div>`, 'loading');
    this.on('#leave', this.act.leave);
  }

  /** Moves the bars of the loading screen. */
  loaded(list: Loaded[], me: number) {
    list.forEach((l, i) => {
      const row = this.el.querySelector(`[data-load="${i}"]`);
      if (!row) return;
      const share = l === 'computer' ? 1 : l === 'away' ? 0 : l;
      const bar = row.querySelector<HTMLElement>('.xp')!;
      bar.setAttribute('aria-valuenow', String(Math.floor(share * 100)));
      bar.querySelector('i')!.style.transform = `scaleX(${share.toFixed(3)})`;
      const says = l === 'away' ? 'Left' : share === 1 ? 'Ready' : `${Math.floor(share * 100)}%`;
      const e = row.querySelector('em')!;
      if (e.textContent !== says) e.textContent = says;
      row.classList.toggle('ready', share === 1);
    });
    const wait = this.el.querySelector('#wait');
    const says = list[me] === 1 ? 'Waiting for the others' : '';
    if (wait && wait.textContent !== says) wait.textContent = says;
  }

  /** `again` is what the button says, or null when only the host can go on. */
  result(html: string, again: string | null, then: () => void) {
    this.show(`${html}<div class="row">${again ? `<button id="again">${esc(again)}</button>` : '<span class="soft">Waiting for the host to return to the room</span>'}</div>`);
    this.on('#again', then);
  }
}

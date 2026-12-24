// The screens over the board: start, room, messages and the result.

import type { Skill } from '../sim/bot';
import { SEAT_TEAMS, type Lobby } from '../net/room';
import { CODE_LENGTH, cleanCode } from '../net/peer';
import { SLOTS, WARDEN_IDS, abilityFacts, wardenOf, type WardenId } from '../sim/wardens';
import { portrait } from './portraits';

export interface MenuActions {
  solo(skill: Skill, warden: WardenId | null): void;
  host(name: string): void;
  join(code: string, name: string): void;
  leave(): void;
  seat(seat: number): void;
  remove(seat: number): void;
  /** Null for a surprise. */
  warden(id: WardenId | null): void;
  set(options: { fill?: boolean; skill?: Skill }): void;
  start(): void;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class Menu {
  private el = document.getElementById('cover')!;
  private lobbyHtml = '';
  /** The open warden screen, told when someone else takes one. */
  private picking: ((taken: Map<WardenId, string>) => void) | null = null;

  private lobby: { lobby: Lobby; mySeat: number; host: boolean; problem: string | null } | null = null;

  constructor(private act: MenuActions) {}

  hide() { this.el.hidden = true; this.lobbyHtml = ''; this.picking = null; }

  private show(html: string, wide = false) {
    this.lobbyHtml = '';
    this.picking = null;
    this.el.hidden = false;
    this.el.innerHTML = `<div class="panel ${wide ? 'wide' : ''}">${html}</div>`;
  }
  private on(q: string, f: () => void) { this.el.querySelector(q)?.addEventListener('click', f); }
  private field = (q: string) => this.el.querySelector<HTMLInputElement>(q)!;

  home(code = '', problem = '') {
    const name = localStorage.getItem('name') ?? '';
    this.show(`
      <h1>TableTop Titans</h1>
      <p>Gather, build a barracks, send soldiers down the lanes and destroy the enemy keep.</p>
      <h2>Play alone</h2>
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
      <div class="problem" role="alert">${esc(problem)}</div>`);
    const who = () => {
      const n = this.field('#name').value.trim() || 'Player';
      localStorage.setItem('name', n);
      return n;
    };
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-skill]')) {
      b.addEventListener('click', () => {
        const last = localStorage.getItem('warden');
        this.wardens({
          chosen: WARDEN_IDS.find((id) => id === last) ?? null, taken: new Map(), done: 'Start match',
          pick: (id) => { localStorage.setItem('warden', id ?? ''); this.act.solo(b.dataset.skill as Skill, id); },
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
    this.show(`<h1>${esc(title)}</h1><p>${esc(text)}</p><button id="leave">${esc(button)}</button>`);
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
      </div>`, true);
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
        ${w ? `<div class="who"><img alt="" src="${portrait(shown!)}"><div><h2>${esc(w.name)}</h2><div>${esc(w.title)}</div><div class="soft">${w.role}, ${w.range > 5 ? 'fights from afar' : 'fights up close'}</div></div></div>
        <p>${esc(w.about)}.</p>
        <div class="bars">${bar('Health', w.hp, 760)}${bar('Attack', w.damage / w.attackEvery, 60)}${bar('Reach', w.range, 13.5)}${bar('Speed', w.speed - 9, 4.4)}</div>
        <dl>${SLOTS.map((k) => { const a = w.abilities[k]; return `<dt><kbd>${k.toUpperCase()}</kbd></dt><dd><strong>${esc(a.name)}</strong> ${esc(a.about)}.<div class="soft">${esc(abilityFacts(a))}</div></dd>`; }).join('')}</dl>`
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
      ${SEAT_TEAMS.map((t, i) => (t === team ? seat(i) : '')).join('')}</div>`;
    const link = location.protocol.startsWith('http') ? `${location.origin}${location.pathname}#room=${lobby.code}` : '';
    const html = `
      <h1>Room <span class="code">${esc(lobby.code)}</span></h1>
      <p>Give your friends this code. They choose Play with friends, type it in and join.</p>
      ${link ? '<button id="copy">Copy invite link</button>' : ''}
      <div class="sides">${side('good')}${side('evil')}</div>
      <button id="warden">Choose your warden</button>
      <label class="tick"><input type="checkbox" id="fill" ${lobby.fill ? 'checked' : ''} ${host ? '' : 'disabled'}> Fill empty places with computer players</label>
      ${lobby.fill ? `<label>Computer strength <select id="skill" ${host ? '' : 'disabled'}>
        <option value="easy" ${lobby.skill === 'easy' ? 'selected' : ''}>Easy</option><option value="normal" ${lobby.skill === 'normal' ? 'selected' : ''}>Normal</option></select></label>` : ''}
      <div class="problem" role="status">${host ? esc(problem ?? '') : 'Waiting for the host to start'}</div>
      <div class="row"><button id="leave">Leave</button>${host ? `<button id="go" ${problem ? 'disabled' : ''}>Start match</button>` : ''}</div>`;
    // Redraw only on a change, so an open menu isn't closed under the pointer.
    if (html === this.lobbyHtml && !this.el.hidden) return;
    this.show(html);
    this.lobbyHtml = html;
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-seat]')) b.addEventListener('click', () => this.act.seat(Number(b.dataset.seat)));
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-remove]')) b.addEventListener('click', () => this.act.remove(Number(b.dataset.remove)));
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

  /** `again` is what the button says, or null when only the host can go on. */
  result(html: string, again: string | null, then: () => void) {
    this.show(`${html}<div class="row">${again ? `<button id="again">${esc(again)}</button>` : '<span class="soft">Waiting for the host to return to the room</span>'}</div>`);
    this.on('#again', then);
  }
}

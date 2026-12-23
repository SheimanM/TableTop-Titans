// The screens over the board: start, room, messages and the result.

import type { Skill } from '../sim/bot';
import { SEAT_TEAMS, type Lobby } from '../net/room';
import { CODE_LENGTH, cleanCode } from '../net/peer';

export interface MenuActions {
  solo(skill: Skill): void;
  host(name: string): void;
  join(code: string, name: string): void;
  leave(): void;
  seat(seat: number): void;
  remove(seat: number): void;
  set(options: { fill?: boolean; skill?: Skill }): void;
  start(): void;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class Menu {
  private el = document.getElementById('cover')!;
  private lobbyHtml = '';

  constructor(private act: MenuActions) {}

  hide() { this.el.hidden = true; this.lobbyHtml = ''; }

  private show(html: string) {
    this.lobbyHtml = '';
    this.el.hidden = false;
    this.el.innerHTML = `<div class="panel">${html}</div>`;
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
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-skill]')) b.addEventListener('click', () => this.act.solo(b.dataset.skill as Skill));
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

  room(lobby: Lobby, mySeat: number, host: boolean, problem: string | null) {
    const seat = (i: number) => {
      const s = lobby.seats[i];
      if (s) return `<div class="seat">${esc(s.name)}${i === mySeat ? ' (you)' : ''}${host && i !== mySeat ? `<button data-remove="${i}" aria-label="Remove ${esc(s.name)}">Remove</button>` : ''}</div>`;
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

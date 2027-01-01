// The window where players choose their own keys. The main menu, a room and the help in a match all open the same one.

import { actionFor, bind, codeOf, isChanged, kbd, keyGroups, keyName, resetBinds, type Action } from './keys';

export class Keybinds {
  private el = document.createElement('div');
  /** Waiting for a new key for this. */
  private asking: Action | null = null;
  /** The key that was just chosen. Letting it go must not press the button again. */
  private chosen = '';
  private before: Element | null = null;
  private names = new Map<Action, string>();

  constructor(private opened: () => void) {
    this.el.id = 'keybinds';
    this.el.hidden = true;
    document.body.append(this.el);
    // While it is open the keys belong to it, so nothing happens in the match by accident.
    addEventListener('keydown', (e) => this.down(e), true);
    addEventListener('keyup', (e) => { if (this.chosen && codeOf(e) === this.chosen) { this.chosen = ''; e.preventDefault(); } }, true);
    addEventListener('blur', () => this.ask(null));
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) { if (e.target === this.el) this.close(); return; }
      if (b.dataset.do === 'done') return this.close();
      if (b.dataset.do === 'reset') { resetBinds(); this.ask(null); return this.say('All keys are back to how they were at the start'); }
      for (const a of this.names.keys()) if (a === b.dataset.bind) return this.ask(this.asking === a ? null : a);
    });
  }

  open() {
    if (!this.el.hidden) return;
    this.opened();
    this.before = document.activeElement;
    const groups = keyGroups();
    this.names = new Map(groups.flatMap(([, rows]) => rows));
    this.el.innerHTML = `<div class="panel" role="dialog" aria-modal="true" aria-labelledby="keys-title">
      <div class="row"><h1 id="keys-title">Keybinds</h1><button data-do="done">Done</button></div>
      <p class="said" role="status"></p>
      <div class="groups">${groups.map(([name, rows]) => `<section><h2>${name}</h2>${rows.map(([a, what]) => `<button data-bind="${a}"><span>${what}</span>${kbd(a)}</button>`).join('')}</section>`).join('')}</div>
      <div class="row foot"><span class="soft">Shift with an ability raises it, Shift with a hire sends it at once, and Shift with the chat writes to everyone. Esc calls things off. Shift and Esc can't be changed</span><button data-do="reset">Reset all</button></div></div>`;
    this.el.hidden = false;
    this.ask(null);
    this.el.querySelector<HTMLElement>('[data-bind]')!.focus();
  }

  private close() {
    this.asking = null;
    this.el.hidden = true;
    if (this.before instanceof HTMLElement && this.before.isConnected) this.before.focus();
    // In a match no button may keep the keyboard.
    if (this.before instanceof HTMLElement && this.before.closest('#hud')) this.before.blur();
  }

  private say(text: string) { this.el.querySelector('.said')!.textContent = text; }

  /** Draws the keys, and waits for a new one for `a`. */
  private ask(a: Action | null) {
    if (this.el.hidden) return;
    this.asking = a;
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-bind]')) {
      const mine = b.dataset.bind as Action;
      b.classList.toggle('on', mine === a);
      b.classList.toggle('changed', isChanged(mine));
      b.querySelector('kbd')!.textContent = mine === a ? 'Press a key' : keyName(mine);
    }
    this.say(a ? `Press the new key for: ${this.names.get(a)}. Esc keeps the old one` : 'Click an action, then press the key you want for it');
  }

  private down(e: KeyboardEvent) {
    if (this.el.hidden) return;
    e.stopImmediatePropagation();
    const a = this.asking;
    if (e.key === 'Escape') { e.preventDefault(); if (a) this.ask(null); else this.close(); return; }
    if (!a) {
      if (e.key === 'Alt') e.preventDefault();
      if (e.key === 'Tab') this.stay(e);
      return;
    }
    // Reloading and the like stay the browser's.
    if (e.ctrlKey || e.metaKey) { if (!e.repeat) this.say('Ctrl and the Windows or Command key can\'t be used'); return; }
    e.preventDefault();
    if (e.repeat) return;
    if (e.key === 'Shift') return this.say('Shift is used together with other keys, so it can\'t be changed');
    const code = codeOf(e);
    const had = actionFor(code);
    const done = bind(a, code);
    if ('problem' in done) return this.say(done.problem);
    this.chosen = code;
    this.ask(null);
    const [name, other] = [this.names.get(a), done.swapped && this.names.get(done.swapped)];
    this.say(had === a ? `${name} stays on ${keyName(a)}` : `${name} is now ${keyName(a)}${other ? `. ${other} had that key and is now ${keyName(done.swapped!)}` : ''}`);
  }

  /** Tab goes round inside the window. */
  private stay(e: KeyboardEvent) {
    const all = [...this.el.querySelectorAll<HTMLElement>('button')];
    const [first, last] = [all[0], all[all.length - 1]];
    const at = document.activeElement;
    if (!this.el.contains(at) || at === (e.shiftKey ? first : last)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
  }
}

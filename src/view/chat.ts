// The chat in a match. What people write is only ever put on the page as plain text, never as HTML, so there is nothing in it a browser could run.
// net/room.ts decides who gets a message and how many anyone can send, net/check.ts what a message can hold.

import { CHAT_LONGEST, type ChatTo } from '../net/check';
import { kbd } from './keys';

/** Lines that are kept. Older ones go. */
const MOST = 60;
/** How long a new line shows while the chat is closed. */
const SHOWS_MS = 10_000;

export class Chat {
  private get = <T extends HTMLElement>(q: string) => this.el.querySelector<T>(q)!;
  private log: HTMLElement;
  private input: HTMLInputElement;
  private to: ChatTo = 'team';
  private timer = 0;
  private alone = false;

  /** `send` says why it can't be sent, or null. `opened` lets go of every key that is held. */
  constructor(private el: HTMLElement, private send: (to: ChatTo, text: string) => string | null, private opened: () => void) {
    el.innerHTML = `<div class="log" role="log" aria-label="Chat"></div><p class="problem" role="alert"></p>
      <form><button type="button" class="to"></button><input maxlength="${CHAT_LONGEST}" autocomplete="off" aria-label="Message"></form>
      <button class="hint">Chat ${kbd('chat')}</button>`;
    this.log = this.get('.log');
    this.input = this.get('input');
    this.get('.hint').addEventListener('click', () => this.open('team'));
    const to = this.get('.to');
    // Without taking the keyboard from the message.
    to.addEventListener('pointerdown', (e) => e.preventDefault());
    to.addEventListener('click', () => { this.aim(this.to === 'team' ? 'all' : 'team'); this.input.focus(); });
    this.get('form').addEventListener('submit', (e) => { e.preventDefault(); this.submit(); });
    this.input.addEventListener('blur', () => this.close());
    this.input.addEventListener('keydown', (e) => {
      // What is typed here is not for the match.
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === 'Tab') { e.preventDefault(); this.aim(this.to === 'team' ? 'all' : 'team'); }
      if (e.key === 'Escape') { e.preventDefault(); this.input.blur(); }
      if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) this.submit(); }
    });
  }

  /** A new match. `alone` is against computer players only. */
  play(alone: boolean) {
    this.alone = alone;
    this.log.replaceChildren();
    this.input.value = '';
    clearTimeout(this.timer);
    this.el.classList.remove('on');
    this.close();
  }

  open(to: ChatTo) {
    this.opened();
    this.aim(to);
    this.get('.problem').textContent = '';
    this.el.classList.add('open');
    this.down();
    this.input.focus();
  }
  /** What was written stays for the next time. */
  private close() { this.el.classList.remove('open'); this.down(); }
  private down() { this.log.scrollTop = this.log.scrollHeight; }

  private aim(to: ChatTo) {
    this.to = to;
    this.get('.to').textContent = to === 'team' ? 'Team' : 'Everyone';
    this.el.classList.toggle('all', to === 'all');
    this.input.placeholder = this.alone ? 'Only computer players are here' : to === 'team' ? 'Write to your team' : 'Write to everyone';
  }

  private submit() {
    if (this.input.value.trim()) {
      const problem = this.send(this.to, this.input.value);
      this.get('.problem').textContent = problem ?? '';
      if (problem) return;
      this.input.value = '';
    }
    this.input.blur();
  }

  add(from: { name: string; team: 'good' | 'evil'; me: boolean }, to: ChatTo, text: string) {
    const atEnd = this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight < 30;
    const line = document.createElement('div');
    const part = (tag: string, says: string, kind = '') => { const e = document.createElement(tag); e.textContent = says; e.className = kind; line.append(e); };
    part('small', to === 'team' ? 'Team' : 'All');
    part('b', from.name, from.me ? 'me' : from.team);
    part('span', text);
    this.log.append(line);
    while (this.log.childElementCount > MOST) this.log.firstElementChild!.remove();
    if (atEnd || from.me || !this.el.classList.contains('open')) this.down();
    this.el.classList.add('on');
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.el.classList.remove('on'), SHOWS_MS);
  }
}

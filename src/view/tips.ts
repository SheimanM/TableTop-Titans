// What pops up at whatever the pointer rests on. The browser's own tooltips can't show colors or pictures.

export class Tips {
  private over: HTMLElement | null = null;
  private texts = new WeakMap<HTMLElement, () => string>();
  private html = '';

  constructor(private root: HTMLElement, private box: HTMLElement) {
    root.addEventListener('pointerout', () => { this.over = null; this.draw(); });
    root.addEventListener('pointerover', (e) => { this.over = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]'); this.draw(); });
  }

  /** `html` is asked for again as long as it shows, so it can follow the match. */
  on(e: HTMLElement, html: () => string) {
    e.dataset.tip = '';
    this.texts.set(e, html);
  }

  draw() {
    const e = this.over;
    const shown = !!e && this.root.contains(e) && e.getClientRects().length > 0;
    const html = shown ? this.texts.get(e)?.() ?? '' : '';
    this.box.hidden = !html;
    if (!html) return;
    if (html !== this.html) this.box.innerHTML = this.html = html;
    const [at, mine] = [e!.getBoundingClientRect(), this.box.getBoundingClientRect()];
    const x = Math.max(8, Math.min(innerWidth - mine.width - 8, at.left + at.width / 2 - mine.width / 2));
    const y = at.top - mine.height - 8;
    this.box.style.left = `${Math.round(x)}px`;
    this.box.style.top = `${Math.round(y >= 8 ? y : Math.min(at.bottom + 8, innerHeight - mine.height - 8))}px`;
  }
}

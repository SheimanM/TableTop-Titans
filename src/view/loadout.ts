// The three mercenaries you bring to a match: a box that shows them, and opens to change them.
// They are dragged into place. Clicking one and then the place does the same, for keyboards and small screens.

import { FIRST_MERCS, KNACKS, MERCS, SOLDIERS, isLoadout, type MercKind } from '../sim/balance';
import { plural } from './hud';
import { portrait } from './portraits';

const KEY = 'mercenaries';
/** What you chose last time, or the first three. */
export function loadout(): MercKind[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (isLoadout(kept)) return kept;
  } catch { /* not a list, so begin again */ }
  return [...FIRST_MERCS];
}

/** Moving less than this many pixels is a click. */
const DRAG_MIN = 6;
const name = (k: MercKind) => SOLDIERS[k].name;

/** Fills `root` with the box. `changed` hears of every new choice, which is remembered for the next match too.
 * `was` says whether the box is open, and keeps saying it when the box is made anew. */
export function loadoutBox(root: HTMLElement, changed: (mercs: MercKind[]) => void, was: { open: boolean }) {
  const mine = loadout();
  /** The one that is explained, and the one waiting for its place. */
  let shown: MercKind = mine[0];
  let held: MercKind | null = null;

  const face = (k: MercKind) => `<img alt="" draggable="false" src="${portrait(k)}"><span>${name(k)}</span>`;
  const about = () => {
    const s = SOLDIERS[shown];
    const bar = (label: string, v: number, most: number) => `<span>${label}</span><div class="xp"><i style="transform:scaleX(${Math.min(1, v / most).toFixed(2)})"></i></div>`;
    // What a whole hire brings, next to the strongest of them all. Whoever blows up strikes only once, so their speed says nothing.
    const power = (k: MercKind) => SOLDIERS[k].squad * SOLDIERS[k].damage / (KNACKS[k]?.blast ? 2 : SOLDIERS[k].attackEvery);
    const best = (f: (k: MercKind) => number) => Math.max(...MERCS.map(f));
    return `<div><strong>${name(shown)}</strong><div class="price"><span>${plural(shown)} for ${s.cost.gold} gold</span></div><div>${s.about}.</div></div>
      <div class="bars">${bar('Health', s.squad * s.hp, best((k) => SOLDIERS[k].squad * SOLDIERS[k].hp))}${bar('Attack', power(shown), best(power))}${bar('Reach', s.range, best((k) => SOLDIERS[k].range))}${bar('<span class="is-speed">Speed</span>', s.speed, best((k) => SOLDIERS[k].speed))}</div>`;
  };

  const draw = () => {
    root.classList.toggle('open', was.open);
    root.closest('.panel')?.classList.toggle('arming', was.open);
    root.innerHTML = `
      <div class="row"><h2>Your mercenaries</h2><button data-change aria-expanded="${was.open}">${was.open ? 'Done' : 'Change'}</button></div>
      <div class="three">${mine.map((k, i) => `<button class="merc" data-slot="${i}" title="${SOLDIERS[k].about}">${face(k)}</button>`).join('')}</div>
      ${was.open ? `<div class="soft hint" role="status"></div>
      <div class="pool">${MERCS.map((k) => `<button class="merc" data-merc="${k}">${face(k)}</button>`).join('')}</div>
      <div class="facts"></div>` : ''}`;
    root.querySelector('[data-change]')!.addEventListener('click', () => {
      was.open = !was.open;
      held = null;
      draw();
      root.querySelector<HTMLElement>('[data-change]')!.focus({ preventScroll: true });
      if (was.open) root.scrollIntoView({ block: 'nearest' });
    });
    if (!was.open) return;
    for (const b of root.querySelectorAll<HTMLElement>('.merc')) {
      b.addEventListener('pointerdown', (e) => lift(e, b));
      b.addEventListener('click', () => click(b));
    }
    refresh();
  };
  /** Shows what changed without making the buttons anew, so that nobody loses their place among them. */
  const refresh = () => {
    root.querySelector('.facts')!.innerHTML = about();
    root.querySelector('.hint')!.textContent = held ? `Now choose which of your three the ${name(held).toLowerCase()} replaces` : 'Drag a mercenary onto one of your three to swap it in';
    root.classList.toggle('placing', !!held);
    mine.forEach((k, i) => {
      const slot = root.querySelector<HTMLElement>(`[data-slot="${i}"]`)!;
      if (slot.dataset.kind !== k) { slot.dataset.kind = k; slot.innerHTML = face(k); slot.title = SOLDIERS[k].about; }
    });
    for (const b of root.querySelectorAll<HTMLElement>('[data-merc]')) {
      const k = b.dataset.merc as MercKind;
      b.classList.toggle('mine', mine.includes(k));
      b.classList.toggle('on', shown === k);
      b.setAttribute('aria-label', mine.includes(k) ? `${name(k)}, one of your three` : name(k));
    }
  };

  /** Puts someone in a place. If they already had another one, the two change places. */
  const put = (k: MercKind, slot: number) => {
    const from = mine.indexOf(k);
    held = null;
    shown = k;
    if (from !== slot) {
      if (from >= 0) mine[from] = mine[slot];
      mine[slot] = k;
      localStorage.setItem(KEY, JSON.stringify(mine));
      changed([...mine]);
    }
    refresh();
  };
  const kindOf = (b: HTMLElement) => (b.dataset.merc ?? mine[Number(b.dataset.slot)]) as MercKind;

  let dragged = false;
  const click = (b: HTMLElement) => {
    if (dragged) { dragged = false; return; } // the end of a drag, not a click
    if (held && b.dataset.slot) return put(held, Number(b.dataset.slot));
    shown = kindOf(b);
    held = b.dataset.merc && !mine.includes(shown) && held !== shown ? shown : null;
    refresh();
  };
  /** Someone is picked up, and follows the pointer until they are let go. */
  const lift = (down: PointerEvent, b: HTMLElement) => {
    dragged = false;
    if (down.button !== 0) return;
    const k = kindOf(b);
    let ghost: HTMLElement | null = null;
    let over: HTMLElement | null = null;
    b.setPointerCapture(down.pointerId);
    const move = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      if (!ghost) {
        if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < DRAG_MIN) return;
        dragged = true;
        held = null;
        shown = k;
        refresh();
        ghost = document.createElement('div');
        ghost.className = 'ghost';
        ghost.innerHTML = `<img alt="" src="${portrait(k)}">`;
        document.body.append(ghost);
        b.classList.add('lifted');
        root.classList.add('placing');
      }
      ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -50%)`;
      const at = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.merc');
      // Someone from your three can also be dropped on whoever should take their place.
      const now = at && at !== b && root.contains(at) && (at.dataset.slot || b.dataset.slot) ? at : null;
      if (now === over) return;
      over?.classList.remove('over');
      now?.classList.add('over');
      over = now;
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      if (!ghost) return;
      ghost.remove();
      b.classList.remove('lifted');
      over?.classList.remove('over');
      root.classList.remove('placing');
      // The click that follows comes before this. A drag that ends elsewhere has none.
      setTimeout(() => { dragged = false; });
      if (e.type === 'pointerup' && over) {
        if (over.dataset.slot) put(k, Number(over.dataset.slot));
        else put(kindOf(over), Number(b.dataset.slot));
      }
    };
    // On the window, because the box can be made anew under the pointer when a friend changes something in the room.
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  };
  draw();
}

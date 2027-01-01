// Moves, scales and stretches the parts of the HUD by hand: drag a part, one of its corners or one of its sides. A grid and lock lines keep them in line.
// Only in a game opened from a file on this computer, not online. The layout stays in this browser until it is made the standard one.

import './arrange.css';

const PARTS = {
  score: ['Score and clock', '#score'], stock: ['Resources', '#stock'], chat: ['Chat', '#chat'], note: ['Notices', '#notices'], map: ['Minimap', '#map'],
  spells: ['Abilities and potions', '#spells'], main: ['Warden, build and equipment', '#main'], site: ['Selected building', '#site, #picked'],
  help: ['Help', '#help'], shop: ['Shop', '#shop'],
} as const;
type Part = keyof typeof PARTS;
const NAMES = Object.keys(PARTS) as Part[];
/** Which part of the window a place is counted from. */
const SIDES = ['left', 'center', 'right'] as const;
const ENDS = ['top', 'middle', 'bottom'] as const;
/** Pixels from a side of the window, or from its middle, so that everything stays in place in a window of another size. */
interface Place { side: (typeof SIDES)[number]; end: (typeof ENDS)[number]; x: number; y: number; size: number;
  /** Width and height at 100%, once someone stretched it. Without them it is as large as what is in it. */
  w?: number; h?: number }
type Layout = Record<Part, Place>;
interface Box { x: number; y: number; w: number; h: number }

/** Counts up with every new standard layout, so that what was made for an older one doesn't spoil it. */
const KEY = 'hud layout 2';
const [LEAST, MOST] = [0.4, 2.5];
/** How near a lock line catches, and the gap it offers between two parts, both in pixels. */
const [PULL, GAP] = [7, 8];
/** The narrowest and lowest a box can be stretched to, in pixels. */
const THIN = 24;
const GRIDS = [8, 16, 32, 64];

export const canArrange = location.protocol === 'file:' || location.hostname === 'localhost';

const between = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const round = (n: number, step = 0.01) => Math.round(n / step) * step;

function remembered(): Layout | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Layout | null;
    const fine = (p: Place | undefined) => !!p && SIDES.includes(p.side) && ENDS.includes(p.end) && Math.abs(p.x) < 1e4 && Math.abs(p.y) < 1e4 && p.size >= LEAST && p.size <= MOST && [p.w, p.h].every((n) => n === undefined || (n > 0 && n < 1e5));
    // The chat took the place the messages had, and those went above the map.
    if (raw?.note && !raw.chat) { raw.chat = raw.note; raw.note = { side: 'left', end: 'bottom', x: 14, y: 260, size: 1 }; }
    return raw && NAMES.every((k) => fine(raw[k])) ? raw : null;
  } catch { return null; }
}

/** Returns what opens and closes it. */
export function arrangeHud(openShop: (open: boolean) => void): () => void {
  const hud = document.getElementById('hud')!;
  const all = (k: Part) => [...hud.querySelectorAll<HTMLElement>(PARTS[k][1])];
  let layout = remembered();
  let past: Array<Layout | null> = [];
  let picked: Part = 'map';
  /** Sizes at 100%, for parts that are not on the screen now. */
  const plain = {} as Record<Part, { w: number; h: number }>;
  const seen: Record<Part, boolean> = { score: true, stock: true, chat: true, note: true, map: true, spells: true, main: true, site: false, help: true, shop: false };

  const root = document.createElement('div');
  root.innerHTML = `<button id="arrange">Arrange HUD <kbd>F2</kbd></button>
    <div id="arranging" hidden><div class="gridlines"></div><div class="frames"></div><i class="line up" hidden></i><i class="line across" hidden></i>
      <div class="panel tool">
        <div class="row head"><h2>Arrange HUD</h2><button data-do="close">Done <kbd>F2</kbd></button></div>
        <p>Drag a part to move it, a corner to resize it in proportion, or a side to stretch only the box. Hold <kbd>Alt</kbd> to move freely. Arrows move it by a pixel, with <kbd>Shift</kbd> by a square</p>
        <div class="now"><strong></strong><span></span></div>
        <label>Size <input type="range" data-size min="${LEAST * 100}" max="${MOST * 100}" step="5"></label>
        <label>Whole HUD <input type="range" data-whole min="50" max="150" step="5"></label>
        <label class="tick"><input type="checkbox" data-snap="lines" checked> Lock lines to other parts, edges and center</label>
        <label class="tick"><input type="checkbox" data-snap="grid" checked> Grid <select>${GRIDS.map((g) => `<option value="${g}" ${g === 16 ? 'selected' : ''}>${g} pixels</option>`).join('')}</select></label>
        <div class="also">Also show ${(['site', 'shop'] as const).map((k) => `<label class="tick"><input type="checkbox" data-show="${k}"> ${PARTS[k][0]}</label>`).join('')}</div>
        <div class="row"><button data-do="fit">Fit box to contents</button></div>
        <div class="row"><button data-do="undo">Undo</button><button data-do="reset">Reset all</button><button data-do="copy">Copy layout</button></div>
        <p class="said" role="status"></p>
      </div></div>`;
  hud.append(root);
  const get = <T extends HTMLElement>(q: string) => root.querySelector<T>(q)!;
  const stage = get('#arranging');
  const say = (text: string) => { get('.said').textContent = text; };
  const grid = () => Number(get<HTMLSelectElement>('select').value);
  const on = (what: 'lines' | 'grid') => get<HTMLInputElement>(`[data-snap=${what}]`).checked;

  /** Where a part is, also when it is not on the screen now. */
  const boxOf = (k: Part): Box => {
    const e = all(k).find((o) => o.offsetWidth);
    if (e) { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }
    const p = layout![k];
    const [w, h] = [(p.w ?? plain[k].w) * p.size, (p.h ?? plain[k].h) * p.size];
    return {
      w, h,
      x: p.side === 'left' ? p.x : p.side === 'right' ? innerWidth - p.x - w : innerWidth / 2 + p.x - w / 2,
      y: p.end === 'top' ? p.y : p.end === 'bottom' ? innerHeight - p.y - h : innerHeight / 2 + p.y - h / 2,
    };
  };
  /** Holds on to the nearest side of the window. */
  const placeOf = (b: Box, size: number, shape: { w?: number; h?: number } = {}): Place => {
    const [cx, cy] = [b.x + b.w / 2, b.y + b.h / 2];
    const side = Math.abs(cx - innerWidth / 2) < Math.max(2, innerWidth * 0.06) ? 'center' : cx < innerWidth / 2 ? 'left' : 'right';
    const end = Math.abs(cy - innerHeight / 2) < innerHeight * 0.06 ? 'middle' : cy < innerHeight / 2 ? 'top' : 'bottom';
    return {
      side, end, size, w: shape.w, h: shape.h,
      x: round(side === 'left' ? b.x : side === 'right' ? innerWidth - b.x - b.w : cx - innerWidth / 2),
      y: round(end === 'top' ? b.y : end === 'bottom' ? innerHeight - b.y - b.h : cy - innerHeight / 2),
    };
  };

  const apply = () => {
    hud.classList.toggle('arranged', !!layout);
    for (const k of NAMES) for (const e of all(k)) {
      const p = layout?.[k];
      const [w, h] = e.id === 'picked' ? [] : [p?.w, p?.h];
      e.classList.toggle('set-wide', !!w); e.classList.toggle('set-tall', !!h);
      if (!p) { e.removeAttribute('style'); hud.style.removeProperty(`--size-${k}`); continue; }
      const [x, y] = [`${p.x / p.size}px`, `${p.y / p.size}px`]; // what zoom does to sizes, it does to distances too
      hud.style.setProperty(`--size-${k}`, String(p.size));
      e.style.setProperty('--wide', `${w ?? 0}px`);
      e.style.setProperty('--tall', `${h ?? 0}px`);
      Object.assign(e.style, {
        position: 'absolute', zoom: String(p.size),
        left: p.side === 'left' ? x : p.side === 'center' ? '50%' : 'auto', right: p.side === 'right' ? x : 'auto', marginLeft: p.side === 'center' ? x : '0',
        top: p.end === 'top' ? y : p.end === 'middle' ? '50%' : 'auto', bottom: p.end === 'bottom' ? y : 'auto', marginTop: p.end === 'middle' ? y : '0', marginRight: '0', marginBottom: '0',
        transform: `translate(${p.side === 'center' ? '-50%' : '0'}, ${p.end === 'middle' ? '-50%' : '0'})`,
      });
    }
  };
  const store = () => { if (layout) localStorage.setItem(KEY, JSON.stringify(layout)); else localStorage.removeItem(KEY); };

  /** Notes where everything is now, before the first change. */
  const measure = () => {
    const size = (k: Part) => layout?.[k].size ?? 1;
    const boxes = {} as Record<Part, Box>;
    for (const k of NAMES) {
      const e = hud.querySelector<HTMLElement>(PARTS[k][1].split(',')[0])!;
      const [hidden, shut] = [e.hidden, k === 'help' && !e.classList.contains('shut')];
      if (shut) e.classList.add('shut');
      e.hidden = false;
      const r = e.getBoundingClientRect();
      // An empty box for a building says little about how large it gets.
      const h = k === 'site' ? Math.max(r.height, 150 * size(k)) : r.height;
      const w = r.width;
      boxes[k] = { x: r.left, y: k === 'site' ? r.bottom - h : r.top, w, h };
      plain[k] = { w: w / size(k), h: h / size(k) };
      e.hidden = hidden;
      if (shut) e.classList.remove('shut');
    }
    return boxes;
  };
  const start = () => {
    if (layout) return;
    const b = measure();
    layout = Object.fromEntries(NAMES.map((k) => [k, placeOf(b[k], 1)])) as Layout;
    // The deck holds on to the lower left, however narrow the window is.
    for (const k of ['spells', 'main', 'site'] as const) layout[k] = { side: 'left', end: 'bottom', x: round(b[k].x), y: round(innerHeight - b[k].y - b[k].h), size: 1 };
  };
  const change = (f: () => void) => { past.push(structuredClone(layout)); if (past.length > 100) past.shift(); start(); f(); apply(); store(); draw(); };

  const draw = () => {
    if (stage.hidden) return;
    const was = layout;
    start();
    const step = grid();
    const lines = get('.gridlines');
    lines.hidden = !on('grid');
    lines.style.backgroundSize = `${step}px ${step}px, ${step}px ${step}px, ${step * 4}px ${step * 4}px, ${step * 4}px ${step * 4}px`;
    lines.style.backgroundPosition = `${innerWidth / 2}px ${innerHeight / 2}px`;
    for (const k of NAMES) {
      const f = get(`[data-frame=${k}]`);
      const b = boxOf(k);
      f.hidden = !seen[k];
      f.classList.toggle('picked', picked === k);
      f.classList.toggle('stand-in', !all(k).some((o) => o.offsetWidth) || k === 'note' || k === 'chat');
      Object.assign(f.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
    }
    const p = layout![picked];
    get('.now strong').textContent = PARTS[picked][0];
    get('.now span').textContent = `${Math.round(p.size * 100)}%, ${Math.round(p.x)} from ${p.side}, ${Math.round(p.y)} from ${p.end}${p.w || p.h ? `, stretched to ${Math.round(boxOf(picked).w)} x ${Math.round(boxOf(picked).h)}` : ''}`;
    get<HTMLButtonElement>('[data-do=fit]').disabled = !p.w && !p.h;
    get<HTMLInputElement>('[data-size]').value = String(p.size * 100);
    layout = was;
    get<HTMLButtonElement>('[data-do=undo]').disabled = !past.length;
  };

  /** Lines other parts and the window offer, going up or across. */
  const linesFor = (k: Part, axis: 'x' | 'y') => {
    const full = axis === 'x' ? innerWidth : innerHeight;
    const out = [full / 2, 14, full - 14, 0, full];
    for (const o of NAMES) if (o !== k && seen[o]) {
      const b = boxOf(o);
      const [a, z] = axis === 'x' ? [b.x, b.x + b.w] : [b.y, b.y + b.h];
      out.push(a, z, (a + z) / 2, a - GAP, z + GAP);
    }
    return out;
  };
  /** How far to shift so that one of these points lies on a line or on the grid, and the line. */
  const settle = (points: number[], lines: number[], full: number, free: boolean): { by: number; line: number | null } => {
    if (free) return { by: 0, line: null };
    let best: { by: number; line: number | null } | null = null;
    if (on('lines')) for (const line of lines) for (const p of points) if (Math.abs(line - p) <= PULL && (!best || Math.abs(line - p) < Math.abs(best.by))) best = { by: line - p, line };
    if (best) return best;
    if (!on('grid')) return { by: 0, line: null };
    const step = grid();
    // The grid is counted from the middle of the window, so both halves are alike.
    const by = (p: number) => full / 2 + Math.round((p - full / 2) / step) * step - p;
    return { by: points.map(by).reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a)), line: null };
  };
  const guide = (x: number | null, y: number | null) => {
    const [up, across] = [get('.line.up'), get('.line.across')];
    up.hidden = x === null; across.hidden = y === null;
    if (x !== null) up.style.left = `${x}px`;
    if (y !== null) across.style.top = `${y}px`;
  };

  const drag = (k: Part, e: PointerEvent, corner: string | null) => {
    if (e.button !== 0) return;
    e.preventDefault();
    picked = k;
    const [before, untouched] = [structuredClone(layout), !layout];
    start();
    const [from, base] = [boxOf(k), layout![k]];
    const lines = { x: linesFor(k, 'x'), y: linesFor(k, 'y') };
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    let moved = false;
    const move = (m: PointerEvent) => {
      const [dx, dy] = [m.clientX - e.clientX, m.clientY - e.clientY];
      if (!moved && Math.hypot(dx, dy) < 3) return;
      if (!moved) { moved = true; past.push(before); }
      if (!corner) {
        const [x, y] = [from.x + dx, from.y + dy];
        const [sx, sy] = [settle([x, x + from.w / 2, x + from.w], lines.x, innerWidth, m.altKey), settle([y, y + from.h / 2, y + from.h], lines.y, innerHeight, m.altKey)];
        layout![k] = placeOf({ ...from, x: x + sx.by, y: y + sy.by }, base.size, base);
        guide(sx.line, sy.line);
      } else if (corner.length === 1) {
        // One side moves, the other three stay put.
        const [across, far] = [corner === 'e' || corner === 'w', corner === 'e' || corner === 's'];
        const [at, long] = across ? [from.x, from.w] : [from.y, from.h];
        const edge = (far ? at + long : at) + (across ? dx : dy);
        const s = settle([edge], across ? lines.x : lines.y, across ? innerWidth : innerHeight, m.altKey);
        const size = Math.max(THIN, far ? edge + s.by - at : at + long - edge - s.by);
        const start = far ? at : at + long - size;
        // Both are held from now on, or the contents would push the other one out.
        const shape = { w: round(from.w / base.size), h: round(from.h / base.size), [across ? 'w' : 'h']: round(size / base.size) };
        layout![k] = placeOf(across ? { ...from, x: start, w: size } : { ...from, y: start, h: size }, base.size, shape);
        guide(across ? s.line : null, across ? null : s.line);
      } else {
        // The opposite corner stays put, and width and height grow alike.
        const [right, low] = [corner.includes('e') ? 1 : -1, corner.includes('s') ? 1 : -1];
        const [fx, fy] = [right > 0 ? from.x : from.x + from.w, low > 0 ? from.y : from.y + from.h];
        const [w, h] = [from.w + dx * right, from.h + dy * low];
        const least = LEAST / base.size, most = MOST / base.size;
        let grow = (w * from.w + h * from.h) / (from.w ** 2 + from.h ** 2);
        const [ex, ey] = [fx + right * from.w * grow, fy + low * from.h * grow];
        const [sx, sy] = [settle([ex], lines.x, innerWidth, m.altKey), settle([ey], lines.y, innerHeight, m.altKey)];
        // Only one edge can be on a line when the shape has to stay the same: a lock line before the grid, then the nearer one.
        const useX = (sx.line !== null) !== (sy.line !== null) ? sx.line !== null : Math.abs(sx.by) <= Math.abs(sy.by);
        grow += useX ? (right * sx.by) / from.w : (low * sy.by) / from.h;
        grow = between(grow, least, most);
        const [nw, nh] = [from.w * grow, from.h * grow];
        layout![k] = placeOf({ x: right > 0 ? fx : fx - nw, y: low > 0 ? fy : fy - nh, w: nw, h: nh }, round(base.size * grow, 0.0001), base);
        guide(useX ? sx.line : null, useX ? null : sy.line);
      }
      apply(); draw();
    };
    const end = () => { target.removeEventListener('pointermove', move); guide(null, null); if (moved) store(); else if (untouched) layout = null; draw(); };
    target.addEventListener('pointermove', move);
    target.addEventListener('lostpointercapture', end, { once: true });
    draw();
  };
  for (const k of NAMES) {
    const f = document.createElement('div');
    f.dataset.frame = k;
    f.innerHTML = `<span>${PARTS[k][0]}</span>${['n', 'e', 's', 'w', 'nw', 'ne', 'sw', 'se'].map((c) => `<i data-corner="${c}"></i>`).join('')}`;
    f.addEventListener('pointerdown', (e) => { if (e.target === f) drag(k, e, null); });
    for (const c of f.querySelectorAll<HTMLElement>('i')) c.addEventListener('pointerdown', (e) => drag(k, e, c.dataset.corner!));
    get('.frames').append(f);
  }

  /** Keeps its middle, or its side when it holds on to one. */
  const resize = (k: Part, size: number) => { layout![k] = { ...layout![k], size: between(size, LEAST, MOST) }; };
  get('[data-size]').addEventListener('input', (e) => change(() => resize(picked, Number((e.target as HTMLInputElement).value) / 100)));
  // Everything at once, with the distances between parts as well.
  let whole = 1;
  get('[data-whole]').addEventListener('input', (e) => {
    const [next, old] = [Number((e.target as HTMLInputElement).value) / 100, whole];
    change(() => { for (const k of NAMES) { const p = layout![k]; layout![k] = { ...p, x: round((p.x * next) / old), y: round((p.y * next) / old), size: between((p.size * next) / old, LEAST, MOST) }; } });
    whole = next;
    say(`Whole HUD at ${Math.round(next * 100)}% of what it was`);
  });
  for (const e of root.querySelectorAll('[data-snap], select')) e.addEventListener('change', draw);
  for (const e of root.querySelectorAll<HTMLInputElement>('[data-show]')) e.addEventListener('change', () => { const k = e.dataset.show as Part; seen[k] = e.checked; if (e.checked) picked = k; if (k === 'shop') openShop(e.checked); draw(); });

  let watch = 0;
  const toggle = () => {
    stage.hidden = !stage.hidden;
    hud.classList.toggle('being-arranged', !stage.hidden);
    clearInterval(watch);
    if (!stage.hidden) watch = window.setInterval(draw, 250); // the game goes on, and parts grow and shrink with it
    whole = 1;
    get<HTMLInputElement>('[data-whole]').value = '100';
    say('');
    if (!stage.hidden) measure();
    if (seen.shop) openShop(!stage.hidden);
    (document.activeElement as HTMLElement | null)?.blur?.(); // or the game's keys would go to the tool
    draw();
  };
  const undo = () => { if (!past.length) return; layout = past.pop()!; whole = 1; get<HTMLInputElement>('[data-whole]').value = '100'; apply(); store(); draw(); };
  const act: Record<string, () => void> = {
    close: toggle, undo,
    fit: () => { change(() => { layout![picked] = { ...layout![picked], w: undefined, h: undefined }; }); measure(); draw(); },
    reset: () => { past.push(structuredClone(layout)); layout = null; apply(); store(); measure(); draw(); say('Back to the standard layout'); },
    copy: () => {
      const was = layout;
      start();
      const text = `HUD layout for a window of ${innerWidth} x ${innerHeight}\n${NAMES.map((k) => { const p = layout![k]; return `${k}: ${p.side} ${p.x.toFixed(1)}, ${p.end} ${p.y.toFixed(1)}, size ${(p.size * 100).toFixed(1)}%${p.w || p.h ? `, box stretched to ${p.w ? `${(p.w * p.size).toFixed(1)} wide` : ''}${p.w && p.h ? ' and ' : ''}${p.h ? `${(p.h * p.size).toFixed(1)} high` : ''}` : ''}`; }).join('\n')}`;
      layout = was;
      navigator.clipboard.writeText(text).then(() => say('Copied. Paste it to Claude to make it the standard layout'), () => say(text));
    },
  };
  get('#arrange').addEventListener('click', toggle);
  for (const b of root.querySelectorAll<HTMLElement>('[data-do]')) b.addEventListener('click', () => act[b.dataset.do!]());

  // The tool itself can be put aside.
  get('.head').addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const [tool, head] = [get('.tool'), e.currentTarget as HTMLElement];
    const r = tool.getBoundingClientRect();
    const move = (m: PointerEvent) => Object.assign(tool.style, { left: `${between(r.left + m.clientX - e.clientX, 0, innerWidth - 80)}px`, top: `${between(r.top + m.clientY - e.clientY, 0, innerHeight - 40)}px`, transform: 'none' });
    head.setPointerCapture(e.pointerId);
    head.addEventListener('pointermove', move);
    head.addEventListener('lostpointercapture', () => head.removeEventListener('pointermove', move), { once: true });
  });

  // While it is open the keys belong to it, so nothing happens to the warden by accident.
  addEventListener('keydown', (e) => {
    if (stage.hidden) return;
    e.stopImmediatePropagation();
    if (e.key === 'F2' || e.key === 'Escape') { e.preventDefault(); return toggle(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); return undo(); }
    if (e.key === 'Alt') e.preventDefault();
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!way || (e.target as HTMLElement).matches?.('input[type=range], select')) return;
    e.preventDefault();
    const by = e.shiftKey ? grid() : 1;
    change(() => { const b = boxOf(picked); layout![picked] = placeOf({ ...b, x: b.x + way[0] * by, y: b.y + way[1] * by }, layout![picked].size, layout![picked]); });
  }, true);
  addEventListener('resize', draw);
  for (const e of root.querySelectorAll<HTMLElement>('input, select')) e.addEventListener('change', () => e.blur());
  apply();
  return toggle;
}

// Which key does what. Players can change it, see keybinds.ts, and this computer remembers it.
// What was remembered is never trusted: a key is only ever looked up in the list below, and whatever isn't in it counts as nothing.
// Nothing that was stored or typed is run, put on the page or sent to anyone. Names of keys come from this file alone.

import { RESOURCES, BUILDABLE, BUILDINGS, POTIONS } from '../sim/balance';
import { RULES } from '../sim/wardens';

/** Every key that can be chosen, by its place on the keyboard, and what the game calls it. Short, because it has to fit on buttons. */
const NAMES: ReadonlyMap<string, string> = new Map([
  ...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => [`Key${c}`, c] as const),
  ...[...'0123456789'].map((c) => [`Digit${c}`, c] as const),
  ...[...'0123456789'].map((c) => [`Numpad${c}`, `Num${c}`] as const),
  // F2 arranges the HUD, and F5, F11 and F12 belong to the browser.
  ...[1, 3, 4, 6, 7, 8, 9, 10].map((n) => [`F${n}`, `F${n}`] as const),
  ['ArrowUp', 'Up'], ['ArrowDown', 'Down'], ['ArrowLeft', 'Left'], ['ArrowRight', 'Right'],
  ['Space', 'Space'], ['Tab', 'Tab'], ['Alt', 'Alt'], ['Enter', 'Enter'], ['Backspace', 'Bksp'],
  ['Insert', 'Ins'], ['Delete', 'Del'], ['Home', 'Home'], ['End', 'End'], ['PageUp', 'PgUp'], ['PageDown', 'PgDn'],
  ['Backquote', '`'], ['Minus', '-'], ['Equal', '='], ['BracketLeft', '['], ['BracketRight', ']'], ['Backslash', '\\'],
  ['Semicolon', ';'], ['Quote', "'"], ['Comma', ','], ['Period', '.'], ['Slash', '/'],
  ['NumpadAdd', 'Num+'], ['NumpadSubtract', 'Num-'], ['NumpadMultiply', 'Num*'], ['NumpadDivide', 'Num/'], ['NumpadDecimal', 'Num.'], ['NumpadEnter', 'NumEnt'],
]);

/** What a key can do, and the key it has unless the player chose another. */
const START = {
  ability1: 'KeyQ', ability2: 'KeyW', ability3: 'KeyE', ability4: 'KeyR',
  potion1: 'Digit4', potion2: 'Digit5', kit: 'Digit6',
  auto: 'KeyA', stop: 'KeyS', range: 'Alt',
  worker: 'KeyB', job1: 'Digit1', job2: 'Digit2', job3: 'Digit3',
  build1: 'KeyZ', build2: 'KeyX', build3: 'KeyC', build4: 'KeyV',
  train1: 'KeyF', train2: 'KeyG', train3: 'KeyT', train4: 'KeyY', improve: 'KeyU', lane: 'KeyL', hold: 'KeyN',
  shop: 'KeyP', scores: 'Tab', help: 'KeyH', chat: 'Enter',
  follow: 'Space', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
} as const;
export type Action = keyof typeof START;
export const ACTIONS = Object.keys(START) as Action[];

// In the order of what they stand for in the rules.
export const SPELL_KEYS = ['ability1', 'ability2', 'ability3', 'ability4'] as const satisfies readonly Action[];
export const JOB_KEYS = ['job1', 'job2', 'job3'] as const satisfies readonly Action[];
export const BUILD_KEYS = ['build1', 'build2', 'build3', 'build4'] as const satisfies readonly Action[];
export const TRAIN_KEYS = ['train1', 'train2', 'train3', 'train4'] as const satisfies readonly Action[];
/** One for each potion, and the last for the slot for consumables. */
export const ITEM_KEYS = ['potion1', 'potion2', 'kit'] as const satisfies readonly Action[];

/** Everything a player can change, in the groups and words it is shown in. */
export const keyGroups = (): Array<[string, Array<[Action, string]>]> => [
  ['Warden', [
    ...SPELL_KEYS.map((k, i) => [k, i === 3 ? 'Ultimate ability' : `Ability ${i + 1}`] as [Action, string]),
    ...POTIONS.map((p, i) => [ITEM_KEYS[i], p.name] as [Action, string]), ['kit', 'Tower kit'],
    ...(RULES.asksToAttack ? [['auto', 'Auto attack'] as [Action, string]] : []), ['stop', 'Stop'], ['range', 'Show attack range'],
  ]],
  ['Workers and buildings', [
    ['worker', 'Train worker, hold to return'],
    ...JOB_KEYS.map((k, i) => [k, `Worker to ${RESOURCES[i]}`] as [Action, string]),
    ...BUILD_KEYS.map((k, i) => [k, `Build ${BUILDINGS[BUILDABLE[i]].name.toLowerCase()}`] as [Action, string]),
  ]],
  ['Selected building', [
    ...TRAIN_KEYS.map((k, i) => [k, `Train, hire or raid ${i + 1}`] as [Action, string]),
    ['improve', 'Improve barracks'], ['lane', 'Switch lane'], ['hold', 'Hold the wave'],
  ]],
  ['Camera and screens', [
    ['up', 'Look up'], ['down', 'Look down'], ['left', 'Look left'], ['right', 'Look right'], ['follow', 'Back to your warden'],
    ['shop', 'Shop'], ['scores', 'Scoreboard'], ['help', 'Help'], ['chat', 'Chat'],
  ]],
];

type Binds = Record<Action, string>;
const KEY = 'titans keybinds';
/** More than every key together could take. */
const LONGEST = 4000;
const fresh = (): Binds => ({ ...START });

/** Alt only does one thing, because with other keys it opens the browser's menus. */
const fits = (a: Action, code: unknown): code is string => typeof code === 'string' && NAMES.has(code) && (code !== 'Alt' || a === 'range');

/** Makes keys out of whatever was stored. Anything odd in it leaves that key as it was at the start. */
export function readBinds(text: string | null): Binds {
  const binds = fresh();
  if (!text || text.length > LONGEST) return binds;
  let kept: unknown;
  try { kept = JSON.parse(text); } catch { return binds; }
  if (typeof kept !== 'object' || kept === null || Array.isArray(kept)) return binds;
  // Only our own names are asked for, so nothing else in it is ever looked at.
  const taken = new Set<string>();
  for (const a of ACTIONS) {
    const code: unknown = Object.hasOwn(kept, a) ? (kept as Record<string, unknown>)[a] : undefined;
    if (!fits(a, code) || taken.has(code)) continue;
    binds[a] = code;
    taken.add(code);
  }
  // What wasn't chosen makes room for what was. That happens when the game gets a new key that a player already uses for something.
  const chosen = new Set(ACTIONS.filter((a) => taken.has(binds[a]) && binds[a] !== START[a]));
  const used = new Set([...chosen].map((a) => binds[a]));
  for (const a of ACTIONS) {
    if (chosen.has(a)) continue;
    if (used.has(binds[a])) binds[a] = [...NAMES.keys()].find((code) => fits(a, code) && !used.has(code) && !ACTIONS.some((o) => binds[o] === code))!;
    used.add(binds[a]);
  }
  return binds;
}

let binds = fresh();
try { binds = readBinds(localStorage.getItem(KEY)); } catch { /* without storage they last until the page closes */ }

/** What the game calls the key of an action now. */
export const keyName = (a: Action): string => NAMES.get(binds[a])!;
export const isChanged = (a: Action): boolean => binds[a] !== START[a];
/** What a pressed key does, if anything. Either Alt key is the same one. */
export const codeOf = (e: { key: string; code: string }): string => (e.key === 'Alt' ? 'Alt' : e.code);
export const actionFor = (code: string): Action | null => ACTIONS.find((a) => binds[a] === code) ?? null;
export const isHeld = (a: Action, held: ReadonlySet<string>): boolean => held.has(binds[a]);

/** The key of an action for the page. It follows when the player changes it. */
export const keyText = (a: Action): string => `<span data-key="${a}">${keyName(a)}</span>`;
/** Needs more room than a letter, so it is written smaller where there is little. */
export const isLong = (a: Action): boolean => keyName(a).length > 3;
export const kbd = (a: Action): string => `<kbd data-key="${a}"${isLong(a) ? ' class="long"' : ''}>${keyName(a)}</kbd>`;

const listeners: Array<() => void> = [];
export const onKeys = (f: () => void) => { listeners.push(f); };
function changed() {
  const mine = Object.fromEntries(ACTIONS.filter(isChanged).map((a) => [a, binds[a]]));
  try { if (Object.keys(mine).length) localStorage.setItem(KEY, JSON.stringify(mine)); else localStorage.removeItem(KEY); } catch { /* as above */ }
  for (const e of document.querySelectorAll<HTMLElement>('[data-key]')) {
    const a = ACTIONS.find((k) => k === e.dataset.key);
    if (!a) continue;
    e.textContent = keyName(a);
    e.classList.toggle('long', isLong(a));
  }
  for (const f of listeners) f();
}

/** Gives an action another key. Whatever had that key gets the old one, so nothing is ever without a key. */
export function bind(a: Action, code: string): { swapped: Action | null } | { problem: string } {
  if (code === 'Alt' && a !== 'range') return { problem: 'Alt only works for the attack range' };
  if (!fits(a, code)) return { problem: 'That key can\'t be used. Press another one' };
  const other = actionFor(code);
  if (other === a) return { swapped: null };
  if (other && !fits(other, binds[a])) return { problem: `${NAMES.get(code)} is taken, and what it does now can't move to ${keyName(a)}. Change that one first` };
  if (other) binds[other] = binds[a];
  binds[a] = code;
  changed();
  return { swapped: other };
}

export function resetBinds() {
  binds = fresh();
  changed();
}

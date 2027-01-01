import '../src/sim/today';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILDABLE, POTIONS, RESOURCES } from '../src/sim/balance';
import { SLOTS } from '../src/sim/wardens';
import { ACTIONS, BUILD_KEYS, ITEM_KEYS, JOB_KEYS, SPELL_KEYS, actionFor, bind, kbd, keyGroups, keyName, readBinds, resetBinds } from '../src/view/keys';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
vi.stubGlobal('document', { querySelectorAll: () => [] });
const KEY = 'titans keybinds';
const start = readBinds(null);
const unique = (b: Record<string, string>) => new Set(Object.values(b)).size === ACTIONS.length;
beforeEach(() => resetBinds());

describe('keys', () => {
  it('has a key for everything there is, and shows all of them', () => {
    expect([SPELL_KEYS.length, JOB_KEYS.length, BUILD_KEYS.length, ITEM_KEYS.length]).toEqual([SLOTS.length, RESOURCES.length, BUILDABLE.length, POTIONS.length + 1]);
    expect(unique(start)).toBe(true);
    expect(keyGroups().flatMap(([, rows]) => rows.map(([a]) => a)).sort()).toEqual([...ACTIONS].sort());
  });

  it('swaps with whatever had the key, and remembers it', () => {
    expect(bind('ability1', 'KeyF')).toEqual({ swapped: 'train1' });
    expect([keyName('ability1'), keyName('train1'), actionFor('KeyF'), actionFor('KeyQ')]).toEqual(['F', 'Q', 'ability1', 'train1']);
    expect(readBinds(store.get(KEY)!)).toMatchObject({ ability1: 'KeyF', train1: 'KeyQ', ability2: 'KeyW' });
    resetBinds();
    expect([keyName('ability1'), store.has(KEY)]).toEqual(['Q', false]);
  });

  it('refuses keys that are not on the list', () => {
    for (const code of ['Escape', 'F2', 'F5', 'F12', 'ShiftLeft', 'ControlLeft', 'MetaLeft', '', 'Alt', '<img src=x onerror=alert(1)>', '__proto__', 'constructor']) expect(bind('ability1', code)).toHaveProperty('problem');
    expect(bind('range', 'KeyQ')).toHaveProperty('problem'); // the ability could not go to Alt
    expect(keyName('ability1')).toBe('Q');
    expect(bind('range', 'KeyO')).toEqual({ swapped: null });
    expect(bind('range', 'Alt')).toEqual({ swapped: null });
  });
});

describe('remembered keys that somebody tampered with', () => {
  const evil = '"><img src=x onerror=alert(1)><script>alert(1)</script>';
  it.each([
    'alert(1)', '{', 'null', '[]', '"KeyQ"', '7', '{"ability1":{"toString":"alert(1)"}}', '{"ability1":["KeyF"]}', JSON.stringify({ ability1: evil }), JSON.stringify({ [evil]: 'KeyF' }),
    '{"ability1":"Escape"}', '{"ability1":"Alt"}', '{"__proto__":{"ability1":"KeyF"}}', '{"constructor":{"prototype":{"ability1":"KeyF"}}}', '{"ability1":"toString"}',
    `{"ability1":"KeyO","x":"${'a'.repeat(100_000)}"}`, '['.repeat(3000),
  ])('ignores %.60s', (text) => {
    expect(readBinds(text)).toEqual(start);
    expect(({} as Record<string, unknown>).ability1).toBeUndefined();
  });

  it('keeps the good keys among bad ones, and never uses one twice', () => {
    expect(readBinds(JSON.stringify({ ability1: 'KeyO', ability2: evil }))).toEqual({ ...start, ability1: 'KeyO' });
    for (const o of [{ ability1: 'KeyW' }, { ability1: 'KeyO', ability2: 'KeyO' }, { ability1: 'KeyW', ability2: 'KeyQ', shop: 'KeyQ' }, Object.fromEntries(ACTIONS.map((a) => [a, 'KeyQ']))]) expect(unique(readBinds(JSON.stringify(o)))).toBe(true);
    expect(readBinds('{"ability1":"KeyW"}').ability1).toBe('KeyW');
  });

  it('puts nothing on the page that could be read as more than text', () => {
    for (let n = 0; n < 400; n++) {
      const code = ['KeyO', 'Quote', 'Comma', 'Period', 'Slash', 'Backslash', 'Backquote', 'NumpadAdd', 'BracketLeft'][n % 9];
      bind(ACTIONS[n % ACTIONS.length], code);
    }
    for (const a of ACTIONS) { expect(keyName(a)).not.toMatch(/[<>&"]/); expect(kbd(a)).toMatch(/^<kbd data-key="\w+"( class="long")?>[^<>&"]+<\/kbd>$/); }
  });
});

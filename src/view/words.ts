// The words and colors that describe items, abilities and stats, wherever they are shown.

import { POTIONS, TOWER_KIT } from '../sim/balance';
import { BODY_NAMES, GEAR, MIGHT, traitFacts, type Gains, type GearKind, type Trait } from '../sim/gear';
import { wardenOf, type WardenId } from '../sim/wardens';
import { itemPicture, potionPicture } from './items';

const safe = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** A number, or one for each rank. */
const N = String.raw`\+?\d+(?:\.\d+)?%?(?: / \d+(?:\.\d+)?%?)*`;
/** Which words belong to which stat. The colors are in hud.css, as `is-` with the name. The first that fits wins, and only whole words count. */
const STAT_WORDS: Record<string, string[]> = {
  armor: [`${N} less physical damage`, `${N} armor`, '[Aa]rmor'],
  resist: [`${N} less magical damage`, `${N} MR`, 'MR', '[Mm]agic resistance'],
  physical: [
    `[Pp]hysical damage(?:,? ${N})?`, `${N} (?:bonus )?AD`, '(?:[Bb]onus )?AD', '[Aa]ttack damage', `${N} harder attacks`, `the bash does ${N}`,
    String.raw`${N}(?= \(\+[\d.]+% bonus AD(?:, now [^)]*)?\) more\b)`,
  ],
  magical: [
    `[Mm]agical damage(?:,? ${N})?`, `${N} AP`, 'AP', '[Aa]bility power',
    String.raw`${N}(?= \(\+[\d.]+% AP(?:, now [^)]*)?\) (?:more|over)\b)`,
  ],
  haste: [`${N} attack speed`, '[Aa]ttack speed', `${N} (?:faster|slower) attacks`, `[Aa]ttacks? ${N} (?:faster|slower)`, '(?:Faster|Slower) attacks', '[Ss]trike faster', 'shoot faster'],
  speed: [`${N} walking speed`, '[Ww]alking speed', `${N} (?:faster|slower) walking`, `[Ss]lows by ${N}`, '(?:move|run|march) faster', 'quicken their step', 'Swift', 'Slowed'],
  cooldown: [`${N} s wait`, `cool down ${N} sooner`, `fill up ${N} faster`, '[Cc]ooldowns?', '[Rr]eady again(?: at once)?'],
};
const KINDS = Object.keys(STAT_WORDS);
const WORDS = new RegExp(KINDS.map((k) => `(?<![\\w.])(${STAT_WORDS[k].join('|')})(?![\\w])`).join('|'), 'g');

/** Plain text as HTML, with every stat in its color. Not for names: an item can be called Armor. */
export const paint = (text: string) => safe(text).replace(WORDS, (all, ...found) => `<span class="is-${KINDS[found.findIndex((f, i) => i < KINDS.length && f !== undefined)]}">${all}</span>`);

export const percent = (n: number) => `${Math.round(n * 100)}%`;
/** What the things an item adds are good for. */
export const WHAT: Partial<Record<keyof Gains, string>> = {
  ad: 'Attack damage makes attacks hit harder, and the abilities of physical and hybrid wardens', ap: 'Ability power makes the abilities of magical and hybrid wardens stronger',
  armor: 'Armor lessens physical damage, also from towers and monsters', resist: 'Magic resistance lessens magical damage',
  health: 'You can take more before you fall, and heal faster everywhere', mana: 'You can use abilities more often',
  haste: 'Attack speed makes your attacks follow each other faster', grit: 'Debuff resistance ends stuns, roots, silences, slows, burns and other bad effects on you sooner',
};
const UNITS: Record<keyof Gains, string> = { ad: 'AD', ap: 'AP', might: '', armor: 'armor', resist: 'MR', health: 'health', heal: 'health/s', mana: 'mana', flow: 'mana/s', speed: 'walking speed', haste: 'attack speed', grit: 'debuff resistance' };
/** Everything an item adds, for this warden. */
export function sumOf(k: GearKind, warden: WardenId) {
  const c = wardenOf(warden).class;
  return (Object.entries(GEAR[k].gives) as Array<[keyof Gains, number]>).flatMap(([g, n]) => {
    if (g !== 'might') return [`+${n < 1 ? percent(n) : n} ${UNITS[g]}`];
    const share = c === 'Hybrid' ? 0.5 : 1;
    return (['ad', 'ap'] as const).filter((t) => c === 'Hybrid' || (c === 'Magical') === (t === 'ap')).map((t) => `+${Math.round(n * MIGHT[t] * share + 1e-9)} ${UNITS[t]}`);
  }).join(', ');
}
/** The traits of an item with what they do. */
export const traitsOf = (k: GearKind) => (Object.entries(GEAR[k].traits) as Array<[Trait, number]>).map(([t, n]) => [n > 1 ? `${t} II` : t, traitFacts(t, n)] as const);
export const traitNames = (k: GearKind) => traitsOf(k).map(([t]) => t).join(', ');
export const traitsHtml = (k: GearKind) => traitsOf(k).map(([name, about]) => `<p><b>${name}</b> ${paint(about)}</p>`).join('');
export const KIT_ABOUT = `+${percent(TOWER_KIT.health)} health and +${percent(TOWER_KIT.damage)} damage for one of your team's towers. ${TOWER_KIT.most} at most on each`;

/** What pops up at the pointer: a picture if there is one, a name, what it is, and the rest. */
const card = (name: string, kind: string, body: string, picture = '') =>
  `${picture ? `<span class="pic">${picture}</span>` : ''}<strong>${safe(name)}</strong>${kind ? `<span class="soft">${safe(kind)}</span>` : ''}${body}`;
export const plainTip = (name: string, text: string) => card(name, '', `<p>${paint(text)}</p>`);
export const gearTip = (k: GearKind, warden: WardenId) => card(k, `${BODY_NAMES[GEAR[k].slot]}, tier ${GEAR[k].tier}`, `<p>${paint(sumOf(k, warden))}</p>${traitsHtml(k)}`, itemPicture(k));
export const potionTip = (i: number) => card(POTIONS[i].name, 'Potion', `<p>${paint(POTIONS[i].about)}. It fills up again by itself in ${POTIONS[i].refill} seconds</p>`, potionPicture(i));
export const kitTip = (carried: number, more = '') => card(TOWER_KIT.name, `Consumable, ${carried} carried`, `<p>${paint(KIT_ABOUT)}${more}</p>`, itemPicture('kit'));

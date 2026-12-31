// Pictures of the items a warden can carry, drawn as shapes so that they stay sharp at any size.

import { POTIONS, type ItemKind } from '../sim/balance';

/** Light, middle and dark of the metal at each level: bronze, silver, gold and star metal. */
const METALS = [['#e6a873', '#b87443', '#7c4726'], ['#eef3f8', '#aab6c4', '#697686'], ['#ffeb9a', '#f0b83a', '#a8701a'], ['#d9fbff', '#6fd3ff', '#3a63d8']];
const LEATHER = ['#a8733f', '#7a4c28', '#4c2d17'];
/** The metal something of this level is made of. */
export const metalOf = (level: number) => METALS[Math.max(1, Math.min(METALS.length, level)) - 1];

const shape = (fill: string, points: string) => `<path d="${points}" fill="${fill}"/>`;

const DRAWN: Record<ItemKind, (metal: string[]) => string> = {
  sword: ([a, b, c]) => `<g transform="rotate(45 24 24)">
    ${shape(a, 'M24 -4 L20 3 V31 H24 Z')}${shape(b, 'M24 -4 L28 3 V31 H24 Z')}${shape(c, 'M23.2 4 h1.6 V29 h-1.6 Z')}
    ${shape(b, 'M13 30 h22 l2 3 -2 3 H13 l-2 -3 Z')}${shape(c, 'M13 33 h22 l2 0 -2 3 H13 l-2 -3 Z')}
    ${shape(LEATHER[0], 'M21.5 36 h2.5 V46 h-2.5 Z')}${shape(LEATHER[1], 'M24 36 h2.5 V46 H24 Z')}
    <circle cx="24" cy="48.5" r="3.6" fill="${b}"/><circle cx="23" cy="47.5" r="1.5" fill="${a}"/></g>`,
  armor: ([a, b, c]) => `
    ${shape(b, 'M9 9 L18 5 Q24 11 30 5 L39 9 L43 19 L36 22 L36 36 Q30 43 24 44 Q18 43 12 36 L12 22 L5 19 Z')}
    ${shape(a, 'M9 9 L18 5 Q21 9 24 9 V25 Q17 25 12 21 L5 19 Z')}
    ${shape(c, 'M36 22 L36 36 Q30 43 24 44 V38 Q31 36 32 24 Z')}${shape(c, 'M12 26 Q24 33 36 26 V29 Q24 36 12 29 Z')}
    ${shape(c, 'M23.2 9 h1.6 V44 h-1.6 Z')}<path d="M24 14 l4 4.5 -4 5.5 -4 -5.5 Z" fill="#e0506a"/><path d="M24 14 l-4 4.5 4 1 Z" fill="#ff9aab"/>`,
  staff: ([a, b, c]) => `<g transform="rotate(38 24 24)">
    ${shape(LEATHER[0], 'M22 14 h2 V52 h-2 Z')}${shape(LEATHER[1], 'M24 14 h2.5 V52 H24 Z')}
    ${shape(b, 'M20.5 17 h7 v3.500 h-7 Z')}${shape(c, 'M20.5 44 h7 v3 h-7 Z')}
    ${shape(b, 'M24 17 Q12 14 14 2 Q17 10 24 12 Q31 10 34 2 Q36 14 24 17 Z')}${shape(a, 'M24 17 Q12 14 14 2 Q17 10 24 12 Z')}
    <circle cx="24" cy="4" r="6.500" fill="#7a4ae0"/><circle cx="22.300" cy="2.300" r="2.600" fill="#d9c2ff"/></g>`,
  cloak: ([a, b, c]) => `
    ${shape('#4a3a9a', 'M16 8 Q24 13 32 8 L41 40 Q36 45 31 41 Q24 47 17 41 Q12 45 7 40 Z')}
    ${shape('#6a58c8', 'M16 8 Q20 11 24 11 V44 Q20 44 17 41 Q12 45 7 40 Z')}
    ${shape('#372a78', 'M19 16 L17 41 L14.500 42 Z')}${shape('#372a78', 'M29 16 L31 41 L33.500 42 Z')}
    ${shape(b, 'M14 5 Q24 13 34 5 L35 10 Q24 18 13 10 Z')}${shape(a, 'M14 5 Q19 9 24 9 V14 Q18 14 13 10 Z')}
    <circle cx="24" cy="13" r="3.800" fill="${c}"/><circle cx="24" cy="13" r="2.400" fill="#8af0ff"/>`,
  helm: ([a, b, c]) => `
    ${shape('#a8283c', 'M24 1 Q38 0 43 14 Q36 8 24 10 Z')}${shape('#d8485c', 'M24 1 Q33 0.500 38 6 Q31 4.500 24 7 Z')}
    ${shape(b, 'M8 24 Q8 8 24 7 Q40 8 40 24 V40 L31 46 V31 H27 L24 36 L21 31 H17 V46 L8 40 Z')}
    ${shape(a, 'M8 24 Q8 8 24 7 V31 L21 31 H17 V46 L8 40 Z')}${shape(c, 'M34 30 L40 27 V40 L31 46 V33 Z')}
    ${shape('#15100d', 'M12 23 H22 V28 H14 Z')}${shape('#15100d', 'M26 23 H36 L34 28 H26 Z')}${shape(c, 'M22.500 7 h3 V34 L24 36 L22.500 34 Z')}`,
  greaves: ([a, b, c]) => `
    ${shape(LEATHER[1], 'M9 5 H39 V13 H9 Z')}${shape(b, 'M21 4 h6 v9 h-6 Z')}
    ${shape(b, 'M9 13 H23.500 L22 45 H11 Z')}${shape(a, 'M9 13 H15 L15.500 45 H11 Z')}
    ${shape(b, 'M24.500 13 H39 L37 45 H26 Z')}${shape(c, 'M33 13 H39 L37 45 H32.500 Z')}
    ${shape(c, 'M10 22 H23 V24 H10 Z')}${shape(c, 'M25 22 H38.500 V24 H25 Z')}
    <ellipse cx="16.500" cy="29" rx="6" ry="5" fill="${a}"/><ellipse cx="31.500" cy="29" rx="6" ry="5" fill="${a}"/>
    <ellipse cx="16.500" cy="30" rx="3.500" ry="3" fill="${b}"/><ellipse cx="31.500" cy="30" rx="3.500" ry="3" fill="${b}"/>`,
  leggings: ([a, b, c]) => `
    ${shape('#6a58c8', 'M10 9 H24 L23 45 H12 Q7 27 10 9 Z')}${shape('#4a3a9a', 'M24 9 H38 Q41 27 36 45 H25 Z')}
    ${shape('#372a78', 'M23 17 h2 l0.500 28 h-3 Z')}${shape('#8878e0', 'M13 14 L15.500 14 L16.500 40 H15 Z')}
    ${shape(b, 'M9.500 5 H38.500 V12 H9.500 Z')}${shape(a, 'M9.500 5 H38.500 V7.500 H9.500 Z')}
    ${shape(b, 'M11 40 H23.200 V45 H12 Z')}${shape(c, 'M24.800 40 H37 L36 45 H25 Z')}
    <circle cx="24" cy="8.500" r="4.200" fill="${c}"/><circle cx="24" cy="8.500" r="2.600" fill="#8af0ff"/>`,
  runeblade: ([a, b, c]) => `<g transform="rotate(45 24 24)">
    ${shape(a, 'M24 -6 L18.500 4 V31 H24 Z')}${shape(b, 'M24 -6 L29.500 4 V31 H24 Z')}
    ${shape('#5b2fc4', 'M22 3 h4 V29 h-4 Z')}${shape('#d9c2ff', 'M24 5 l1.600 3 -1.600 3 -1.600 -3 Z M24 13 l1.600 3 -1.600 3 -1.600 -3 Z M24 21 l1.600 3 -1.600 3 -1.600 -3 Z')}
    ${shape(b, 'M10 26 Q16 33 24 31 Q32 33 38 26 Q37 37 24 37 Q11 37 10 26 Z')}${shape(c, 'M14 34 Q24 37 34 34 Q30 37 24 37 Q18 37 14 34 Z')}
    ${shape(LEATHER[0], 'M21.500 37 h2.500 V46 h-2.500 Z')}${shape(LEATHER[1], 'M24 37 h2.500 V46 H24 Z')}
    <circle cx="24" cy="48.500" r="3.800" fill="#7a4ae0"/><circle cx="23" cy="47.300" r="1.500" fill="#d9c2ff"/></g>`,
  dagger: ([a, b, c]) => `<g transform="rotate(-45 24 24)">
    ${shape(a, 'M24 2 Q18 10 20.500 27 H24 Z')}${shape(b, 'M24 2 Q30 10 27.500 27 H24 Z')}${shape(c, 'M23.300 9 h1.400 V26 h-1.400 Z')}
    ${shape(b, 'M16 27 h16 l1.500 2.500 -1.500 2.500 H16 l-1.500 -2.500 Z')}${shape(c, 'M15 30 h18 l-1 2 H16 Z')}
    ${shape(LEATHER[0], 'M21.500 32 h2.500 V42 h-2.500 Z')}${shape(LEATHER[1], 'M24 32 h2.500 V42 H24 Z')}<circle cx="24" cy="44" r="3" fill="${b}"/></g>`,
  orb: ([a, b, c]) => `
    <circle cx="24" cy="20" r="16.500" fill="#4a2aa8"/><circle cx="22.500" cy="18.500" r="13.500" fill="#7a4ae0"/><circle cx="19.500" cy="15" r="7.500" fill="#a98aff"/><circle cx="17.500" cy="12.500" r="3.200" fill="#f0e6ff"/>
    ${shape('#c9a8ff', 'M27 20 Q33 22 31 29 Q26 33 20 30 Q27 29 27 20 Z')}
    ${shape(b, 'M7 26 Q10 38 24 38 Q38 38 41 26 L36 31 Q31 34.500 24 34.500 Q17 34.500 12 31 Z')}${shape(a, 'M7 26 Q10 38 24 38 V34.500 Q17 34.500 12 31 Z')}
    ${shape(b, 'M19 37 h10 l5 8 H14 Z')}${shape(c, 'M24 37 h5 l5 8 H24 Z')}`,
  shield: ([a, b, c]) => `
    ${shape(b, 'M24 3 Q33 8 42 7 Q43 34 24 47 Q5 34 6 7 Q15 8 24 3 Z')}${shape(a, 'M24 3 V47 Q5 34 6 7 Q15 8 24 3 Z')}
    ${shape('#2f5fae', 'M24 9 Q31 12.500 37.500 12 Q37 31 24 41 Q11 31 10.500 12 Q17 12.500 24 9 Z')}${shape('#4a80d8', 'M24 9 V41 Q11 31 10.500 12 Q17 12.500 24 9 Z')}
    ${shape(b, 'M21.500 10 h5 V40 l-2.500 2 -2.500 -2 Z')}${shape(b, 'M11 19 H37 V24 H11.500 Z')}<circle cx="24" cy="21.500" r="5" fill="${c}"/><circle cx="23.500" cy="21" r="3.200" fill="${a}"/>`,
  boots: ([a, b, c]) => `
    ${shape(LEATHER[1], 'M15 5 H31 V26 Q32 30 41 32 Q45 34 45 40 H14 Z')}${shape(LEATHER[0], 'M15 5 H22 L21 33 L14 40 Z')}
    ${shape(b, 'M12 39 H46 V44 H12 Z')}${shape(c, 'M12 42 H46 V44 H12 Z')}${shape(b, 'M13 4 H33 V9 H13 Z')}${shape(a, 'M13 4 H33 V6 H13 Z')}
    ${shape(a, 'M27 22 Q14 24 3 14 Q5 21 10 23.500 Q6 24 4 23 Q8 29 14 29 Q12 30.500 10 30.500 Q20 35 28 27 Z')}${shape(c, 'M27 22 Q20 27 10 23.500 Q19 29 27 24.500 Z')}
    ${shape(b, 'M31 27 Q34 31 41 32 L45 37 Q36 37 30 31 Z')}`,
  kit: () => `
    ${shape('#cfc8b8', 'M10 44 L13 19 H24 V44 Z')}${shape('#8f887a', 'M24 19 H35 L38 44 H24 Z')}
    ${shape('#e6e0d2', 'M9 9 h6 v4 h4 V9 h5 V20 H9 Z')}${shape('#a9a294', 'M24 9 h5 v4 h4 V9 h6 V20 H24 Z')}
    ${shape('#5e584e', 'M9 18.500 H39 V21 H9 Z')}
    ${shape('#1d6f66', 'M24 20 L37 34 H30.500 V44 H17.500 V34 H11 Z')}${shape('#5ff0d0', 'M24 23 L33 32.500 H28.500 V42 H19.500 V32.500 H15 Z')}${shape('#c9fff2', 'M24 23 L15 32.500 H19.500 V42 H22 V30 Z')}`,
};

/** `count` is the level of something worn. */
export const itemPicture = (kind: ItemKind, count = 1) => `<svg viewBox="0 0 48 50" aria-hidden="true">${DRAWN[kind](metalOf(count))}</svg>`;

const FLASK = 'M19 4 H29 V16 Q41 20 41 32 Q41 46 24 46 Q7 46 7 32 Q7 20 19 16 Z';
/** A potion, as full as `full` says from 0 to 1. */
export function potionPicture(i: number, full = 1): string {
  const [dark, mid, light] = POTIONS[i].kind === 'health' ? ['#8e1c34', '#e0405a', '#ff9aab'] : ['#1c3f96', '#4a8cff', '#b0d2ff'];
  const top = 43 - 25 * full;
  return `<svg viewBox="0 0 48 50" aria-hidden="true"><clipPath id="flask${i}"><path d="M10 32 Q10 22 21 18.500 V14 H27 V18.500 Q38 22 38 32 Q38 43 24 43 Q10 43 10 32 Z"/></clipPath>
    ${shape('#d8e4ec', FLASK)}${shape('#1a1512', 'M10 32 Q10 22 21 18.500 V7 H27 V18.500 Q38 22 38 32 Q38 43 24 43 Q10 43 10 32 Z')}
    <g clip-path="url(#flask${i})"><rect x="8" y="${top.toFixed(1)}" width="32" height="30" fill="${mid}"/><path d="M26 ${top.toFixed(1)} H40 V45 H18 Q34 40 26 ${top.toFixed(1)} Z" fill="${dark}"/><rect x="8" y="${top.toFixed(1)}" width="32" height="2" fill="${light}"/></g>
    ${shape(LEATHER[0], 'M18 1 H30 V8 H18 Z')}${shape(LEATHER[1], 'M24 1 H30 V8 H24 Z')}<path d="M14 26 Q15 23 18.500 21.500" fill="none" stroke="#fff" stroke-width="2.200" stroke-linecap="round" opacity="0.8"/></svg>`;
}

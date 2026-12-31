// Pictures of the items a warden can carry, drawn as shapes so that they stay sharp at any size.

import type { ItemKind } from '../sim/balance';

/** Light, middle and dark of the metal at each level: bronze, silver, gold and star metal. */
const METALS = [['#e6a873', '#b87443', '#7c4726'], ['#eef3f8', '#aab6c4', '#697686'], ['#ffeb9a', '#f0b83a', '#a8701a'], ['#d9fbff', '#6fd3ff', '#3a63d8']];
const LEATHER = ['#a8733f', '#7a4c28', '#4c2d17'];
/** The metal something of this level is made of. */
export const metalOf = (level: number) => METALS[Math.max(1, Math.min(METALS.length, level)) - 1];

const shape = (fill: string, points: string) => `<path d="${points}" fill="${fill}"/>`;

const DRAWN: Record<ItemKind, (metal: string[]) => string> = {
  weapon: ([a, b, c]) => `<g transform="rotate(45 24 24)">
    ${shape(a, 'M24 -4 L20 3 V31 H24 Z')}${shape(b, 'M24 -4 L28 3 V31 H24 Z')}${shape(c, 'M23.2 4 h1.6 V29 h-1.6 Z')}
    ${shape(b, 'M13 30 h22 l2 3 -2 3 H13 l-2 -3 Z')}${shape(c, 'M13 33 h22 l2 0 -2 3 H13 l-2 -3 Z')}
    ${shape(LEATHER[0], 'M21.5 36 h2.5 V46 h-2.5 Z')}${shape(LEATHER[1], 'M24 36 h2.5 V46 H24 Z')}
    <circle cx="24" cy="48.5" r="3.6" fill="${b}"/><circle cx="23" cy="47.5" r="1.5" fill="${a}"/></g>`,
  armor: ([a, b, c]) => `
    ${shape(b, 'M9 9 L18 5 Q24 11 30 5 L39 9 L43 19 L36 22 L36 36 Q30 43 24 44 Q18 43 12 36 L12 22 L5 19 Z')}
    ${shape(a, 'M9 9 L18 5 Q21 9 24 9 V25 Q17 25 12 21 L5 19 Z')}
    ${shape(c, 'M36 22 L36 36 Q30 43 24 44 V38 Q31 36 32 24 Z')}${shape(c, 'M12 26 Q24 33 36 26 V29 Q24 36 12 29 Z')}
    ${shape(c, 'M23.2 9 h1.6 V44 h-1.6 Z')}<path d="M24 14 l4 4.5 -4 5.5 -4 -5.5 Z" fill="#e0506a"/><path d="M24 14 l-4 4.5 4 1 Z" fill="#ff9aab"/>`,
  vigor: ([a, b, c]) => `
    <path d="M10 6 Q24 20 38 6" fill="none" stroke="${b}" stroke-width="2.6"/>
    ${shape(c, 'M24 46 L6 27 Q2 16 12 13 Q20 12 24 19 Q28 12 36 13 Q46 16 42 27 Z')}
    ${shape(b, 'M24 43 L8.5 26 Q5.5 17.5 12.5 15.5 Q20 14.5 24 22 Q28 14.5 35.500 15.5 Q42.5 17.5 39.5 26 Z')}
    ${shape('#c22a45', 'M24 38.500 L12 25.500 Q10 20 14.500 19 Q20 18.500 24 26 Q28 18.500 33.500 19 Q38 20 36 25.500 Z')}
    ${shape('#ff7d90', 'M24 26 Q20 18.500 14.500 19 Q10 20 12 25.500 L17 27 Z')}${shape(a, 'M22 9.500 h4 l1.500 3.500 -3.500 3 -3.500 -3 Z')}`,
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

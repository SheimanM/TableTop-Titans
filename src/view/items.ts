// Pictures of the items a warden can carry, drawn as shapes so that they stay sharp at any size.

import { POTIONS, type ItemKind } from '../sim/balance';
import { GEAR, type GearKind } from '../sim/gear';

/** Light, middle and dark of the metal at each tier, the last for what went pure all the way: bronze, silver, gold and star metal. */
const METALS = [['#e6a873', '#b87443', '#7c4726'], ['#eef3f8', '#aab6c4', '#697686'], ['#ffeb9a', '#f0b83a', '#a8701a'], ['#d9fbff', '#6fd3ff', '#3a63d8']];
const LEATHER = ['#a8733f', '#7a4c28', '#4c2d17'];
/** The metal something of this tier is made of. */
const metalOf = (level: number) => METALS[Math.max(1, Math.min(METALS.length, level)) - 1];

const shape = (fill: string, points: string) => `<path d="${points}" fill="${fill}"/>`;

/** The shaft and sole that all boots share, with what sets them apart on top. */
const boot = ([a, b, c]: string[], more: string) => `
    ${shape(LEATHER[1], 'M15 5 H31 V26 Q32 30 41 32 Q45 34 45 40 H14 Z')}${shape(LEATHER[0], 'M15 5 H22 L21 33 L14 40 Z')}
    ${shape(b, 'M12 39 H46 V44 H12 Z')}${shape(c, 'M12 42 H46 V44 H12 Z')}${shape(b, 'M13 4 H33 V9 H13 Z')}${shape(a, 'M13 4 H33 V6 H13 Z')}${more}`;
const wing = ([a, , c]: string[]) => `${shape(a, 'M27 22 Q14 24 3 14 Q5 21 10 23.500 Q6 24 4 23 Q8 29 14 29 Q12 30.500 10 30.500 Q20 35 28 27 Z')}${shape(c, 'M27 22 Q20 27 10 23.500 Q19 29 27 24.500 Z')}`;
const plates = ([a, b, c]: string[]) => `${shape(b, 'M16 10 H32 V26 L24 30 L16 26 Z')}${shape(a, 'M16 10 H24 V30 L16 26 Z')}${shape(c, 'M16 17 H32 V19 H16 Z')}${shape(b, 'M27 29 Q32 28 41 32 L45 38 H26 Z')}${shape(c, 'M33 30 l1.500 0 -1.500 8 h-1.500 Z')}`;
const spikes = `${shape('#e0405a', 'M31 9 L40 12 L31 16 Z M31 17 L41 21 L31 24 Z')}${shape('#8e1c34', 'M31 12.500 L40 12 L31 16 Z M31 20.500 L41 21 L31 24 Z')}${shape('#e0405a', 'M44 32 L48 36 L44 39 Z M37 30 L42 26 L42 32 Z')}`;
const GLOW = '#8af0ff';
const glove = ([a, b, c]: string[], knuckles: string, stone: string) => `
    ${shape(b, 'M13 47 L10 27 H33 L32 47 Z')}${shape(a, 'M13 47 L10 27 H17 L19 47 Z')}${shape(c, 'M10 30 H33 V33 H10.500 Z M12 42 H32.500 V44.500 H12.500 Z')}
    ${shape(b, 'M11 28 Q8 14 12 7 H33 Q37 12 35 28 Z')}${shape(a, 'M11 28 Q8 14 12 7 H18 Q15 16 18 28 Z')}
    ${shape(knuckles, 'M12 8 q3 -6 6 0 Z M18 7 q3 -6 6 0 Z M24 7 q3 -6 6 0 Z M29 8 q3 -5 5 1 Z')}
    ${shape(c, 'M17.500 7 h1.200 V17 h-1.200 Z M23.500 7 h1.200 V17 h-1.200 Z M29 7 h1.200 V17 h-1.200 Z')}${shape(b, 'M33 15 Q42 14 42 22 Q41 29 33 30 Z')}${shape(c, 'M33 24 Q39 25 41.500 24 Q39 29 33 30 Z')}
    <circle cx="23" cy="22" r="4.500" fill="${c}"/><circle cx="23" cy="22" r="3" fill="${stone}"/>`;

/** One drawing for each item of the first tier and each merge of the second. The others are put together from these, see itemPicture(). */
const DRAWN: Partial<Record<ItemKind, (metal: string[]) => string>> = {
  Sword: ([a, b, c]) => `<g transform="rotate(45 24 24)">
    ${shape(a, 'M24 -4 L20 3 V31 H24 Z')}${shape(b, 'M24 -4 L28 3 V31 H24 Z')}${shape(c, 'M23.2 4 h1.6 V29 h-1.6 Z')}
    ${shape(b, 'M13 30 h22 l2 3 -2 3 H13 l-2 -3 Z')}${shape(c, 'M13 33 h22 l2 0 -2 3 H13 l-2 -3 Z')}
    ${shape(LEATHER[0], 'M21.5 36 h2.5 V46 h-2.5 Z')}${shape(LEATHER[1], 'M24 36 h2.5 V46 H24 Z')}
    <circle cx="24" cy="48.5" r="3.6" fill="${b}"/><circle cx="23" cy="47.5" r="1.5" fill="${a}"/></g>`,
  Armor: ([a, b, c]) => `
    ${shape(b, 'M9 9 L18 5 Q24 11 30 5 L39 9 L43 19 L36 22 L36 36 Q30 43 24 44 Q18 43 12 36 L12 22 L5 19 Z')}
    ${shape(a, 'M9 9 L18 5 Q21 9 24 9 V25 Q17 25 12 21 L5 19 Z')}
    ${shape(c, 'M36 22 L36 36 Q30 43 24 44 V38 Q31 36 32 24 Z')}${shape(c, 'M12 26 Q24 33 36 26 V29 Q24 36 12 29 Z')}
    ${shape(c, 'M23.2 9 h1.6 V44 h-1.6 Z')}<path d="M24 14 l4 4.5 -4 5.5 -4 -5.5 Z" fill="#e0506a"/><path d="M24 14 l-4 4.5 4 1 Z" fill="#ff9aab"/>`,
  Staff: ([a, b, c]) => `<g transform="rotate(38 24 24)">
    ${shape(LEATHER[0], 'M22 14 h2 V52 h-2 Z')}${shape(LEATHER[1], 'M24 14 h2.5 V52 H24 Z')}
    ${shape(b, 'M20.5 17 h7 v3.500 h-7 Z')}${shape(c, 'M20.5 44 h7 v3 h-7 Z')}
    ${shape(b, 'M24 17 Q12 14 14 2 Q17 10 24 12 Q31 10 34 2 Q36 14 24 17 Z')}${shape(a, 'M24 17 Q12 14 14 2 Q17 10 24 12 Z')}
    <circle cx="24" cy="4" r="6.500" fill="#7a4ae0"/><circle cx="22.300" cy="2.300" r="2.600" fill="#d9c2ff"/></g>`,
  Cloak: ([a, b, c]) => `
    ${shape('#4a3a9a', 'M16 8 Q24 13 32 8 L41 40 Q36 45 31 41 Q24 47 17 41 Q12 45 7 40 Z')}
    ${shape('#6a58c8', 'M16 8 Q20 11 24 11 V44 Q20 44 17 41 Q12 45 7 40 Z')}
    ${shape('#372a78', 'M19 16 L17 41 L14.500 42 Z')}${shape('#372a78', 'M29 16 L31 41 L33.500 42 Z')}
    ${shape(b, 'M14 5 Q24 13 34 5 L35 10 Q24 18 13 10 Z')}${shape(a, 'M14 5 Q19 9 24 9 V14 Q18 14 13 10 Z')}
    <circle cx="24" cy="13" r="3.800" fill="${c}"/><circle cx="24" cy="13" r="2.400" fill="#8af0ff"/>`,
  Helm: ([a, b, c]) => `
    ${shape('#a8283c', 'M24 1 Q38 0 43 14 Q36 8 24 10 Z')}${shape('#d8485c', 'M24 1 Q33 0.500 38 6 Q31 4.500 24 7 Z')}
    ${shape(b, 'M8 24 Q8 8 24 7 Q40 8 40 24 V40 L31 46 V31 H27 L24 36 L21 31 H17 V46 L8 40 Z')}
    ${shape(a, 'M8 24 Q8 8 24 7 V31 L21 31 H17 V46 L8 40 Z')}${shape(c, 'M34 30 L40 27 V40 L31 46 V33 Z')}
    ${shape('#15100d', 'M12 23 H22 V28 H14 Z')}${shape('#15100d', 'M26 23 H36 L34 28 H26 Z')}${shape(c, 'M22.500 7 h3 V34 L24 36 L22.500 34 Z')}`,
  Greaves: ([a, b, c]) => `
    ${shape(LEATHER[1], 'M9 5 H39 V13 H9 Z')}${shape(b, 'M21 4 h6 v9 h-6 Z')}
    ${shape(b, 'M9 13 H23.500 L22 45 H11 Z')}${shape(a, 'M9 13 H15 L15.500 45 H11 Z')}
    ${shape(b, 'M24.500 13 H39 L37 45 H26 Z')}${shape(c, 'M33 13 H39 L37 45 H32.500 Z')}
    ${shape(c, 'M10 22 H23 V24 H10 Z')}${shape(c, 'M25 22 H38.500 V24 H25 Z')}
    <ellipse cx="16.500" cy="29" rx="6" ry="5" fill="${a}"/><ellipse cx="31.500" cy="29" rx="6" ry="5" fill="${a}"/>
    <ellipse cx="16.500" cy="30" rx="3.500" ry="3" fill="${b}"/><ellipse cx="31.500" cy="30" rx="3.500" ry="3" fill="${b}"/>`,
  'Woven Leggings': ([a, b, c]) => `
    ${shape('#6a58c8', 'M10 9 H24 L23 45 H12 Q7 27 10 9 Z')}${shape('#4a3a9a', 'M24 9 H38 Q41 27 36 45 H25 Z')}
    ${shape('#372a78', 'M23 17 h2 l0.500 28 h-3 Z')}${shape('#8878e0', 'M13 14 L15.500 14 L16.500 40 H15 Z')}
    ${shape(b, 'M9.500 5 H38.500 V12 H9.500 Z')}${shape(a, 'M9.500 5 H38.500 V7.500 H9.500 Z')}
    ${shape(b, 'M11 40 H23.200 V45 H12 Z')}${shape(c, 'M24.800 40 H37 L36 45 H25 Z')}
    <circle cx="24" cy="8.500" r="4.200" fill="${c}"/><circle cx="24" cy="8.500" r="2.600" fill="#8af0ff"/>`,
  Runeblade: ([a, b, c]) => `<g transform="rotate(45 24 24)">
    ${shape(a, 'M24 -6 L18.500 4 V31 H24 Z')}${shape(b, 'M24 -6 L29.500 4 V31 H24 Z')}
    ${shape('#5b2fc4', 'M22 3 h4 V29 h-4 Z')}${shape('#d9c2ff', 'M24 5 l1.600 3 -1.600 3 -1.600 -3 Z M24 13 l1.600 3 -1.600 3 -1.600 -3 Z M24 21 l1.600 3 -1.600 3 -1.600 -3 Z')}
    ${shape(b, 'M10 26 Q16 33 24 31 Q32 33 38 26 Q37 37 24 37 Q11 37 10 26 Z')}${shape(c, 'M14 34 Q24 37 34 34 Q30 37 24 37 Q18 37 14 34 Z')}
    ${shape(LEATHER[0], 'M21.500 37 h2.500 V46 h-2.500 Z')}${shape(LEATHER[1], 'M24 37 h2.500 V46 H24 Z')}
    <circle cx="24" cy="48.500" r="3.800" fill="#7a4ae0"/><circle cx="23" cy="47.300" r="1.500" fill="#d9c2ff"/></g>`,
  Dagger: ([a, b, c]) => `<g transform="rotate(-45 24 24)">
    ${shape(a, 'M24 2 Q18 10 20.500 27 H24 Z')}${shape(b, 'M24 2 Q30 10 27.500 27 H24 Z')}${shape(c, 'M23.300 9 h1.400 V26 h-1.400 Z')}
    ${shape(b, 'M16 27 h16 l1.500 2.500 -1.500 2.500 H16 l-1.500 -2.500 Z')}${shape(c, 'M15 30 h18 l-1 2 H16 Z')}
    ${shape(LEATHER[0], 'M21.500 32 h2.500 V42 h-2.500 Z')}${shape(LEATHER[1], 'M24 32 h2.500 V42 H24 Z')}<circle cx="24" cy="44" r="3" fill="${b}"/></g>`,
  Orb: ([a, b, c]) => `
    <circle cx="24" cy="20" r="16.500" fill="#4a2aa8"/><circle cx="22.500" cy="18.500" r="13.500" fill="#7a4ae0"/><circle cx="19.500" cy="15" r="7.500" fill="#a98aff"/><circle cx="17.500" cy="12.500" r="3.200" fill="#f0e6ff"/>
    ${shape('#c9a8ff', 'M27 20 Q33 22 31 29 Q26 33 20 30 Q27 29 27 20 Z')}
    ${shape(b, 'M7 26 Q10 38 24 38 Q38 38 41 26 L36 31 Q31 34.500 24 34.500 Q17 34.500 12 31 Z')}${shape(a, 'M7 26 Q10 38 24 38 V34.500 Q17 34.500 12 31 Z')}
    ${shape(b, 'M19 37 h10 l5 8 H14 Z')}${shape(c, 'M24 37 h5 l5 8 H24 Z')}`,
  Shield: ([a, b, c]) => `
    ${shape(b, 'M24 3 Q33 8 42 7 Q43 34 24 47 Q5 34 6 7 Q15 8 24 3 Z')}${shape(a, 'M24 3 V47 Q5 34 6 7 Q15 8 24 3 Z')}
    ${shape('#2f5fae', 'M24 9 Q31 12.500 37.500 12 Q37 31 24 41 Q11 31 10.500 12 Q17 12.500 24 9 Z')}${shape('#4a80d8', 'M24 9 V41 Q11 31 10.500 12 Q17 12.500 24 9 Z')}
    ${shape(b, 'M21.500 10 h5 V40 l-2.500 2 -2.500 -2 Z')}${shape(b, 'M11 19 H37 V24 H11.500 Z')}<circle cx="24" cy="21.500" r="5" fill="${c}"/><circle cx="23.500" cy="21" r="3.200" fill="${a}"/>`,
  'Swift Boots': (m) => boot(m, wing(m)),
  'Iron Boots': (m) => boot(m, plates(m)),
  'War Boots': (m) => boot(m, spikes),
  "Charger's Boots": (m) => boot(m, plates(m) + wing(m)),
  "Raider's Boots": (m) => boot(m, spikes + wing(m)),
  'Battle Treads': (m) => boot(m, plates(m) + spikes),
  Circlet: ([a, b, c]) => `
    ${shape(c, 'M6 27 Q24 17 42 27 L41 32 Q24 23 7 32 Z')}
    ${shape(b, 'M5 26 Q5 40 24 42 Q43 40 43 26 L38 30 L34 18 L29 28 L24 10 L19 28 L14 18 L10 30 Z')}${shape(a, 'M5 26 Q5 40 24 42 V10 L19 28 L14 18 L10 30 Z')}
    ${shape(c, 'M7 33 Q12 39 24 39.500 Q36 39 41 33 L40 36 Q36 41 24 42 Q12 41 8 36 Z')}
    <circle cx="24" cy="31" r="5" fill="${c}"/><circle cx="24" cy="31" r="3.600" fill="#4a8cff"/><circle cx="22.800" cy="29.800" r="1.300" fill="#d8e8ff"/><circle cx="14" cy="17" r="2.200" fill="${GLOW}"/><circle cx="34" cy="17" r="2.200" fill="${GLOW}"/><circle cx="24" cy="9" r="2.800" fill="${GLOW}"/>`,
  'War Crown': ([a, b, c]) => `
    ${shape(b, 'M8 26 Q8 12 24 11 Q40 12 40 26 V41 L31 47 V32 H27 L24 37 L21 32 H17 V47 L8 41 Z')}${shape(a, 'M8 26 Q8 12 24 11 V32 L21 32 H17 V47 L8 41 Z')}${shape(c, 'M34 31 L40 28 V41 L31 47 V34 Z')}
    ${shape('#15100d', 'M12 25 H22 V30 H14 Z M26 25 H36 L34 30 H26 Z')}
    ${shape('#f0b83a', 'M6 21 L5 6 L13 13 L18 3 L24 12 L30 3 L35 13 L43 6 L42 21 Q24 14 6 21 Z')}${shape('#ffeb9a', 'M6 21 L5 6 L13 13 L18 3 L24 12 V17 Q14 17 6 21 Z')}<circle cx="24" cy="14.500" r="2.800" fill="#4a8cff"/>`,
  'Warded Mail': ([a, b, c]) => `
    ${shape('#4a3a9a', 'M12 12 L4 44 Q12 47 16 41 L32 41 Q36 47 44 44 L36 12 Z')}${shape('#6a58c8', 'M12 12 L4 44 Q12 47 16 41 V12 Z')}
    ${shape(b, 'M9 8 L18 4 Q24 10 30 4 L39 8 L42 17 L35 20 V33 Q30 40 24 41 Q18 40 13 33 V20 L6 17 Z')}${shape(a, 'M9 8 L18 4 Q21 8 24 8 V41 Q18 40 13 33 V20 L6 17 Z')}
    ${shape(c, 'M13 23 Q24 30 35 23 V26 Q24 33 13 26 Z')}<circle cx="24" cy="18" r="5.200" fill="${c}"/><circle cx="24" cy="18" r="3.600" fill="${GLOW}"/>`,
  'Battle Leggings': ([a, b, c]) => `
    ${shape('#6a58c8', 'M10 9 H24 L23 45 H12 Q7 27 10 9 Z')}${shape('#4a3a9a', 'M24 9 H38 Q41 27 36 45 H25 Z')}
    ${shape(LEATHER[1], 'M9 5 H39 V12 H9 Z')}${shape(b, 'M21 4 h6 v9 h-6 Z')}
    ${shape(b, 'M10 24 H23.300 L22.600 45 H12 Z')}${shape(a, 'M10 24 H15.500 L16 45 H12 Z')}${shape(b, 'M24.700 24 H38 L36 45 H25.200 Z')}${shape(c, 'M32.500 24 H38 L36 45 H32 Z')}
    <ellipse cx="16.500" cy="26" rx="6" ry="5" fill="${a}"/><ellipse cx="31.500" cy="26" rx="6" ry="5" fill="${a}"/><circle cx="16.500" cy="26" r="2.600" fill="#5b2fc4"/><circle cx="31.500" cy="26" r="2.600" fill="#5b2fc4"/>`,
  Sabre: ([a, b, c]) => `<g transform="rotate(38 24 24)">
    ${shape(b, 'M21 32 Q17 12 32 -4 Q35 14 27.500 32 Z')}${shape(a, 'M21 32 Q17 12 32 -4 Q23 14 24 32 Z')}
    ${shape(b, 'M15 31 h17 q3 1.500 0 4 H15 q-3 -2 0 -4 Z')}<path d="M31 34 Q37 41 26 47" fill="none" stroke="${c}" stroke-width="2.600"/>
    ${shape(LEATHER[0], 'M21.500 35 h2.500 V46 h-2.500 Z')}${shape(LEATHER[1], 'M24 35 h2.500 V46 H24 Z')}<circle cx="24" cy="48" r="3" fill="${b}"/><circle cx="24" cy="33" r="2" fill="#e0405a"/></g>`,
  Hexknife: ([a, b, c]) => `<g transform="rotate(-45 24 24)">
    ${shape('#7a4ae0', 'M24 -1 L19 6 L21 11 L18 16 L20.500 21 L19 28 H24 Z')}${shape('#4a2aa8', 'M24 -1 L29 6 L27 11 L30 16 L27.500 21 L29 28 H24 Z')}${shape('#d9c2ff', 'M23.300 5 h1.400 V26 h-1.400 Z')}
    ${shape(b, 'M13 24 Q17 31 24 28 Q31 31 35 24 Q35 34 24 34 Q13 34 13 24 Z')}${shape(c, 'M16 31 Q24 34 32 31 Q29 34 24 34 Q19 34 16 31 Z')}
    ${shape(LEATHER[0], 'M21.500 34 h2.500 V44 h-2.500 Z')}${shape(LEATHER[1], 'M24 34 h2.500 V44 H24 Z')}<circle cx="24" cy="46" r="3.400" fill="${a}"/><circle cx="24" cy="46" r="2" fill="#c98aff"/></g>`,
  Gauntlets: (m) => glove(m, m[0], '#e0506a'),
  Spellgrips: (m) => glove(m, '#a98aff', '#c98aff') + shape('#a98aff', 'M4 9 l1.500 3.500 3.500 1.500 -3.500 1.500 -1.500 3.500 -1.500 -3.500 -3.500 -1.500 3.500 -1.500 Z M42 2 l1.200 2.800 2.800 1.200 -2.800 1.200 -1.200 2.800 -1.200 -2.800 -2.800 -1.200 2.800 -1.200 Z'),
  'Warding Mirror': ([a, b, c]) => `
    ${shape(b, 'M24 2 L38 9 L42 24 L36 39 L24 47 L12 39 L6 24 L10 9 Z')}${shape(a, 'M24 2 V47 L12 39 L6 24 L10 9 Z')}${shape(c, 'M36 39 L24 47 V43 L33 37 L38 24 L42 24 Z')}
    <ellipse cx="24" cy="24" rx="12.500" ry="15.500" fill="#3f8fd0"/>${shape('#bfe9ff', 'M14 18 Q18 9 27 9 L15 32 Q11 26 14 18 Z')}${shape('#e8f8ff', 'M30 10 L33 13 L19 37 L16.500 34 Z')}
    <circle cx="24" cy="5" r="2.400" fill="#a98aff"/><circle cx="24" cy="44" r="2.400" fill="#a98aff"/>`,
  'Spiked Buckler': ([a, b, c]) => `
    ${shape(a, 'M24 0 L28 9 H20 Z M0 24 L9 20 V28 Z M7 7 L16 11 L11 16 Z M7 41 L11 32 L16 37 Z')}${shape(c, 'M48 24 L39 28 V20 Z M24 48 L20 39 H28 Z M41 7 L37 16 L32 11 Z M41 41 L32 37 L37 32 Z')}
    <circle cx="24" cy="24" r="17.500" fill="${b}"/><path d="M24 6.500 A17.500 17.500 0 0 0 24 41.500 Z" fill="${a}"/><circle cx="24" cy="24" r="13.500" fill="#8e2f2a"/><path d="M24 10.500 A13.500 13.500 0 0 0 24 37.500 Z" fill="#b8443c"/>
    <circle cx="24" cy="24" r="6" fill="${c}"/>${shape(a, 'M24 15 L29 25 L24 29 L19 25 Z')}${shape(b, 'M24 15 L29 25 L24 29 Z')}`,
  kit: () => `
    ${shape('#cfc8b8', 'M10 44 L13 19 H24 V44 Z')}${shape('#8f887a', 'M24 19 H35 L38 44 H24 Z')}
    ${shape('#e6e0d2', 'M9 9 h6 v4 h4 V9 h5 V20 H9 Z')}${shape('#a9a294', 'M24 9 h5 v4 h4 V9 h6 V20 H24 Z')}
    ${shape('#5e584e', 'M9 18.500 H39 V21 H9 Z')}
    ${shape('#1d6f66', 'M24 20 L37 34 H30.500 V44 H17.500 V34 H11 Z')}${shape('#5ff0d0', 'M24 23 L33 32.500 H28.500 V42 H19.500 V32.500 H15 Z')}${shape('#c9fff2', 'M24 23 L15 32.500 H19.500 V42 H22 V30 Z')}`,
};

/** Which of the drawings something is based on. What went pure keeps the look of what it was. */
const lookOf = (kind: GearKind): GearKind => (GEAR[kind].from.length === 1 ? lookOf(GEAR[kind].from[0]) : kind);
/** The metal an item is made of, and the color of its frame. */
export const metalFor = (kind: GearKind) => metalOf(GEAR[kind].tier === 3 && GEAR[kind].from.length === 1 ? 4 : GEAR[kind].tier);

/** A merge of the third tier shows both its parents. */
export function itemPicture(kind: ItemKind): string {
  const around = (inside: string) => `<svg viewBox="0 0 48 50" aria-hidden="true">${inside}</svg>`;
  if (kind === 'kit') return around(DRAWN.kit!([]));
  const { from, tier } = GEAR[kind];
  const metal = metalFor(kind);
  const [first, second] = tier === 3 && from.length === 2 ? from : [kind];
  const main = DRAWN[lookOf(first)]!(metal);
  return around(second ? `<g transform="translate(-3 -3) scale(0.86)">${main}</g><circle cx="37" cy="38" r="12.500" fill="#17110d" stroke="${metal[1]}" stroke-width="1.500"/><g transform="translate(28.600 29) scale(0.36)">${DRAWN[lookOf(second)]!(METALS[1])}</g>` : main);
}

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

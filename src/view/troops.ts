// The real 3D models and their moves: the soldiers, the mercenaries, the workers, the goblins and brutes at the camps, the bosses and the 20 wardens. Some soldiers are someone else on the evil side, like the footman's Dreadsworn.
// The skeleton and moves are from KayKit Adventurers by Kay Lousberg (CC0). The shapes are our own.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { Army } from './army';
import { asset } from './assets';
import { Detail, castSimply, readSimpler } from './lod';
import soldiersBlue from '../assets/soldiers-blue.png?inline';
import soldiersRed from '../assets/soldiers-red.png?inline';
import soldiersNone from '../assets/soldiers-none.png?inline';
import soldiersGlow from '../assets/soldiers-glow.png?inline';
import soldiersGlowRed from '../assets/soldiers-glowred.png?inline';
import wardenColors from '../assets/wardens.png?inline';
import wardensGlow from '../assets/wardens-glow.png?inline';
import type { Team } from '../sim/map';
import { shoots } from '../sim/game';
import { RULES, WARDENS, wardenOf, type FxKind, type Slot, type WardenId } from '../sim/wardens';
import { Brawler, type Blood } from './brawler';
import { Seraph } from './seraph';
import { Pyre } from './pyre';
import { Bull } from './bull';
import { Energy } from './edge';
import { extrasOf, type Extras } from './extras';
import { endingOf, Ruin } from './ruin';
import { Fallen } from './fallen';
import { Ranger } from './ranger';
import { Bomber, DUG, TOSSED } from './bomber';
import { Paladin } from './paladin';
import { Butcher } from './butcher';
import { Captain, Evaporating } from './captain';
import { Gunner } from './gunner';
import { Storm } from './storm';
import { Voodoo } from './voodoo';
import { Vampire } from './blood';
import { Queen } from './frost';
import { Shadow } from './shadow';
import { loadPups, Wolfman } from './pack';
import { Hollow } from './hollow';
import { Dryad } from './dryad';
import { HotOrb } from './orb';
import { BOSSES, HERO, isBoss, type BossKind, type SoldierKind } from '../sim/balance';
import { Mist } from './bosses';
import { HURRY, Toil } from './toil';
import { Hop, TOES, paceOf, type Footprints } from './grove';
import PAINTED from '../assets/painted.json';
import { byHand } from './handpaint';
import { Drip, blazeAround, jitter, livingFire, type Fire, type Ramp } from './fire';
import { fogged } from './sight';

const RUN = 'Running_A';
const FALL = 'Death_A';
/** Seconds the fallen stay before they have sunk away. */
export const FALL_SECONDS = 1.7;

/** `from` skips the windup, since a spell or blow lands at once. How long it holds the body is `takes` in wardens.ts. */
interface Move {
  clip: string; from: number; speed?: number; loop?: boolean;
  /** Only the upper body does it, so the legs can go on running. */
  upper?: boolean;
  /** Done with the whole body, but if they walk meanwhile the legs go on running. */
  strolls?: boolean;
  /** Seconds until the blaze around them catches. */
  lights?: number;
  /** From when to when their orb pours out sparks, or their dandelion its petals. */
  pours?: [number, number];
  /** Seconds the whole move goes on, if that is longer than the ability itself. Anything else they do cuts it short. */
  lasts?: number;
  /** Attacks don't wait for it to end. Afterwards they go on with it for the rest of its time. */
  yields?: boolean;
  /** Until when their orb stays white hot. */
  heats?: number;
  /** How long the ability holds them if the move is played at its own speed. When it takes less, the move is quicker. */
  hurries?: number;
  /** When the axes are knocked together. */
  meets?: number;
  /** A big glowing ball forms around the orb. */
  wraps?: boolean;
}
interface Look {
  scale: number; stand: string; strikes: string[];
  /** Soldiers and bosses only: how wide their health bar is, and how high it hangs. */
  bar?: [width: number, height: number];
  /** Where what they shoot, breathe or shed comes from: a bone, and the place in the model as it was made, arms spread. */
  muzzle?: [bone: string, x: number, y: number, z: number]; spells?: Record<Slot, Move>;
  /** Attacks are balls of fire, or of something else, each strike from the next hand. `leaves` is the moment in the move when the hand opens. */
  throws?: { hands: Holder[]; leaves: number; ramp?: Ramp };
  /** Made of fire: they flicker and shed flames, and blaze while this effect lasts. */
  burns?: FxKind;
  /** Bigger than the others, so the health bar hangs this much higher. */
  tall?: number;
  /** Floats instead of running: the move for it, how high, and flames that trail behind the feet, unless they are `clean`. */
  floats?: { clip: string; high: number; ramp?: Ramp; clean?: boolean };
  /** Beating wings and a lance that glows, flies and is drawn anew. See seraph.ts. */
  soars?: boolean;
  /** Glowing eyes, a hem of smoke and an orb that swallows them. See hollow.ts. */
  hollow?: boolean;
  /** A dandelion that sheds and regrows, and flowers in the hair. See dryad.ts. */
  grows?: boolean;
  /** A fall of their own instead of the usual one. */
  falls?: string;
  /** Seconds they can be seen after it, if that is longer than FALL_SECONDS. */
  lies?: number;
  /** Goes on tiptoe instead of running: the move for it, in which the left toes touch at the start and the right ones halfway. Each leaves a glowing footprint. */
  walks?: string;
  /** Bounds from foot to foot in that walk, without footprints: the part of each step that the foot stands, and how far it goes back meanwhile. As in the model's file. */
  bounds?: { stands: number; carries: number };
  /** A run of their own, and how far it carries them in a second in the model's own size. It is played as fast as they really move, so that the feet grip the ground. */
  strides?: { clip: string; speed: number };
  /** Axes that can be thrown and grow back, blades that drip and skin that reddens. See brawler.ts. */
  brawls?: boolean;
  /** Parts that turn slowly all the time: the bone, how fast, and around what. */
  spins?: Array<{ bone: string; speed: number; axis: [number, number, number] }>;
  /** A hammer that plows the ground and charges before a slam, hot breath, and a crash at the end. See bull.ts. */
  snorts?: boolean;
  /** Burnt footsteps, a flame in the lantern and spells made of specks. See fallen.ts. */
  blights?: boolean;
  /** Seconds to get from whatever they are doing into an ability, if theirs begin with a sudden turn. */
  eases?: number;
  /** Shoots real arrows from a bow that can glow, and steps to any side. See ranger.ts. */
  hunts?: boolean;
  /** A bomb in each hand and a bag full of them, with fuses that spark. See bomber.ts, which also picks the attack: these are all there are. */
  bombs?: boolean;
  /** What they pass the time with once they have stood still for `after` seconds. */
  lingers?: { clip: string; after: number };
  /** Stays low after a blow until the next swing takes over, instead of standing up in between. */
  chains?: boolean;
  /** Reads from a book, and has a hammer with a head that can glow. See paladin.ts. */
  prays?: boolean;
  /** A mouth in the belly, and a hook on a chain. See butcher.ts. */
  butchers?: boolean;
  /** A round shield, and a scimitar with a phantom of its own. See captain.ts. */
  captains?: boolean;
  /** Works with a tool and carries a basket. See toil.ts. */
  toils?: boolean;
  /** Vesper's specks come off them all the time, and they fall apart into them in the end. See bosses.ts. */
  mists?: boolean;
  /** Purple footsteps, and a dagger that can be thrown. See shadow.ts. */
  shades?: boolean;
  /** Claws that burn, and a skin that turns red. See pack.ts. */
  prowls?: boolean;
  /** Ice that glints, and an icicle that grows round her staff. See frost.ts. */
  chills?: boolean;
  /** Made of lightning. See storm.ts. */
  storms?: boolean;
  /** Melts into blood and rises from it, and strikes from afar without throwing anything. See blood.ts. */
  drinks?: boolean;
  /** A skull on the staff that opens its mouth. See voodoo.ts. */
  hexes?: boolean;
  /** Two barrels to fire one after the other, and a reload after the second. See gunner.ts. */
  guns?: boolean;
  /** They stand and strike like this instead for as long as all of these effects last. */
  wild?: { while: FxKind[]; stand: string; strikes: string[] };
  /** Parts of the body turn to stone from this spell until its effect ends. */
  hardens?: { spell: Slot; while: FxKind };
}
/** What a spell or an attack comes from: a hand, an orb that floats between the hands, the dandelion at the end of a staff, or the flame in a lantern. */
export type Holder = 'l' | 'r' | 'orb' | 'bloom' | 'lantern';

const SLICE = '1H_Melee_Attack_Slice_Diagonal';
const CHOP = '1H_Melee_Attack_Chop';
const STAB = '1H_Melee_Attack_Stab';
/** Seconds into each swing when the weapon, or horn, meets its target. The rest are shots, which leave at once. */
export const MEETS: Record<string, number> = {
  // Vorgath's cane.
  Cut: 0.42, Riposte: 0.46,
  [SLICE]: 0.38, [CHOP]: 0.56, [STAB]: 0.4,
  '2H_Melee_Attack_Slice': 0.44, '2H_Melee_Attack_Chop': 0.85, Gore: 0.3, Shot_A: 0.35, Shot_B: 0.35,
  Dualwield_Melee_Attack_Slice: 0.6, Dualwield_Melee_Attack_Chop: 0.46, Dualwield_Melee_Attack_Stab: 0.42,
  Stab_High: 0.375, Stab_Low: 0.375,
  // The second of two cuts.
  Flurry_A: 0.55, Flurry_B: 0.55,
  // Shots that leave at the height of a move rather than at its start.
  // Fenra's bites, and his blows on all fours.
  Bite: 0.3, Maul_R: 0.3, Maul_L: 0.3, Snap: 0.3,
  Icicle: 0.5, Skull_Bolt: 0.5, Hurl_R: 0.5, Hurl_L: 0.5,
  // The mercenaries and the soldiers with bows, lances and rams.
  Throw: 0.7, Spellcast_Shoot: 0.29, Loose: 0.42, Lance: 0.35, Hew: 0.42, Batter: 0.68, Breath: 0.44,
  // The whelp and the dragon at the center.
  Arcane: 0.5, Swipe: 0.56, Gout: 0.6,
  Tap: 0.3, Shoot: 0.32, Toss_R: TOSSED, Toss_L: TOSSED, Dig_R: DUG, Dig_L: DUG,
};
const SWING_SPEED = 1.5;
/** Seconds of play a swing goes on after it has met. */
const FOLLOW = 0.5;
/** Seconds after his second shot until Bram has two new shells in. */
const RELOADS = 1.16;
/** For those who chain their swings: how long after a blow they wait for the next, how far past it they come to rest, and how slowly they move then. */
const [CHAIN, RESTS, EASES] = [1.15, 0.2, 0.12];
/** Moves are borrowed for now, so more than one spell may share one. */
export const LOOKS = {
  footman: { scale: 1.15, bar: [1.5, 3.4], stand: 'Idle', strikes: [SLICE, CHOP] },
  dreadsworn: { scale: 1.15, bar: [1.5, 3.4], stand: 'Idle', strikes: [SLICE, CHOP] },
  spearman: { scale: 1.15, bar: [1.5, 3.6], stand: 'Idle', strikes: [STAB] },
  spearorc: { scale: 1.15, bar: [1.5, 3.6], stand: 'Idle', strikes: [STAB] },
  archer: { scale: 1.1, bar: [1.5, 3.4], stand: 'Idle', strikes: ['Loose'], muzzle: ['handslotl', 0.88, 1.05, 0] },
  archorc: { scale: 1.1, bar: [1.5, 3.4], stand: 'Idle', strikes: ['Loose'], muzzle: ['handslotl', 0.88, 1.05, 0] },
  cavalry: { scale: 1.2, bar: [2.1, 4.6], stand: 'Idle', strikes: ['Lance'] },
  cavalorc: { scale: 1.2, bar: [2.1, 4.6], stand: 'Idle', strikes: ['Lance'] },
  ram: { scale: 1.15, bar: [2.4, 3.9], stand: 'Idle', strikes: ['Batter'] },
  raider: { scale: 1.2, bar: [1.5, 3.5], stand: 'Idle', strikes: ['Dualwield_Melee_Attack_Slice', 'Dualwield_Melee_Attack_Chop'] },
  wolfrider: { scale: 1.3, bar: [2.4, 4.6], stand: 'Idle', strikes: ['Hew'] },
  axethrower: { scale: 1.5, bar: [1.9, 4.4], stand: 'Idle', strikes: ['Throw'], muzzle: ['handslotr', -0.88, 1.05, 0.6] },
  mauler: { scale: 2.15, bar: [3.4, 5.7], stand: 'Idle', strikes: [CHOP, SLICE], strides: { clip: 'Running_A', speed: 1.52 } },
  bogwitch: { scale: 1.5, bar: [2, 4.9], stand: 'Idle', strikes: ['Spellcast_Shoot'], muzzle: ['handslotr', -0.88, 1.05, 1.16] },
  frostmage: { scale: 1.4, bar: [1.7, 4.3], stand: 'Idle', strikes: ['Spellcast_Shoot'], muzzle: ['handslotr', -0.88, 1.05, 1.4] },
  sapper: { scale: 1.05, bar: [1.4, 3.2], stand: 'Idle', strikes: [CHOP], muzzle: ['chest', 0.22, 1.78, -0.77] },
  hurler: { scale: 2.1, bar: [3, 5.4], stand: 'Idle', strikes: ['Throw'], muzzle: ['handr', -1.14, 1.2, 0.24], strides: { clip: 'Running_A', speed: 1.52 } },
  golem: { scale: 2.15, bar: [3.3, 5.4], stand: 'Idle', strikes: ['2H_Melee_Attack_Chop'], strides: { clip: 'Running_A', speed: 1.52 } },
  stalker: { scale: 1.35, bar: [1.8, 4], stand: 'Idle', strikes: ['Dualwield_Melee_Attack_Slice', 'Dualwield_Melee_Attack_Stab'] },
  drummer: { scale: 1.55, bar: [2.4, 4.9], stand: 'Idle', strikes: ['Dualwield_Melee_Attack_Chop'] },
  shieldbearer: { scale: 1.35, bar: [1.9, 4], stand: 'Idle', strikes: [CHOP] },
  drake: { scale: 1.5, bar: [2.8, 5], stand: 'Idle', strikes: ['Breath'], muzzle: ['head', 0, 2.02, 1.95] },
  // The workers, who never strike anyone.
  worker: { scale: 1.02, bar: [1.3, 3.1], stand: 'Idle', strikes: [CHOP], toils: true },
  peon: { scale: 1, bar: [1.3, 3.3], stand: 'Idle', strikes: [CHOP], toils: true },
  // Those who wait at the camps and in the gold forts.
  goblin: { scale: 1.22, bar: [1.6, 3.8], stand: 'Idle', strikes: [CHOP, SLICE] },
  brute: { scale: 2.05, bar: [3.2, 5.7], stand: 'Idle', strikes: [CHOP, SLICE], strides: { clip: 'Running_A', speed: 1.52 } },
  // The bosses. Their size comes on top of BOSSES in balance.ts.
  ogre: { scale: 2, bar: [7, 11.6], stand: 'Idle', strikes: [CHOP, SLICE], lies: 3, strides: { clip: 'Running_A', speed: 1.52 } },
  whelp: { scale: 2.1, bar: [7, 12.2], stand: 'Idle', strikes: ['Arcane'], lies: 2.9, mists: true, muzzle: ['head', 0, 1.68, 1.02] },
  dragon: { scale: 1.42, bar: [7, 11.6], stand: 'Idle', strikes: ['Swipe', 'Gout'], lies: 3.2, muzzle: ['head', 0, 2.5, 2.2], strides: { clip: 'Running_A', speed: 1.75 } },
  brannoc: {
    scale: 1.9, tall: 0.6, stand: 'Idle', captains: true, strides: { clip: 'Charge', speed: 3.29 }, strikes: [SLICE, CHOP],
    spells: {
      q: { clip: 'Combo', from: 0, speed: 1, lasts: 1.5, strolls: true },
      w: { clip: 'Pierce', from: 0, speed: 1, lasts: 0.8 },
      e: { clip: 'Ram', from: 0, speed: 1, lasts: 0.8 },
      r: { clip: 'Oath', from: 0, speed: 1, lasts: 1.1 },
    },
  },
  hookmaw: {
    // Moves of his own but for the attacks. The hook leaves the hand at the end of Q's windup in wardens.ts, and he bites when `bites` there says so.
    scale: 2.34, tall: 1.9, stand: 'Idle', butchers: true, falls: 'Topple', lies: 2.6, strides: { clip: 'Stomp', speed: 2.35 }, strikes: [CHOP, SLICE],
    spells: {
      q: { clip: 'Heave', from: 0, speed: 1, lasts: 1.6 },
      w: { clip: 'Spill', from: 0, speed: 1, strolls: true, yields: true, lasts: 5.3 },
      e: { clip: 'Savor', from: 0, speed: 1, strolls: true, yields: true, lasts: 1.7 },
      r: { clip: 'Feast', from: 0, speed: 1, lasts: 1.9 },
    },
  },
  torrgar: {
    scale: 2.07, tall: 1.4, stand: '2H_Melee_Idle', snorts: true, falls: 'Topple', lies: 2.9, strides: { clip: 'Stomp', speed: 2.9 }, strikes: ['2H_Melee_Attack_Slice', '2H_Melee_Attack_Chop', 'Gore'], hardens: { spell: 'w', while: 'shield' },
    spells: {
      // Q and R land at the end of their windup in wardens.ts.
      q: { clip: 'Slam', from: 0, speed: 1.15 },
      w: { clip: 'Spellcast_Raise', from: 0.3 },
      e: { clip: 'Charge', from: 0, speed: 1 },
      r: { clip: 'Quake', from: 0, speed: 1 },
    },
  },
  grusk: {
    scale: 2.145, tall: 1, stand: 'Restless', falls: 'Refuse', lies: 2.1, strides: { clip: 'Stomp', speed: 2.9 }, brawls: true, strikes: ['Dualwield_Melee_Attack_Slice', 'Dualwield_Melee_Attack_Chop'],
    spells: {
      // The axe leaves the hand at the end of the windup in wardens.ts.
      q: { clip: 'Toss', from: 0, speed: 1, upper: true },
      w: { clip: '2H_Melee_Attack_Spinning', from: 0, speed: 1.4, loop: true },
      e: { clip: 'Clash', from: 0, speed: 1, upper: true, meets: 0.35 },
      r: { clip: 'Roar', from: 0, speed: 1, upper: true },
    },
  },
  edric: {
    scale: 1.95, stand: 'Idle', prays: true, falls: 'Lapse', lies: 2.9, lingers: { clip: 'Read', after: 5 }, chains: true, strides: { clip: 'March', speed: 3.05 }, strikes: [CHOP, SLICE],
    // The light leaves the hammer partway through Q, see paladin.ts.
    spells: {
      q: { clip: 'Smite', from: 0, speed: 1, lasts: 0.85 },
      w: { clip: 'Spellcast_Raise', from: 0.3 },
      e: { clip: 'Recite', from: 0, speed: 1, lasts: 1.3 },
      r: { clip: 'Litany', from: 0.3 },
    },
  },
  vesper: {
    // 15% smaller than the others.
    scale: 1.615, tall: -1.1, stand: 'Idle', shades: true, strides: { clip: 'Dash', speed: 3.9 }, strikes: ['Flurry_A', 'Flurry_B'],
    // The dagger leaves the hand, and both of them land, partway through Q and R. See shadow.ts.
    spells: {
      q: { clip: 'Fling', from: 0, speed: 1, lasts: 1.05 },
      w: { clip: 'Veil', from: 0, speed: 1.1 },
      e: { clip: 'Slip', from: 0, speed: 1.2 },
      r: { clip: 'Reap', from: 0, speed: 1, lasts: 0.95 },
    },
  },
  kiru: {
    scale: 1.9, stand: '2H_Melee_Idle', strides: { clip: 'Dash', speed: 3.9 }, strikes: ['2H_Melee_Attack_Slice', '2H_Melee_Attack_Chop'],
    spells: {
      // The blade leaves, and the sword is put away, partway through Q and W. See wind.ts.
      q: { clip: 'Cleave', from: 0.02, speed: 1.2, lasts: 0.7 },
      w: { clip: 'Sheathe', from: 0, speed: 1, lasts: 0.95, hurries: 0.8 },
      e: { clip: 'Lunge', from: 0, speed: 1, lasts: 0.7 },
      r: { clip: '2H_Melee_Attack_Spin', from: 0.4 },
    },
  },
  fenra: {
    // He runs on all fours, and in R he also stands and strikes that way. Q lands at the end of its windup in wardens.ts.
    scale: 1.9, stand: 'Idle', prowls: true, falls: 'Fall', lies: 2, strides: { clip: 'Gallop', speed: 4.6 }, strikes: ['Dualwield_Melee_Attack_Slice', 'Bite', 'Dualwield_Melee_Attack_Stab', 'Bite'],
    wild: { while: ['frenzy', 'leech', 'speed'], stand: 'Prowl', strikes: ['Maul_R', 'Snap', 'Maul_L', 'Snap'] },
    spells: {
      q: { clip: 'Rend', from: 0, speed: 1, lasts: 0.9 },
      w: { clip: 'Howl', from: 0, speed: 1, lasts: 1.35 },
      e: { clip: 'Pounce', from: 0.04, speed: 1, lasts: 0.9 },
      r: { clip: 'Moon', from: 0, speed: 1, lasts: 1.2 },
    },
  },
  lyris: {
    // Moves of her own. Q, W and R let go at the end of their windup in wardens.ts, and E picks one of four steps.
    scale: 1.95, tall: 1.2, stand: 'Idle', hunts: true, falls: 'Rest', lies: 3, strides: { clip: 'Dart', speed: 3.18 }, strikes: ['Shoot'],
    spells: {
      q: { clip: 'Frost', from: 0, speed: 1, lasts: 0.8 },
      w: { clip: 'Volley', from: 0, speed: 1, lasts: 0.8 },
      e: { clip: 'Step_F', from: 0, speed: 1 },
      r: { clip: 'Comet', from: 0, speed: 1, lasts: 1.3 },
    },
  },
  bram: {
    // Moves of his own. Both barrels go off at the end of Q's windup in wardens.ts, the flask lands with W's delay, and R fires at its bite.
    scale: 1.73, tall: -0.5, stand: 'Idle', guns: true, falls: 'Tip_Over', lies: 2.6, strides: { clip: 'Waddle', speed: 3.45 }, strikes: ['Shot_A', 'Shot_B'],
    spells: {
      q: { clip: 'Buckshot', from: 0, speed: 1, lasts: 1.1 },
      w: { clip: 'Toss', from: 0, speed: 1, lasts: 0.95 },
      e: { clip: 'Prime', from: 0, speed: 1, lasts: 1.1 },
      r: { clip: 'Long_Shot', from: 0, speed: 1, lasts: 1.55 },
    },
  },
  pim: {
    // Moves of his own. What he throws leaves partway through Q and E, see bomber.ts, and he comes down in R just as its delay in wardens.ts is over.
    scale: 2.07, stand: 'Idle', bombs: true, falls: 'Clutch', lies: 2.6, walks: 'Skip', bounds: { stands: 0.22, carries: 0.27 }, strikes: ['Toss_R', 'Toss_L', 'Dig_L', 'Dig_R'],
    spells: {
      q: { clip: 'Fling', from: 0, speed: 1, strolls: true, lasts: 0.95 },
      w: { clip: 'Flap', from: 0, speed: 1, lasts: 0.8 },
      e: { clip: 'Lob', from: 0, speed: 1, strolls: true, lasts: 0.95 },
      r: { clip: 'Slam', from: 0, speed: 1, lasts: 1.9 },
    },
  },
  ignara: {
    // Moves of her own. Q and R let go at the end of their windup in wardens.ts, and W lands with its delay.
    scale: 1.9, stand: 'Idle', strikes: ['Fireball_R', 'Fireball_L'], throws: { hands: ['r', 'l'], leaves: 0.2 }, burns: 'frenzy', falls: 'Gutter', lies: 2.7, floats: { clip: 'Glide', high: 1 },
    spells: {
      q: { clip: 'Breath', from: 0, speed: 1, upper: true },
      w: { clip: 'Sunspot', from: 0, speed: 1, upper: true },
      e: { clip: 'Kindle', from: 0, speed: 1, upper: true, lights: 0.45 },
      r: { clip: 'Crescent', from: 0, speed: 1, upper: true },
    },
  },
  isolde: {
    // Moves of her own. Her staff meets the ground just as Q's delay in wardens.ts is over.
    scale: 1.9, tall: 0.5, stand: 'Idle', chills: true, strides: { clip: 'Stroll', speed: 2.98 }, strikes: ['Icicle'],
    spells: {
      q: { clip: 'Tap_Ice', from: 0, speed: 1 },
      w: { clip: 'Raise', from: 0, speed: 1, lasts: 0.85 },
      e: { clip: 'Mantle', from: 0, speed: 1, lasts: 0.9 },
      r: { clip: 'Summon', from: 0, speed: 1, lasts: 1.35 },
    },
  },
  zephon: {
    // Moves of his own. He has no legs, so he floats. The hands come down just as R strikes.
    scale: 1.9, stand: 'Idle', storms: true, falls: 'Discharge', lies: 2.8, floats: { clip: 'Glide', high: 0.15, clean: true }, strikes: ['Hurl_R', 'Hurl_L'],
    spells: {
      q: { clip: 'Fork', from: 0, speed: 1 },
      w: { clip: 'Exalt', from: 0, speed: 1 },
      e: { clip: 'Implode', from: 0, speed: 1 },
      r: { clip: 'Tempest', from: 0, speed: 1, lasts: 1.5 },
    },
  },
  morwen: {
    // Moves of her own, all around her orb. Q lets go at the end of its windup in wardens.ts.
    scale: 1.9, stand: 'Idle', hollow: true, falls: 'Unmake', strikes: ['Channel'], throws: { hands: ['orb'], leaves: 0.2, ramp: 'void' }, floats: { clip: 'Glide', high: 1, ramp: 'void' },
    spins: [
      { bone: 'ringa', speed: 0.8, axis: [0, 1, 0] }, { bone: 'ringb', speed: -0.65, axis: [0.45, 0.85, 0.2] },
      { bone: 'shardsa', speed: 0.42, axis: [0, 1, 0] }, { bone: 'shardsb', speed: 0.33, axis: [0, 1, 0] },
    ],
    spells: {
      q: { clip: 'Push', from: 0, speed: 1, heats: 0.5 },
      w: { clip: 'Press', from: 0, speed: 1, upper: true, heats: 0.6 },
      e: { clip: 'Veil', from: 0, speed: 1, upper: true, heats: 1, wraps: true },
      r: { clip: 'Maw', from: 0, speed: 0.82, upper: true, pours: [0.3, 2.15], heats: 2.05 },
    },
  },
  sythar: {
    // Moves of his own, but for Q. The staff meets the ground just as the light leaves the lantern.
    scale: 1.85, stand: 'Idle', blights: true, falls: 'Taken', lies: 3.6, strides: { clip: 'Stride', speed: 3.4 }, strikes: ['Tap'], throws: { hands: ['lantern'], leaves: 0.3, ramp: 'murk' },
    spells: {
      q: { clip: 'Spellcast_Raise', from: 0.3 },
      w: { clip: 'Flap', from: 0, speed: 1, lasts: 1.05 },
      e: { clip: 'Siphon', from: 0, speed: 1, lasts: 1.15 },
      r: { clip: 'Toll', from: 0, speed: 1, lasts: 1.5 },
    },
  },
  ellewyn: {
    // Moves of her own. The staff meets the ground a little before Q's roots come up, which is its delay in wardens.ts.
    scale: 1.85, stand: 'Idle', grows: true, falls: 'Return', lies: 3.6, strikes: ['Swing_R', 'Swing_L'], throws: { hands: ['bloom'], leaves: 0.2, ramp: 'petal' }, walks: 'Drift',
    spells: {
      q: { clip: 'Plant', from: 0, speed: 1 },
      w: { clip: 'Pirouette', from: 0, speed: 1, pours: [0.15, 1.15] },
      e: { clip: 'Blossom', from: 0, speed: 1, lasts: 1.1 },
      r: { clip: 'Brush', from: 0, speed: 1, pours: [0.25, 0.95] },
    },
  },
  marrow: {
    // Moves of his own. When things leave the staff has to fit `bites`, `windup` and `after` in wardens.ts, and voodoo.ts.
    scale: 2.05, stand: 'Idle', eases: 0.2, hexes: true, falls: 'Crumple', lies: 2.6, strides: { clip: 'Lope', speed: 2.93 }, strikes: ['Skull_Bolt'],
    spells: {
      q: { clip: 'Swirl', from: 0, speed: 1, lasts: 1.05 },
      w: { clip: 'Raise_Totem', from: 0, speed: 1, lasts: 1.35 },
      e: { clip: 'Lash', from: 0, speed: 1, lasts: 1.45 },
      r: { clip: 'Charm', from: 0, speed: 1, lasts: 1.9 },
    },
  },
  caelia: {
    // Moves of their own. The lance leaves, and the swoop sets off, at the end of the windup in wardens.ts.
    scale: 1.85, stand: 'Idle', strikes: ['Stab_High', 'Stab_Low'], soars: true, falls: 'Release', floats: { clip: 'Glide', high: 1, clean: true },
    spells: {
      q: { clip: 'Hurl', from: 0, speed: 1 },
      w: { clip: 'Praise', from: 0, speed: 1.3 },
      e: { clip: 'Swoop', from: 0, speed: 1 },
      r: { clip: 'Prayer', from: 0, speed: 1.3 },
    },
  },
  vorgath: {
    // Moves of his own. When he bites, melts and lands has to fit wardens.ts and blood.ts.
    scale: 1.9, stand: 'Idle', drinks: true, falls: 'Perish', lies: 2.7, strides: { clip: 'Stalk', speed: 3.26 }, strikes: ['Cut', 'Riposte'],
    spells: {
      q: { clip: 'Siphon', from: 0, speed: 1, lasts: 1.3 },
      w: { clip: 'Melt', from: 0, speed: 1 }, // channeled
      e: { clip: 'Beckon', from: 0, speed: 1, lasts: 1.1 },
      r: { clip: 'Feast', from: 0, speed: 1, lasts: 2.1 },
    },
  },
} satisfies Record<SoldierKind | EvilTwin | GuardKind | WorkerLook | BossKind | WardenId, Look>;
// The painted bodies have other measures.
type Painted = { sides: string[]; glow?: boolean; first?: boolean; scale: number; stride: number; muzzle?: number[] };
for (const [id, p] of Object.entries(PAINTED as unknown as Record<string, Painted>)) {
  const look = (LOOKS as Record<string, Look | undefined>)[id];
  if (!look) continue;
  look.scale *= p.scale;
  if (look.strides) look.strides.speed *= p.stride;
  if (p.muzzle && look.muzzle) look.muzzle = [look.muzzle[0], ...p.muzzle as [number, number, number]];
}
/** Camp monsters with a body of their own. The lookouts of a fort are archers. */
export type GuardKind = 'goblin' | 'brute';
export const isGuard = (kind: string): kind is GuardKind => kind === 'goblin' || kind === 'brute';
type WorkerLook = 'worker' | 'peon';
export const workerLook = (team: Team | 'neutral'): WorkerLook => (team === 'evil' ? 'peon' : 'worker');
type EvilTwin = 'dreadsworn' | 'spearorc' | 'archorc' | 'cavalorc';
export type LookId = keyof typeof LOOKS;
/** Those who are someone else on the evil side. The rest only change their colors. */
const TWINS: Partial<Record<SoldierKind, EvilTwin>> = { footman: 'dreadsworn', spearman: 'spearorc', archer: 'archorc', cavalry: 'cavalorc' };
/** Who a soldier looks like. Neutral guards look like the good side, in brown. */
export const soldierLook = (kind: SoldierKind, team: Team | 'neutral'): LookId => (team === 'evil' && TWINS[kind]) || kind;


/** Each move is kept in two halves, so that the legs can do something else than the rest. */
const HALVES = ['upper', 'legs'] as const;
type Half = (typeof HALVES)[number];
/** What appears in a hand and is gone again at once, in no time between: Bram's flask. */
const ITEMS = /^flk\./;
const LEGS = /^(root|hips|upperleg|lowerleg|foot|toes)/;
const halve = (clip: THREE.AnimationClip, legs: boolean) =>
  new THREE.AnimationClip(`${clip.name}${legs ? ' legs' : ''}`, clip.duration, clip.tracks.filter((t) => LEGS.test(t.name) === legs && !ITEMS.test(t.name)));
const itemsOf = (clip: THREE.AnimationClip) => {
  const tracks = clip.tracks.filter((t) => ITEMS.test(t.name));
  return tracks.length ? new THREE.AnimationClip(`${clip.name} items`, clip.duration, tracks) : null;
};

/** How much of a move that goes round and round leads back to its start, where its last picture doesn't fit its first. */
const SEAM = 0.25;
function rounded(clip: THREE.AnimationClip) {
  for (const t of clip.tracks) {
    const size = t.getValueSize(), last = t.times.length - 1;
    if (last < 2) continue;
    const start = t.values.slice(0, size), end = t.values.slice(last * size);
    const turns = t instanceof THREE.QuaternionKeyframeTrack;
    const [a, b, q, none] = [0, 1, 2, 3].map(() => new THREE.Quaternion());
    let off: number[] | THREE.Quaternion;
    if (turns) {
      a.fromArray(start); b.fromArray(end);
      if (a.angleTo(b) < 0.002) continue;
      off = a.multiply(b.invert());
      if (off.w < 0) off.set(-off.x, -off.y, -off.z, -off.w);
    } else {
      off = [...start].map((v, k) => v - end[k]);
      if (off.every((v) => Math.abs(v) < 1e-4)) continue;
    }
    for (let i = 1; i <= last; i++) {
      const k = Math.max(0, (t.times[i] / clip.duration - 1 + SEAM) / SEAM), part = k * k * (3 - 2 * k);
      if (!part) continue;
      if (off instanceof THREE.Quaternion) q.copy(none).slerp(off, part).multiply(b.fromArray(t.values, i * size)).normalize().toArray(t.values, i * size);
      else for (let n = 0; n < size; n++) t.values[i * size + n] += off[n] * part;
    }
  }
}

interface Loaded { detail: Detail | null; scene: THREE.Group; clips: Map<string, Record<Half, THREE.AnimationClip> & { items: THREE.AnimationClip | null }> }
const models = {} as Record<LookId, Loaded>;
/** Soldiers wear the colors of their team. There is only one of each warden, so a warden looks the same on either side. */
const skins = {} as { soldiers: Record<Team | 'neutral', THREE.Material>; wardens: THREE.Material; fire: THREE.Material; stone: THREE.Material };

/** Everyone's own hand-painted looks. */
const painted: Partial<Record<string, Record<Team | 'neutral' | 'stone', THREE.Material>>> = {};
async function dress(id: string) {
  const p = (PAINTED as unknown as Record<string, Painted>)[id];
  if (!p) return;
  const show = async (name: string) => {
    const url = URL.createObjectURL(new Blob([await asset(name)], { type: 'image/webp' }));
    const t = await picture(url);
    URL.revokeObjectURL(url);
    return t;
  };
  const glows = p.glow ? new Map(await Promise.all(p.sides.map(async (side) => [side, await show(`${id}-${side}-glow.webp`)] as const))) : null;
  const sides = new Map(await Promise.all(p.sides.map(async (side) => [side, await show(`${id}-${side}.webp`)] as const)));
  const first = p.sides[0];
  const warden = id in WARDENS || id === 'pup';
  const make = (side: string, stone = false) => {
    const picture = sides.get(side) ?? sides.get(first)!;
    const glow = glows?.get(side) ?? glows?.get(first) ?? null;
    const base = (LOOKS as Record<string, Look | undefined>)[id]?.burns ? livingFire(charts.wardens, charts.glow) : paint(warden ? charts.wardens : charts.soldiers, warden ? charts.glow : charts.lights);
    return byHand(base as THREE.MeshStandardMaterial, picture, glow, { first: p.first, stone });
  };
  const good = make('good');
  painted[id] = { good, evil: sides.has('evil') && first !== 'evil' ? make('evil') : good, neutral: sides.has('none') && first !== 'none' ? make('none') : good, stone: id === 'torrgar' ? make('good', true) : good };
}
const charts = {} as Record<'wardens' | 'glow' | 'soldiers' | 'lights', THREE.Texture>;

async function picture(url: string): Promise<THREE.Texture> {
  const map = await new THREE.TextureLoader().loadAsync(url);
  map.flipY = false;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}
/** The columns of the wardens' color chart that turn to stone: hideS, hideDS and boneS at the end of PAL in wkit.py. */
const STONE = { first: 14, count: 3, top: 192 };
/** The same chart with those colors gone grey. */
function petrified(map: THREE.Texture): THREE.Texture {
  const img = map.image as HTMLImageElement;
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const pen = canvas.getContext('2d')!;
  pen.drawImage(img, 0, 0);
  const grey = pen.createLinearGradient(0, STONE.top, 0, STONE.top + 64);
  grey.addColorStop(0, '#c3c8cf');
  grey.addColorStop(1, '#5c626c');
  pen.fillStyle = grey;
  pen.fillRect(STONE.first * 8, STONE.top, STONE.count * 8, 64);
  const stone = new THREE.CanvasTexture(canvas);
  stone.flipY = false;
  stone.colorSpace = THREE.SRGBColorSpace;
  return stone;
}
const paint = (map: THREE.Texture, glow?: THREE.Texture) =>
  fogged(new THREE.MeshStandardMaterial({ map, roughness: 0.62, ...(glow && { emissiveMap: glow, emissive: 0xffffff }) }));

async function read(id: LookId): Promise<Loaded> {
  // The bosses have no simpler versions: there is only ever one of them, and it is large on screen.
  const [whole, simpler] = await Promise.all([asset(`${id}.glb`), isBoss(id) ? null : asset(`${id}.lod`).then(readSimpler)]);
  const gltf = await new GLTFLoader().parseAsync(whole, '');
  gltf.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = o.receiveShadow = true;
    // Checking every bone for each click is slow. A plain box around the body takes clicks instead.
    o.raycast = () => {};
  });
  let detail: Detail | null = null;
  gltf.scene.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    // How far they reach in any move. Working it out for each of them would mean going through every point.
    o.geometry.computeBoundingSphere();
    const known = simpler?.get(id);
    if (known && known.points === o.geometry.attributes.position.count) detail = new Detail(o.geometry, known.lists);
  });
  const look = LOOKS[id] as Look;
  const round = new Set([look.stand, look.strides?.clip, look.walks, look.floats?.clip, look.lingers?.clip, look.wild?.stand, RUN]);
  for (const a of gltf.animations) if (round.has(a.name)) rounded(a);
  return { detail, scene: gltf.scene, clips: new Map(gltf.animations.map((a) => [a.name, { upper: halve(a, false), legs: halve(a, true), items: itemsOf(a) }])) };
}

const turns = (clip: THREE.AnimationClip) =>
  new THREE.AnimationClip(clip.name, clip.duration, clip.tracks.filter((t) => t.name.endsWith('.quaternion') || /^(root|hips)\./.test(t.name)));

/**
 * Archers who aren't shooting carry the bow low: its front end dips to the ground, the side the arrow leaves from looks down
 * and the string on top, outside the arm. The hand turns with every move, so the bow is turned against it in each picture of the move.
 */
function lowered(model: Loaded) {
  const hand = model.scene.getObjectByName('handslotl')!;
  // In the hand the bow's ends lie along z and its string towards y.
  const string = new THREE.Vector3(Math.sin(BOW.out), Math.cos(BOW.out), 0);
  const ahead = new THREE.Vector3(0, -Math.sin(BOW.dip), Math.cos(BOW.dip));
  const side = new THREE.Vector3().crossVectors(string, ahead).normalize();
  const held = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, new THREE.Vector3().crossVectors(ahead, side), ahead));
  const mixer = new THREE.AnimationMixer(model.scene);
  const arm = new THREE.Quaternion();
  const rest = new Map<THREE.Object3D, [THREE.Vector3, THREE.Quaternion, THREE.Vector3]>();
  model.scene.traverse((o) => rest.set(o, [o.position.clone(), o.quaternion.clone(), o.scale.clone()]));
  for (const name of ['Idle', RUN]) {
    const all = model.clips.get(name)!;
    const upper = all.upper.clone();
    upper.tracks = upper.tracks.filter((t) => t.name !== 'handslotl.quaternion');
    const moves = [mixer.clipAction(upper).play(), mixer.clipAction(all.legs).play()];
    const pictures = Math.ceil(upper.duration * 15);
    const times: number[] = [], turns: number[] = [];
    for (let i = 0; i <= pictures; i++) {
      // The very end would already be the start of the next round.
      const at = (upper.duration * i) / pictures;
      mixer.setTime(Math.min(at, upper.duration - 1e-4));
      model.scene.updateMatrixWorld(true);
      times.push(at);
      turns.push(...hand.parent!.getWorldQuaternion(arm).invert().multiply(held).toArray());
    }
    for (const m of moves) m.stop();
    const turned = upper.clone();
    turned.tracks.push(new THREE.QuaternionKeyframeTrack('handslotl.quaternion', times, turns));
    model.clips.set(name, { ...all, upper: turned });
  }
  mixer.uncacheRoot(model.scene);
  // Everyone is a copy of this body, so it goes back to how it was built.
  for (const [o, [p, q, s]] of rest) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); }
  model.scene.updateMatrixWorld(true);
}
/** How far the string leans out from the arm, and how far the front end dips. */
const BOW = { out: 0.35, dip: 0.85 };

/** What everyone needs. */
async function readSkins() {
  const [soldiers, soldiersEvil, soldiersNeutral, lights, lightsEvil, wardens, glow] = await Promise.all([soldiersBlue, soldiersRed, soldiersNone, soldiersGlow, soldiersGlowRed, wardenColors, wardensGlow].map(picture));
  Object.assign(charts, { wardens, glow, soldiers, lights });
  skins.soldiers = { good: paint(soldiers, lights), evil: paint(soldiersEvil, lightsEvil), neutral: paint(soldiersNeutral, lights) };
  skins.wardens = paint(wardens, glow);
  skins.stone = paint(petrified(wardens), glow);
  skins.fire = livingFire(wardens, glow);
}

/** The same for someone with longer or shorter legs. */
function lifted(clip: THREE.AnimationClip, by: number) {
  clip.tracks = clip.tracks.map((t) => {
    if (!t.name.endsWith('.position')) return t;
    const own = t.clone();
    own.values = own.values.map((v) => v * by);
    return own;
  });
  return clip;
}
async function load(id: LookId) {
  const model = await read(id);
  if (!(id in WARDENS) && id !== 'footman') {
    // Soldiers on two legs stand, run and fall like the footman does, so only his file has those moves. They go by turns alone,
    // because the places of the joints are those of his body.
    await loadTroop('footman');
    for (const [name, own] of models.footman.clips) if (!model.clips.has(name)) model.clips.set(name, { upper: turns(own.upper), legs: lifted(turns(own.legs), (model.scene.getObjectByName('hips')?.position.y ?? 1) / (models.footman.scene.getObjectByName('hips')?.position.y ?? 1)), items: null });
  }
  if (id === 'peon') {
    // Evil's workers go about it the way Good's do.
    await loadTroop('worker');
    for (const [name, own] of models.worker.clips) if (!model.clips.has(name)) model.clips.set(name, own);
  }
  if (id === 'archer' || id === 'archorc') lowered(model);
  await (skinned ??= readSkins());
  // His wolves come along with him.
  if (id === 'fenra') { await dress('pup'); await loadPups(await asset('pup.glb'), painted.pup?.good ?? skins.wardens); }
  await dress(id);
  models[id] = model;
}

let skinned: Promise<void> | null = null;
const loading = new Map<LookId, Promise<void>>();
function loadTroop(id: LookId): Promise<void> {
  const old = loading.get(id);
  if (old) return old;
  const now = load(id);
  loading.set(id, now);
  // If it didn't come, it can be asked for again.
  now.catch(() => loading.delete(id));
  return now;
}
/** Has to be done with everyone who will be drawn, before they are. Whoever is here already costs nothing. `told` hears how far it is, from 0 to 1. */
export async function loadTroops(ids: readonly LookId[] = Object.keys(LOOKS) as LookId[], told?: (share: number) => void) {
  let done = 0;
  await Promise.all(ids.map((id) => loadTroop(id).then(() => told?.(++done / ids.length))));
}

/** How many of them are on the screen. Whoever draws them counts. */
export const crowd = { count: 0 };
const CROWDED = 80;

/** The joints that any move of theirs turns, by half. */
const turning = new Map<string, string[]>();
function jointsOf(id: LookId, half: Half): string[] {
  const key = `${id} ${half}`;
  let names = turning.get(key);
  if (!names) turning.set(key, (names = [...new Set([...models[id].clips.values()].flatMap((c) => c[half].tracks.map((t) => t.name.slice(0, t.name.lastIndexOf('.')))))]));
  return names;
}
interface Pose { turn: THREE.Quaternion; at: THREE.Vector3; size: THREE.Vector3 }
const poseOf = (o: THREE.Object3D): Pose => ({ turn: o.quaternion.clone(), at: o.position.clone(), size: o.scale.clone() });
const keep = (p: Pose, o: THREE.Object3D) => { p.turn.copy(o.quaternion); p.at.copy(o.position); p.size.copy(o.scale); };
const put = (o: THREE.Object3D, p: Pose) => { o.quaternion.copy(p.turn); o.position.copy(p.at); o.scale.copy(p.size); };

/**
 * Leads one half of a body from the pose it is in to the next move. three.js fades between two moves, but jumps when the second is cut
 * short by a third, or when a move starts over. Here it always sets out from what was on the screen.
 */
class Change {
  private joints: Array<{ bone: THREE.Object3D; from: Pose; /** As the move alone has it. */ own: Pose; /** As it was shown. */ seen: Pose }> = [];
  private lasts = 0;
  private age = 0;
  /** `watches`: others turn these joints too after the move has, so what the move itself did has to be kept in every picture. */
  constructor(body: THREE.Object3D, id: LookId, half: Half, private watches: boolean) {
    for (const name of jointsOf(id, half)) {
      const bone = body.getObjectByName(name);
      if (bone) this.joints.push({ bone, from: poseOf(bone), own: poseOf(bone), seen: poseOf(bone) });
    }
    this.fresh = true;
  }
  /** Nothing has been kept yet. */
  private fresh: boolean;
  private get on() { return this.age < this.lasts; }

  /** Before the move is exchanged: the joints go back to how the old one left them, because the mixer counts on that. */
  leave() {
    const kept = !this.fresh && (this.on || this.watches);
    for (const j of this.joints) {
      if (!kept) { keep(j.own, j.bone); keep(j.seen, j.bone); }
      j.from.turn.copy(j.seen.turn); j.from.at.copy(j.seen.at); j.from.size.copy(j.seen.size);
      put(j.bone, j.own);
    }
    this.fresh = false;
  }

  start(lasts: number) {
    this.lasts = lasts;
    this.age = 0;
    for (const j of this.joints) { keep(j.own, j.bone); put(j.bone, j.seen); }
  }

  end() { this.age = this.lasts = 0; this.fresh = true; }

  before() { if (this.on || (this.watches && !this.fresh)) for (const j of this.joints) put(j.bone, j.own); }

  after(dt: number) {
    const was = this.on;
    if (!was && !this.watches) return;
    this.age += dt;
    const t = was ? Math.min(1, this.age / this.lasts) : 1;
    const k = t * t * (3 - 2 * t);
    for (const { bone, from, own, seen } of this.joints) {
      keep(own, bone);
      if (k < 1) {
        bone.quaternion.slerpQuaternions(from.turn, own.turn, k);
        bone.position.lerpVectors(from.at, own.at, k);
        bone.scale.lerpVectors(from.size, own.size, k);
      }
      keep(seen, bone);
    }
    this.fresh = false;
  }
}

/** A throw starts a little into its windup and is quick, because the damage is already on its way. */
const THROW_FROM = 0.05;
const THROW_SPEED = 1.15;
const spot = new THREE.Vector3();
const away = new THREE.Vector3();
const turned = new THREE.Quaternion();
const UNSEEN = new THREE.MeshBasicMaterial({ visible: false });
const CLICK_BOX = new THREE.BoxGeometry(1.7, 2.8, 1.7).translate(0, 1.4, 0);
const BIG_CLICK_BOX = new THREE.BoxGeometry(2.4, 4, 2.4).translate(0, 2, 0);

/** One body and what it is doing. */
/** Bones have nothing to draw. Those that carry nothing are passed over, until someone puts something in their hands. True if this one carries something. */
function quiet(bone: THREE.Object3D): boolean {
  let carries = false;
  for (const c of bone.children) if (!(c as THREE.Bone).isBone || quiet(c)) carries = true;
  bone.visible = carries;
  bone.add = (...all) => {
    for (let b: THREE.Object3D | null = bone; b && (b as THREE.Bone).isBone; b = b.parent) b.visible = true;
    return THREE.Object3D.prototype.add.apply(bone, all);
  };
  return carries;
}

const DOWN = new THREE.Vector3(0, -1, 0);
const along = new THREE.Vector3();
const across = new THREE.Vector3();
const whole = new THREE.Quaternion();
const hung = new THREE.Matrix4();
/** How far the cloth swings clear of a shaft that stands upright. */
const CLEAR = 0.7;

/** The cloth on a spear or a lance. Its edge moves with the shaft, and this lets the rest hang towards the ground however the shaft is held. */
class Flag {
  /** From the hand up to the body. */
  private readonly holders: THREE.Object3D[] = [];
  /** How the cloth is turned, as the body sees it, when the shaft points straight ahead. */
  private readonly rest = new THREE.Quaternion();
  /** Where the shaft points, as the hand sees it. */
  private readonly shaft = new THREE.Vector3(0, 0, 1);

  /** The bones still have to be the way the model was built, with the shaft level. */
  constructor(private bone: THREE.Object3D, body: THREE.Object3D) {
    for (let o = bone.parent; o && o !== body; o = o.parent) this.holders.push(o);
    this.held();
    this.rest.copy(whole).multiply(bone.quaternion);
    this.shaft.applyQuaternion(whole.invert());
  }

  /** Leaves in `whole` how the hand is turned. */
  private held() {
    whole.identity();
    for (const o of this.holders) whole.premultiply(o.quaternion);
  }

  hang() {
    this.held();
    along.copy(this.shaft).applyQuaternion(whole);
    const upright = Math.abs(along.y);
    along.y = 0;
    if (along.lengthSq() < 1e-4) along.set(0, 0, 1);
    along.normalize();
    // A frame of the cloth: along the shaft, up, and across it.
    const lean = CLEAR * upright ** 3;
    across.crossVectors(DOWN, along).negate();
    hung.makeRotationAxis(across, -lean);
    along.applyMatrix4(hung);
    spot.crossVectors(along, across);
    hung.makeBasis(across, spot, along);
    this.bone.quaternion.setFromRotationMatrix(hung).multiply(this.rest).premultiply(whole.invert());
  }
}

export class Troop3D {
  readonly root = new THREE.Group();
  private look: Look;
  private body: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private now: Record<Half, THREE.AnimationAction | null> = { upper: null, legs: null };
  private striking = 0;
  private casting = 0;
  private strikes = 0;
  /** A swing on its way to a blow that hasn't landed yet. */
  private swing: string | null = null;
  private upper = false;
  skin: THREE.SkinnedMesh | null = null;
  private whole: THREE.BufferGeometry | null = null;
  private enlisted = false;
  private blaze: THREE.SkinnedMesh | null = null;
  private lights = 0;
  private hard = false;
  private wild = false;
  /** How far through a pair of steps they were. */
  private pace = 0;
  private drip = new Drip();
  private shed = new Drip();
  private tears = new Drip();
  private last = new THREE.Vector3();
  private spins: Array<{ bone: THREE.Object3D; rest: THREE.Quaternion; axis: THREE.Vector3; speed: number }> = [];
  private age = 0;
  private down = false;
  private pours: [number, number] | null = null;
  private since = 0;
  private hot: HotOrb | null = null;
  readonly brawler: Brawler | null = null;
  readonly seraph: Seraph | null = null;
  private readonly pyre: Pyre | null = null;
  private readonly hollow: Hollow | null = null;
  private readonly dryad: Dryad | null = null;
  private readonly bull: Bull | null = null;
  private readonly fallen: Fallen | null = null;
  private ruin: Ruin | null = null;
  /** How they end, if that is more than a move. */
  private fate: ReturnType<typeof endingOf> = null;
  readonly extras: Extras | null = null;
  readonly ranger: Ranger | null = null;
  readonly bomber: Bomber | null = null;
  readonly paladin: Paladin | null = null;
  readonly butcher: Butcher | null = null;
  readonly captain: Captain | null = null;
  readonly shadow: Shadow | null = null;
  private readonly mist: Mist | null = null;
  readonly toil: Toil | null = null;
  readonly wolfman: Wolfman | null = null;
  readonly queen: Queen | null = null;
  readonly gunner: Gunner | null = null;
  readonly storm: Storm | null = null;
  readonly voodoo: Voodoo | null = null;
  readonly vampire: Vampire | null = null;
  /** Ended by the phantom sword: stars in their shape. */
  private stars: Evaporating | null = null;
  /** A long move to go back to after an attack, and the seconds left of it. */
  private rest: { clip: string; lasts: number; left: number } | null = null;
  /** Seconds they have stood with nothing to do. */
  private idles = 0;
  /** Seconds left to wait for the next swing. See `chains`. */
  private waits = 0;
  private strolls = false;
  /** Filling empty hands, which anything else may cut short. */
  private fills = false;
  private clash = 0;
  private whirls = false;
  /** They were on their feet in the last picture. */
  private walks = false;
  /** How many times as fast as made the ability goes that they are in the middle of. */
  private haste = 1;
  /** What their weapon leaves in the air when they attack. */
  readonly energy: Energy | null;
  private readonly hop: Hop | null;

  constructor(private id: LookId, team: Team | 'neutral', seed: number) {
    this.look = LOOKS[id];
    this.body = clone(models[id].scene);
    this.body.scale.setScalar(this.look.scale);
    const material = painted[id] ? painted[id]![team] : this.look.burns ? skins.fire : this.look.spells ? skins.wardens : skins.soldiers[team];
    this.body.traverse((o) => {
      if (o instanceof THREE.Mesh) o.material = material;
      if (o instanceof THREE.SkinnedMesh) this.skin = o;
    });
    if (this.skin) {
      castSimply(this.skin);
      const around = this.skin.geometry.boundingSphere!;
      this.skin.boundingSphere = new THREE.Sphere(around.center.clone(), around.radius * 2);
    }
    if (this.look.brawls && this.skin) this.brawler = new Brawler(this.body, this.skin, material);
    if (this.look.soars && this.skin) this.seraph = new Seraph(this.body, this.skin, material);
    if (this.look.burns && this.skin) this.pyre = new Pyre(this.body, this.skin, material);
    if (this.look.hollow && this.skin) this.hollow = new Hollow(this.body, this.skin, material);
    if (this.look.grows && this.skin) this.dryad = new Dryad(this.body, this.skin, material);
    if (this.look.snorts && this.skin) this.bull = new Bull(this.body, this.skin);
    if (this.look.blights) this.fallen = new Fallen(this.body, this.skin ?? undefined);
    if (this.look.hunts && this.skin) this.ranger = new Ranger(this.body, this.skin);
    if (this.look.bombs && this.skin) this.bomber = new Bomber(this.body, this.skin, material);
    if (this.look.prays && this.skin) this.paladin = new Paladin(this.body, this.skin, material);
    if (this.look.butchers && this.skin) this.butcher = new Butcher(this.body, this.skin, material);
    if (this.look.captains && this.skin) this.captain = new Captain(this.body, this.skin, material);
    if (this.look.mists && this.skin) this.mist = new Mist(this.body, this.skin);
    if (this.look.toils) this.toil = new Toil(this.body);
    if (this.look.shades && this.skin) this.shadow = new Shadow(this.body, this.skin);
    if (this.look.prowls && this.skin) this.wolfman = new Wolfman(this.body, this.skin, material);
    if (this.look.chills && this.skin) this.queen = new Queen(this.body, this.skin, material);
    if (this.look.hexes && this.skin) this.voodoo = new Voodoo(this.body, this.skin);
    if (this.look.drinks && this.skin) this.vampire = new Vampire(this.body, this.skin, material);
    if (this.look.storms && this.skin) this.storm = new Storm(this.body, this.skin, material);
    if (this.look.guns && this.skin) this.gunner = new Gunner(this.body, this.skin, material);
    if (this.skin) this.extras = extrasOf(id, this.body, this.skin, this);
    this.energy = Energy.of(id, this.body, () => clone(models[id].scene), (name) => HALVES.map((half) => models[id].clips.get(name)![half]));
    const box = new THREE.Mesh(this.look.spells ? BIG_CLICK_BOX : CLICK_BOX, UNSEEN);
    box.name = 'clicks';
    // As much of a target as they look.
    if (this.look.bar) box.scale.setScalar(Math.max(1, (this.look.bar[1] / (isBoss(id) ? BOSSES[id].scale : 1) - 0.4) / 3));
    this.root.add(this.body, box);
    this.body.traverse((o) => { if ((o as THREE.Bone).isBone && !(o.parent as THREE.Bone).isBone) quiet(o); });
    const cloth = this.look.bar && this.body.getObjectByName('flag');
    if (cloth) this.flag = new Flag(cloth, this.body);
    this.mixer = new THREE.AnimationMixer(this.body);
    this.hop = this.look.walks ? new Hop(this.look.scale * HERO.scale, this.look.bounds?.stands, this.look.bounds?.carries) : null;
    this.strikes = seed;
    for (const { bone: name, speed, axis } of this.look.spins ?? []) {
      const bone = this.body.getObjectByName(name);
      if (bone) this.spins.push({ bone, rest: bone.quaternion.clone(), axis: new THREE.Vector3(...axis).normalize(), speed });
    }
    const orb = this.look.throws?.hands.includes('orb') && this.body.getObjectByName('orb');
    if (orb) this.hot = new HotOrb(orb);
    this.play(this.look.stand, 0);
    this.mixer.update((seed % 10) / 10); // so a squad doesn't move as one
    this.flag?.hang();
    this.late = seed % 2 ? 1e-6 : 0; // and so half of them change their pose in each picture
    this.fallen?.move(0, false); // the flame goes to where the lantern hangs now
  }

  private items: THREE.AnimationAction | null = null;
  private readonly change = { upper: null, legs: null } as Record<Half, Change | null>;
  private play(name: string, fade: number, speed = 1, once = false, from = 0, halves: readonly Half[] = HALVES) {
    const clips = models[this.id].clips.get(name)!;
    for (const half of halves) {
      const next = this.mixer.clipAction(clips[half]);
      const old = this.now[half];
      if (next === old && !once) continue;
      // Arms that join legs already on their way swing in step with them, and the other way around.
      const other = this.now[half === 'upper' ? 'legs' : 'upper'];
      const along = !once && other?.getClip() === clips[half === 'upper' ? 'legs' : 'upper'] && other.loop === THREE.LoopRepeat ? other : null;
      const fades = !!old && fade > 0;
      if (fades || !this.look.bar) this.change[half] ??= new Change(this.body, this.id, half, !this.look.bar);
      const change = this.change[half];
      if (fades) change!.leave();
      next.reset().setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = once;
      next.timeScale = along?.timeScale ?? speed;
      next.time = along?.time ?? from;
      next.play();
      if (old !== next) old?.stop();
      if (fades) change!.start(fade);
      else change?.end();
      this.now[half] = next;
    }
    const { items } = models[this.id].clips.get(name)!;
    if (!items || !halves.includes('upper')) return;
    // An item never fades: it is in the hand for exactly as long as the move that uses it goes on.
    this.items?.stop();
    this.items = this.mixer.clipAction(items).reset().setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    this.items.clampWhenFinished = once;
    this.items.play();
  }

  /** A blow will land in `left` seconds. Call after each game step, so the swing starts in time to meet it. */
  prepare(left: number, moving: boolean) {
    if (RULES.swings && this.id in WARDENS) return this.begin(left);
    const { throws } = this.look;
    const strikes = this.strikesWith;
    // An orb is white hot by the time it lets go, and black again before the next attack.
    if (throws && this.casting <= 0 && left < 0.16) this.hot?.cast(left + (throws.leaves - THROW_FROM) / THROW_SPEED + 0.06, false, 0.5);
    const next = this.bomber?.next() ?? this.gunner?.next() ?? strikes[(this.strikes + 1) % strikes.length];
    const meets = MEETS[next];
    // The last blow is seen to land before the next swing begins.
    if (!meets || this.swing || this.casting > 0 || (this.striking > FOLLOW - 0.12 && !this.fills) || left > meets / SWING_SPEED) return;
    this.strikes++;
    this.swing = next;
    this.fills = false;
    // The legs of someone still walking up join in when they get there. See move().
    this.upper = moving;
    this.play(next, this.waits > 0 ? 0.2 : 0.1, SWING_SPEED, true, Math.max(0, meets - left * SWING_SPEED), moving ? ['upper'] : HALVES);
    this.striking = left + FOLLOW;
  }

  /** An attack that nothing will stop has begun: the whole of its way to the blow takes `left` seconds. */
  private begin(left: number) {
    if (this.swing || this.casting > 0) return;
    const { throws } = this.look;
    const strikes = this.strikesWith;
    const next = this.bomber?.next() ?? this.gunner?.next() ?? strikes[(this.strikes + 1) % strikes.length];
    const meets = MEETS[next] ?? throws?.leaves ?? 0.3;
    this.strikes++;
    this.swing = next;
    // A long way up is cut short rather than rushed.
    const speed = Math.min(2, meets / Math.max(0.05, left));
    this.strolls = this.fills = this.upper = false;
    this.striking = left + FOLLOW;
    this.waits = 0;
    if (throws) this.hot?.cast(left + 0.06, false, 0.5);
    this.play(next, 0.1, speed, true, Math.max(0, meets - left * speed));
    this.energy?.begin(next, meets);
  }

  /** The blow has just landed. Without a swing already on its way, start close to where it meets. `ranged` tells an attack from afar from a spell's hit. */
  strike(ranged: boolean) {
    if (this.casting > 0) return; // a spell's own hits don't cut its move short
    const { throws } = this.look;
    const strikes = this.strikesWith;
    if ((throws || this.bomber || this.gunner) && !ranged) return;
    const swing = this.swing;
    this.swing = null;
    this.fills = false;
    if (this.look.chains) this.waits = CHAIN;
    this.striking = FOLLOW;
    // The first barrel is empty by now, or both of them, and then he reloads, walking or not.
    const fired = this.gunner && (this.gunner.spent ? 'Shot_A' : 'Shot_B');
    if (fired === 'Shot_B') { this.striking = RELOADS; this.fills = this.strolls = true; }
    // It has left them, so the legs may go.
    if (RULES.swings && swing && this.id in WARDENS) {
      this.strolls = shoots(this.id as WardenId);
      return;
    }
    if (swing && Math.abs(this.now.upper!.time - MEETS[swing]) < 0.2) return;
    if (!swing) this.strikes++;
    const next = this.bomber?.next() ?? fired ?? strikes[this.strikes % strikes.length];
    const from = next in MEETS ? MEETS[next] - 0.1 : 0.2;
    const tossed = throws && !(next in MEETS);
    this.play(next, 0.08, tossed ? THROW_SPEED : SWING_SPEED, true, tossed ? THROW_FROM : from, throws ? ['upper'] : HALVES);
    this.upper = !!throws;
  }

  /** The hand that throws the fireball of the last strike, and how long until it lets go. Null for those who don't throw any. */
  throwing(): { hand: Holder; wait: number; ramp: Ramp } | null {
    const { throws } = this.look;
    if (!throws) return null;
    return { ramp: throws.ramp ?? 'fire', hand: throws.hands[this.strikes % throws.hands.length], wait: this.casting > 0 || this.look.strikes[0] in MEETS || (RULES.swings && this.id in WARDENS) ? 0 : (throws.leaves - THROW_FROM) / THROW_SPEED };
  }

  /** How far above the ground they stand. */
  get high() { return this.look.floats?.high ?? this.look.tall ?? 0; }

  /** Seconds they can be seen after they fall. */
  get lies() { return this.fate?.lies ?? this.look.lies ?? FALL_SECONDS; }

  /** How far they have flown up from there. */
  get lift() { return (this.seraph?.lift ?? this.bomber?.lift ?? this.vampire?.lift ?? 0) * this.look.scale * HERO.scale; }

  /** The effect that sets this one ablaze. */
  get burns() { return this.look.burns; }

  /** Where the orb of someone who has one is on the board right now. */
  orb(): THREE.Vector3 | null { return this.look.throws?.hands.includes('orb') ? this.hand('orb') : null; }

  /** Where a hand, or the orb, is on the board right now. */
  hand(side: Holder, out = new THREE.Vector3()): THREE.Vector3 {
    if (side === 'lantern' && this.fallen) return this.fallen.flame(out);
    const bone = this.body.getObjectByName(side === 'orb' || side === 'bloom' || side === 'lantern' ? side : `handslot${side}`);
    return bone ? bone.getWorldPosition(out) : this.root.getWorldPosition(out);
  }

  /** The move they strike with, while they do. */
  get blow(): string { return this.now.upper!.getClip().name.replace(/ upper$/, ''); }

  /** How wide their health bar is, and how high it hangs. For soldiers and bosses. */
  get bar(): [number, number] { return this.look.bar ?? [1.5, 3.4]; }

  /** Where what they shoot or shed comes from, in the pose they are in. Null for those who fight up close. */
  muzzle(out = new THREE.Vector3()): THREE.Vector3 | null {
    const { muzzle } = this.look;
    if (!muzzle || !this.skin) return null;
    const { bones, boneInverses } = this.skin.skeleton;
    const i = bones.findIndex((b) => b.name === muzzle[0]);
    if (i < 0) return null;
    bones[i].updateWorldMatrix(true, false);
    return out.set(muzzle[1], muzzle[2], muzzle[3]).applyMatrix4(this.skin.bindMatrix).applyMatrix4(boneInverses[i]).applyMatrix4(bones[i].matrixWorld);
  }

  /** The drummer strikes the drum, unless there is something else to do. */
  drum() {
    if (this.striking > 0 || this.swing || this.down) return;
    this.play(this.look.strikes[0], 0.12, 1.3, true, 0.15, ['upper']);
    this.striking = 0.7;
    this.upper = this.fills = true;
  }

  /** Between the shoulders, where wings would grow. */
  back(out = new THREE.Vector3()): THREE.Vector3 { return (this.body.getObjectByName('chest') ?? this.root).getWorldPosition(out); }

  /** `to` is what or where it is meant for. */
  cast(slot: Slot, to: THREE.Vector3 | null = null) {
    const m = this.look.spells?.[slot];
    if (!m) return;
    this.swing = null;
    this.waits = this.idles = 0;
    const a = wardenOf(this.id as WardenId).abilities[slot];
    const hurry = (m.hurries ? m.hurries / a.takes : 1) * (a.haste ?? 1);
    // Someone on the move goes on walking, and only the upper body does it.
    const strides = this.walks && RULES.standStill && a.kind === 'instant';
    this.play((slot === 'e' && this.ranger?.step(to)) || m.clip, this.look.eases ?? 0.12, (m.speed ?? 1.3) * hurry, !m.loop, m.from, m.upper || strides ? ['upper'] : HALVES);
    this.casting = a.takes;
    this.haste = a.haste ?? 1;
    this.striking = m.lasts ? m.lasts / hurry : this.casting;
    this.whirls = !!m.loop;
    this.upper = !!m.upper || strides;
    this.strolls = !!m.strolls || (RULES.standStill && (a.kind === 'instant' || !!a.frees));
    this.fills = !!m.yields;
    // A short move in between doesn't end a long one.
    if (m.yields && !(this.rest && this.rest.left > m.lasts!)) this.rest = { clip: m.clip, lasts: m.lasts!, left: m.lasts! };
    this.lights = m.lights ?? 0;
    this.pours = m.pours ?? null;
    this.clash = m.meets ?? 0;
    if (m.heats) this.hot?.cast(m.heats, m.wraps);
    this.since = 0;
    if (slot === this.look.hardens?.spell) this.harden(true);
    this.seraph?.cast(slot);
    this.pyre?.cast();
    this.hollow?.cast(slot);
    this.dryad?.cast(slot);
    this.bull?.cast(slot);
    this.fallen?.cast(slot, to);
    this.ranger?.cast(slot, to);
    this.bomber?.cast(slot);
    this.paladin?.cast(slot);
    this.butcher?.cast(slot);
    this.extras?.cast(slot);
    this.captain?.cast();
    this.shadow?.cast();
    this.wolfman?.cast(slot);
    this.queen?.cast(slot);
    this.gunner?.cast(slot);
    this.storm?.cast(slot);
  }

  private harden(on: boolean) {
    if (this.hard === on || !this.skin) return;
    this.hard = on;
    const next = on ? painted[this.id]?.stone ?? skins.stone : this.captain?.paint ?? this.wolfman?.paint ?? this.queen?.paint ?? this.storm?.paint ?? painted[this.id]?.good ?? skins.wardens;
    // While they are hidden the board keeps their own paint in userData.
    const kept = this.skin.userData.paint;
    if (!kept || this.skin.material === kept) this.skin.material = next;
    if (kept) this.skin.userData.paint = next;
  }

  /** How they strike right now. */
  private get strikesWith() { return this.wild ? this.look.wild!.strikes : this.look.strikes; }

  /** Call each frame: what hardened softens again when the effect is gone, and what is wild calms down. */
  soften(fx: Partial<Record<FxKind, unknown>>) {
    const stone = !!this.look.hardens && (this.look.hardens.while in fx || 'plate' in fx);
    if (this.hard && !stone) this.harden(false);
    this.wild = !!this.look.wild?.while.every((k) => k in fx);
    if (this.wolfman) this.wolfman.wild = this.wild;
    if (this.energy) this.energy.wild = this.wild;
  }

  fall() {
    this.putOut();
    this.down = true;
    this.hot?.cast(0);
    this.clash = 0;
    if (this.brawler) this.brawler.raging = this.brawler.bleeding = false;
    this.swing = null;
    this.rest = null;
    this.fate = endingOf(this.id);
    if (this.fate?.act && this.skin) {
      this.ruin ??= new Ruin(this.body, this.skin, (this.skin.userData.paint as THREE.Material | undefined) ?? (this.skin.material as THREE.Material));
      this.ruin.start(this.fate.act);
    }
    const falls = this.fate?.clip ?? this.look.falls;
    this.play(falls ?? FALL, this.fate?.clip === 'Prowl' ? 0.2 : 0.1, falls ? this.fate?.speed ?? 1 : 1.2, true);
    this.striking = this.casting = this.lies;
    this.upper = false;
  }

  /** Instead of falling, they turn into stars where they are. Call it once they have fallen. */
  evaporate() {
    if (!this.skin || !this.down || this.stars) return;
    this.ruin?.calm();
    this.skin.visible = true;
    this.stars = new Evaporating(this.root, this.skin, 8.5 + this.high);
    this.body.visible = false;
  }

  /** Back on their feet at once. */
  rise() {
    this.stars?.dispose();
    this.stars = null;
    this.body.visible = true;
    this.mixer.stopAllAction();
    this.now = { upper: null, legs: null };
    this.down = false;
    this.hot?.douse();
    this.brawler?.calm();
    this.seraph?.calm();
    this.pyre?.calm();
    this.hollow?.calm();
    this.dryad?.calm();
    this.bull?.calm();
    this.fallen?.calm();
    this.ruin?.calm();
    this.ranger?.calm();
    this.bomber?.calm();
    this.paladin?.calm();
    this.butcher?.calm();
    this.captain?.calm();
    this.shadow?.calm();
    this.wolfman?.calm();
    this.queen?.calm();
    this.gunner?.calm();
    this.storm?.calm();
    this.voodoo?.calm();
    this.vampire?.calm();
    this.energy?.calm();
    this.extras?.calm();
    this.fate = null;
    this.rest = null;
    this.pours = null;
    this.swing = null;
    this.striking = this.casting = this.waits = this.idles = 0;
    this.play(this.look.stand, 0);
  }

  move(dt: number, moving: boolean, speed = 0) {
    if (this.stars) return this.stars.move(dt);
    this.walks = moving;
    if (this.casting <= 0 || this.down) this.haste = 1;
    // What goes along with a move keeps up with it.
    const quick = dt * this.haste;
    this.striking -= dt;
    this.casting -= dt;
    this.waits = moving ? 0 : this.waits - dt;
    if (this.striking <= 0) this.swing = null; // the blow never came
    if (this.swing && this.upper && !moving) {
      this.upper = false;
      this.play(this.swing, 0.1, SWING_SPEED, true, this.now.upper!.time, ['legs']);
    }
    if (this.strolls && moving && (this.casting > 0 || this.fills || this.striking > 0.25)) this.upper = true;
    if (this.bomber?.needs && !this.down && this.striking <= 0 && this.casting <= 0) {
      this.play(this.bomber.needs, 0.15, 1, true, 0, ['upper']);
      this.striking = this.bomber.needs === 'Stuff' ? 1.5 : 1;
      this.upper = this.fills = true;
    }
    if (this.butcher?.hauls) {
      this.butcher.hauls = false;
      if (this.casting <= 0.2 && !this.swing && !this.down && !this.fills) { this.play('Haul', 0.08, 1, true); this.striking = 0.95; this.upper = false; }
    }
    if (this.rest && (this.rest.left -= dt) < 0.5) this.rest = null;
    if (this.rest && !this.down && this.casting <= 0 && this.striking <= 0 && !this.swing) {
      this.play(this.rest.clip, 0.25, 1, true, this.rest.lasts - this.rest.left, moving ? ['upper'] : HALVES);
      this.striking = this.rest.left;
      this.fills = this.strolls = true;
      this.upper = moving;
    }
    if (this.wolfman?.lands) {
      // He hit someone before the end of the leap: on to the landing.
      this.wolfman.lands = false;
      const leap = this.now.upper!;
      if (leap.getClip().name.startsWith('Pounce') && leap.time < 0.45) this.play('Pounce', 0.1, leap.timeScale, true, 0.45);
    }
    if (this.brawler) this.brawler.whirls = this.whirls && this.casting > 0;
    // Walking off cuts a swing short, but standing still lets it finish.
    const last = this.now.upper!;
    const met = MEETS[last.getClip().name.replace(/ upper$/, '')];
    if (this.look.chains && !this.swing && met && last.time > met + RESTS) for (const half of HALVES) this.now[half]!.timeScale = EASES;
    const free = this.casting <= 0 && this.waits <= 0 && this.striking <= (moving && !this.fills ? 0.25 : 0);
    if (free) this.fills = false;
    this.idles = free && !moving ? this.idles + dt : 0;
    const { floats, walks, strides } = this.look;
    const lingers = this.extras?.lingers ?? this.look.lingers;
    const bored = !!lingers && this.idles > lingers.after;
    const task = this.toil?.task;
    const stand = task ? task[0] : bored ? lingers.clip : this.wild ? this.look.wild!.stand : this.look.stand;
    const own = floats?.clip ?? walks ?? strides?.clip ?? this.toil?.run;
    const wants = this.extras?.wants;
    if (wants && free && !this.down) {
      this.extras!.wants = null;
      this.idles = 0;
      if (!moving) { this.play(wants.clip, 0.12, 1, true); this.striking = wants.lasts; this.upper = false; this.fills = true; }
    } else if (free || this.upper) this.play(moving ? own ?? RUN : stand, floats || walks ? 0.25 : bored ? 0.6 : 0.15, this.toil ? (moving ? HURRY : task?.[1] ?? 1) : moving && !own ? 1.3 : 1, false, 0, free ? HALVES : ['legs']);
    if (strides && moving) {
      const pace = speed / (strides.speed * this.look.scale * HERO.scale * this.size);
      for (const half of HALVES) if (this.now[half]?.getClip().name === `${strides.clip} ${half}`) this.now[half]!.timeScale = Math.min(1.8, Math.max(0.5, pace));
    }
    if (this.items) { this.items.time = this.now.upper!.time; this.items.timeScale = this.now.upper!.timeScale; }
    this.pose(dt);
    this.extras?.move(dt, { down: this.down, moving, idles: this.idles, clip: this.now.upper!.getClip().name.replace(/ upper$/, ''), time: this.now.upper!.time, pace: moving ? this.striding() : null });
    if (this.butcher) this.butcher.gapes = this.down && this.fate?.act ? this.ruin!.gapes : null;
    this.hot?.move(quick);
    this.energy?.move(dt, !this.down && this.casting <= 0 && this.striking > 0 ? last.time : null);
    this.brawler?.move(quick, this.down);
    this.seraph?.move(quick, moving, this.down);
    this.pyre?.move(quick, this.down);
    this.hollow?.move(quick, this.down, moving);
    this.dryad?.move(quick, this.down);
    this.bull?.move(quick, this.down, moving);
    this.fallen?.move(quick, this.down, this.striding());
    this.ranger?.move(quick, this.down, moving);
    if (this.down) this.ruin?.move(dt);
    this.bomber?.move(quick, this.down, this.now.upper!.getClip().name, this.now.upper!.time);
    this.paladin?.move(quick, this.down, this.now.upper!.getClip().name);
    this.butcher?.move(quick, this.down);
    this.wolfman?.move(quick, this.down);
    this.gunner?.move(quick, this.down, this.now.upper!.getClip().name, this.now.upper!.time);
    this.voodoo?.move(quick, this.down, this.now.upper!.getClip().name, this.now.upper!.time);
    this.vampire?.move(quick, this.down, this.now.upper!.getClip().name, this.now.upper!.time);
    this.storm?.move(quick, this.down, this.now.upper!.getClip().name, this.now.upper!.time);
    this.queen?.move(quick, this.down, this.now.upper!.getClip().name, this.now.upper!.time);
    this.mist?.move(dt, this.down, moving);
    if (this.captain) this.captain.down = this.down;
    if (this.shadow) { this.shadow.down = this.down; this.shadow.move(dt, moving ? this.striding() : null); }
    if (!this.down) this.age += dt;
    else if (this.hollow) this.age += dt * 14; // the rings race as the orb pulls
    for (const { bone, rest, axis, speed } of this.spins) bone.quaternion.copy(rest).multiply(turned.setFromAxisAngle(axis, this.age * speed));
  }

  /** Time that has passed since the limbs of a small soldier were last moved. */
  private late = 0;
  private flag: Flag | null = null;
  private small = false;
  /** Bends the body. Soldiers who are small on screen only change their pose in every other picture, as long as that is still often enough to look smooth, or there are so many that nobody can tell. */
  private pose(dt: number) {
    this.late += dt;
    const waits = this.small && this.late === dt && dt < (crowd.count > CROWDED ? 1 / 45 : 1 / 90);
    if (this.look.bar) for (const b of this.skin?.skeleton.bones ?? []) b.matrixAutoUpdate = !waits;
    if (waits) return;
    for (const half of HALVES) this.change[half]?.before();
    this.mixer.update(this.late);
    for (const half of HALVES) this.change[half]?.after(this.late);
    this.late = 0;
    this.flag?.hang();
  }

  /** How far through a pair of steps of their own run they are, from 0 to 1. */
  private striding(): number | null {
    const legs = this.now.legs;
    return legs?.getClip().name === `${this.look.strides?.clip} legs` ? (legs.time / legs.getClip().duration) % 1 : null;
  }

  /** Where to draw someone who hops from step to step, from where they are. Call after move(). */
  hops(dt: number, x: number, z: number, vx: number, vz: number, moving: boolean) {
    if (!this.hop) return null;
    const [legs, walk] = [this.now.legs, `${this.look.walks} legs`];
    const lasts = legs?.getClip().duration ?? 1;
    this.hop.move(dt, x, z, vx, vz, moving && !this.down && legs?.getClip().name === walk ? paceOf(legs.time, lasts) : null, lasts);
    return this.hop.off;
  }

  /** The flames of someone made of fire, and the sparks of an orb. Call each frame they are in the picture. */
  burn(dt: number, fire: Fire, blood: Blood, prints: Footprints, fx: Partial<Record<FxKind, unknown>>, moving: boolean) {
    if (this.stars) return;
    const { burns, floats, throws, walks, bounds } = this.look;
    if (this.brawler) this.brawl(dt, fire, blood, fx, moving);
    if (this.butcher) { this.butcher.drops(dt, blood, 'tough' in fx && 'regen' in fx); this.butcher.tread(fire, moving); }
    this.captain?.tread(moving && !this.down ? this.striding() : null, (at) => { for (let i = 0; i < 4; i++) fire.toss(at.x + jitter(0.4), 0.35, at.z + jitter(0.4), jitter(1.6), 0.7, jitter(1.6), { size: 0.28, life: 0.4, ramp: 'dust', lift: 0.8 }); });
    if (floats && !floats.clean) this.trail(dt, fire, moving);
    this.pour(dt, fire);
    if (throws?.hands.includes('bloom')) this.pollen(dt, fire);
    if (walks && !bounds) this.tiptoe(walks, prints);
    if (!burns) return;
    this.lights -= dt * this.haste;
    const ablaze = burns in fx && this.lights <= 0;
    if (ablaze && !this.blaze && this.skin) {
      this.blaze = blazeAround(this.skin);
      fire.burst(this.root.getWorldPosition(spot), 4, 46, 9, { size: 0.62, life: 0.6 });
    } else if (!ablaze && this.blaze) this.putOut();
    this.root.getWorldPosition(spot);
    for (let n = this.drip.take(ablaze ? 75 : 20, dt); n > 0; n--) {
      const [a, y] = [Math.random() * Math.PI * 2, 1 + Math.random() * 6];
      const out = ablaze ? 1.9 : 0.9;
      fire.toss(spot.x + Math.cos(a) * out, y, spot.z + Math.sin(a) * out, jitter(0.6), 2.5, jitter(0.6), { size: ablaze ? 0.5 : 0.26, life: ablaze ? 0.7 : 0.55 });
    }
  }

  private brawl(dt: number, fire: Fire, blood: Blood, fx: Partial<Record<FxKind, unknown>>, moving: boolean) {
    const b = this.brawler!;
    b.raging = 'rage' in fx && 'immune' in fx;
    if (this.clash > 0) {
      this.clash -= dt;
      if (this.clash <= 0) {
        const [r, l] = b.heads();
        const at = r.lerp(l, 0.5);
        fire.burst(at, at.y, 34, 13, { size: 0.32, life: 0.35, ramp: 'sun', lift: -14 });
        b.splash(blood);
      }
    }
    b.bleeding = 'frenzy' in fx && this.clash <= 0;
    b.drip(dt, blood, moving);
  }

  /** How big they stand compared to usual. */
  get size() { return this.brawler?.size ?? this.wolfman?.size ?? 1; }

  /** How much of their health is left, 0 to 1. It shows on Grusk from 70% down, and most of all below 20%. */
  worn(left: number) { if (this.brawler) this.brawler.hurt = THREE.MathUtils.clamp((0.7 - left) / 0.5, 0, 1); }

  /** How far the cooldown of a thrown axe has come. It is in the hand until the windup is over, and a new one begins small. */
  regrow(left: number, whole: number, windup: number) {
    if (!this.brawler) return;
    const age = whole - left;
    this.brawler.axe = left <= 0 || (age < windup && this.brawler.axe === 1) ? 1 : 0.08 + 0.92 * Math.max(0, (age - windup) / (whole - windup));
  }

  /** Sparks that burst from the orb and circle it on their way out. */
  private pour(dt: number, fire: Fire) {
    const orb = this.orb();
    if (!orb) return;
    this.since += dt * this.haste;
    const on = this.pours && this.casting > 0 && this.since > this.pours[0] && this.since < this.pours[1];
    for (let n = this.drip.take(on ? 170 : 7, dt); n > 0; n--) {
      const [a, up] = [Math.random() * Math.PI * 2, jitter(1)];
      const [x, z, out] = [Math.cos(a), Math.sin(a), on ? 0.9 : 0.55];
      const v = on ? 3.4 : 0.4;
      fire.toss(orb.x + x * out, orb.y + up * out, orb.z + z * out, x * v - z * v * 0.8, up * v + (on ? 1 : 0), z * v + x * v * 0.8, { size: on ? 0.36 : 0.16, life: on ? 0.75 : 0.6, ramp: 'void', lift: on ? 1.5 : 0.4 });
    }
  }

  /** Petals that drift off the dandelion, and fly off it all around while it is held up or swept along the ground. */
  private pollen(dt: number, fire: Fire) {
    this.since += dt * this.haste;
    const on = this.pours && this.casting > 0 && this.since > this.pours[0] && this.since < this.pours[1];
    const at = this.hand('bloom', spot);
    for (let n = this.drip.take(on ? 130 : 5, dt); n > 0; n--) {
      const [a, up] = [Math.random() * Math.PI * 2, jitter(1)];
      const [x, z] = [Math.cos(a), Math.sin(a)];
      const v = on ? 3.2 : 0.5;
      fire.toss(at.x + x * 0.9, at.y + up * 0.9, at.z + z * 0.9, x * v - z * v * 0.6, on ? up * 1.5 + 0.6 : 0.3, z * v + x * v * 0.6, { size: on ? 0.22 : 0.15, life: on ? 1 : 1.3, ramp: 'petal', lift: on ? -3 : -1 });
    }
  }

  /** A glowing footprint each time her toes touch the ground. */
  private tiptoe(walk: string, prints: Footprints) {
    const legs = this.now.legs;
    if (legs?.getClip().name !== `${walk} legs`) { this.pace = 1; return; }
    const pace = paceOf(legs.time, legs.getClip().duration);
    // She also kicks off from a print when she starts to walk.
    const foot = pace < this.pace ? 'footl' : this.pace < 0.5 && pace >= 0.5 ? 'footr' : null;
    this.pace = pace;
    // She turns about her middle, so round a corner the toes are carried aside a little while they stand.
    const stands = foot ?? (pace % 0.5 < 0.12 ? (pace < 0.5 ? 'footl' : 'footr') : null);
    const bone = stands && this.body.getObjectByName(stands);
    if (!bone) return;
    bone.localToWorld(spot.copy(TOES));
    if (foot) prints.step(spot.x, spot.z, this.root.rotation.y);
    else prints.follow(spot.x, spot.z);
  }

  /** Flames that come off the feet, stay where they are shed and fade, so moving draws them out into a trail. */
  private trail(dt: number, fire: Fire, moving: boolean) {
    const ramp = this.look.floats!.ramp ?? 'fire';
    this.root.getWorldPosition(spot);
    const [vx, vz] = dt > 0 ? [(spot.x - this.last.x) / dt, (spot.z - this.last.z) / dt] : [0, 0];
    this.last.copy(spot);
    // A thin streak from the corner of each eye. It is carried along for part of the way, so it stays short.
    const head = this.look.burns && moving && Math.hypot(vx, vz) < 40 ? this.body.getObjectByName('head') : null;
    for (let n = head ? this.tears.take(110, dt) : 0; n > 0; n--) {
      const [side, ago] = [n % 2 ? 1 : -1, Math.random() * dt * 0.35];
      // Outward as well as back, to clear the hair and horns.
      head!.localToWorld(away.set(0.6 * side, 0.16, 0.08));
      head!.localToWorld(spot.set(0.07 * side, 0.16, 0.08));
      away.sub(spot).multiplyScalar(1.2);
      fire.toss(spot.x - vx * ago, spot.y, spot.z - vz * ago, vx * 0.65 + away.x + jitter(0.15), 0.3, vz * 0.65 + away.z + jitter(0.15), { size: 0.2, life: 0.45, lift: 0.5 });
    }
    // Under a gown the sparks come from all along the hem.
    const wide = ramp === 'fire' ? 0.28 : 0.85;
    for (let n = this.shed.take(moving ? 95 : 26, dt); n > 0; n--) {
      const foot = this.body.getObjectByName(n % 2 ? 'footl' : 'footr');
      if (!foot) return;
      foot.getWorldPosition(spot);
      fire.toss(spot.x + jitter(wide), Math.max(0.3, spot.y - 0.5 + jitter(0.3)), spot.z + jitter(wide), jitter(0.5), moving ? 0.3 : -1.2, jitter(0.5),
        { size: moving ? 0.46 : 0.3, life: moving ? 0.75 : 0.4, lift: moving ? 1.2 : 0, ramp });
    }
  }

  private putOut() {
    this.blaze?.removeFromParent();
    this.blaze = null;
  }

  /** Fewer triangles for one that is small on screen, only while the picture is drawn. A body that comes apart keeps its own shape. */
  simplify(level: 0 | 1 | 2) {
    this.small = !!this.look.bar && level > 0;
    const { detail } = models[this.id];
    if (!this.skin || !detail?.has(this.skin.geometry)) return;
    this.whole = this.skin.geometry;
    this.skin.geometry = detail.level(level);
  }
  /** Lets an army draw a foot soldier, if they look like all the others. */
  enlist(army: Army) {
    if (this.look.spells || !this.skin?.visible || !this.whole || !Object.values(painted[this.id] ?? skins.soldiers).includes(this.skin.material as THREE.Material)) return;
    army.add(this.skin);
    this.skin.visible = false;
    this.enlisted = true;
  }
  restore() {
    if (this.enlisted) this.skin!.visible = true;
    this.enlisted = false;
    if (this.whole) this.skin!.geometry = this.whole;
    this.whole = null;
  }

  dispose() {
    this.hot?.dispose();
    this.brawler?.dispose();
    this.seraph?.dispose();
    this.pyre?.dispose();
    this.hollow?.dispose();
    this.dryad?.dispose();
    this.bull?.dispose();
    this.fallen?.dispose();
    this.ranger?.dispose();
    this.bomber?.dispose();
    this.paladin?.dispose();
    this.butcher?.dispose();
    this.wolfman?.dispose();
    this.queen?.dispose();
    this.gunner?.dispose();
    this.storm?.dispose();
    this.voodoo?.dispose();
    this.vampire?.dispose();
    this.energy?.dispose();
    this.captain?.dispose();
    this.mist?.dispose();
    this.ruin?.dispose();
    this.extras?.dispose();
    this.stars?.dispose();
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.body);
    this.body.traverse((o) => { if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose(); });
  }
}

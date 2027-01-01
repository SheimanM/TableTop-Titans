// The twenty wardens: what each is made of and what their four abilities do.
// Everything here is plain data. spells.ts turns it into rules, so a new warden needs no new code.
// Lists hold one number per rank.

import type { DamageKind, Might } from './scaling';

export type Slot = 'q' | 'w' | 'e' | 'r';
export const SLOTS: readonly Slot[] = ['q', 'w', 'e', 'r'];
export const SPELL_RANKS = 4;
/** Warden level needed for each rank of the ultimate. */
export const ULTIMATE_LEVELS = [5, 8, 11, 14];

/** Effects that last a while. They work on anyone, not only wardens. */
export const FX = [
  'stun', 'root', 'silence', 'slow', 'weak', 'burn', 'doom', // harmful
  'speed', 'rage', 'frenzy', 'tough', 'shield', 'regen', 'leech', 'hidden', 'immune', // helpful
  'blight', 'tie', 'thawed', 'marked', 'ember', 'rime', 'gale', 'plate', 'honed', // from ideas.ts
  'primed', 'flame', 'edge', // more attack damage, more for each attack, and more for the next hit
  'charged', 'bark', 'wind', 'heavy', // from items: more for the next attack, armor, healing and slower attacks
  'life', // summoned creatures: how long they stay
] as const;
export type FxKind = (typeof FX)[number];
export type Ranks = readonly [number, number, number, number];

/** Shares of a warden's bonus attack damage and of their ability power. scaling.ts has them all. */
export interface Scale { ad?: number; ap?: number }
/** What happens to an enemy. */
export interface Hit {
  damage?: Ranks;
  /** On top of `damage`. */
  scale?: Scale;
  /** The kind of damage, burning included. */
  deals?: DamageKind;
  /** Share of the target's full health, on top. */
  share?: number;
  /** Share of the health the target is missing, on top. */
  missing?: Ranks;
  /** Kills outright below this share of health. */
  below?: number;
  stun?: Ranks;
  root?: Ranks;
  silence?: Ranks;
  slow?: { by: number; seconds: number };
  /** The target takes this share more damage. */
  weak?: { by: number; seconds: number };
  /** Damage each second. */
  burn?: { each: Ranks; seconds: number; scale?: Scale };
  /** The damage comes this many seconds later, as a bolt out of a cloud that follows them until then. */
  dooms?: number;
  /** Units of distance away from the caster, or towards them when negative. */
  push?: number;
  /** Share of the damage that heals the caster. */
  drain?: number;
  /** They heal this share less. */
  blight?: { by: number; seconds: number };
  /** Times the damage right beside the caster, and at the end of the shape's reach. */
  falloff?: { near: number; far: number; over: number };
  /** The same, for how far a shot has flown. */
  grows?: { near: number; far: number; over: number };
  /** Chains them to the nearest other enemy, and each feels a share of what hurts the other. */
  tie?: { share: number; seconds: number; reach: number };
  /** Only those the caster has set on fire are stunned. */
  kindled?: boolean;
  /** Seconds a warden stays marked. */
  marks?: number;
  /** Meeting a warden with the caster's mark makes this ability ready again. */
  collects?: Slot;
}
/** What happens to the caster or a friend. Everything but the heal lasts `seconds`. */
export interface Boost {
  seconds: number;
  /** Instead of `seconds`, when it lasts longer with each rank. */
  lasts?: Ranks;
  /** Bonus attack damage, which makes abilities stronger just as that of items does. */
  might?: Ranks;
  /** Damage on top of every attack. */
  each?: Ranks;
  /** Damage on top of the next attack or ability, for the first enemy it hits. That has to be within so many seconds. */
  next?: { damage: Ranks; seconds: number };
  heal?: Ranks;
  shield?: Ranks;
  regen?: Ranks;
  speed?: number;
  rage?: number;
  frenzy?: number;
  tough?: number;
  leech?: number;
  hidden?: boolean;
  /** Can't be stunned, held, slowed, silenced or moved. */
  immune?: boolean;
  /** Whoever strikes the shield from close by is rooted for so many seconds. */
  rime?: Ranks;
  /** Armor without a time limit. It takes damage before health, and more of it can be put on, up to `most` times this. */
  plate?: { each: Ranks; most: number };
  /** Enemy shots this close are blown away. */
  gale?: number;
}
export type Shape =
  | { kind: 'arc'; range: number; arc: number }
  | { kind: 'line'; range: number; width: number }
  /** Flies until it meets someone, or through everyone with `pierce`. With `wardens` it passes over everyone else. It ends at the edge of the map.
   * With `fan` it is several at once, spread over an angle, and each does the damage on its own. */
  | { kind: 'shot'; range: number; width: number; speed: number; pierce?: boolean; wardens?: boolean; fan?: { count: number; arc: number } }
  /** Lands on a chosen place after a moment. */
  | { kind: 'area'; range: number; radius: number; delay: number }
  /** Around the caster. With a dash or blink, where they come to rest, or where they left with `start`. */
  | { kind: 'nova'; radius: number; start?: boolean }
  /** One enemy under the pointer. `jumps` others nearby are struck too. With `speed` it flies after the first and then on to each of the others, once the windup is over. */
  | { kind: 'one'; range: number; jumps?: number; speed?: number };
export type PetKind = 'wolf' | 'carnation';
/**
 * regular: strikes, throws, jumps or calls. The caster stands still until it is done, or until its `frees`.
 * instant: the caster can walk while using it, and only the upper body does the move.
 * channeled: goes on for as long as the caster keeps at it.
 * buff: helps the caster or friends, and then lasts by itself while they do other things.
 * debuff: mostly there for the harm that lasts, such as a stun, a slow or cursed ground.
 */
export type AbilityKind = 'regular' | 'instant' | 'channeled' | 'buff' | 'debuff';
export interface Ability {
  name: string;
  kind: AbilityKind;
  /** Seconds the caster is busy with it. Nothing cuts that short but death, and no other ability can start meanwhile. For a channeled one it is the whole duration. */
  takes: number;
  about: string;
  color: number;
  /** At the first rank. See manaOf(). */
  mana: number;
  /** So much less mana for each rank after the first. */
  cheaper?: number;
  cooldown: Ranks;
  /** Seconds the caster stands still before an `arc`, `line` or `nova` strikes, a `shot` leaves or a dash that ends in a `nova` sets off. */
  windup?: number;
  /** Drawn in a way of its own, instead of the usual look of its shape. */
  look?: 'blood' | 'pool' | 'bat' | 'feast' | 'breath' | 'sun' | 'blaze' | 'crescent' | 'quake' | 'void' | 'axe' | 'roots' | 'blossom' | 'meadow' | 'lance' | 'grace' | 'swoop' | 'pulse' | 'plague' | 'siphon' | 'grasp' | 'frost' | 'volley' | 'step' | 'comet' | 'dynamite' | 'molotov' | 'gust' | 'slam' | 'smite' | 'purge' | 'crown' | 'sanctuary' | 'hook' | 'stench' | 'drool' | 'devour' | 'combo' | 'thrust' | 'ram' | 'execute' | 'glass' | 'vanish' | 'shade' | 'reap' | 'windblade' | 'windorb' | 'mirror' | 'whirlwind' | 'rend' | 'howl' | 'pounce' | 'moon' | 'rime' | 'icebound' | 'mantle' | 'snow' | 'buckshot' | 'flask' | 'prime' | 'longshot' | 'hex' | 'totem' | 'lash' | 'serpent' | 'forked' | 'stormring' | 'ball' | 'wrath';
  shape?: Shape;
  hit?: Hit;
  boost?: Boost;
  /** Who gets the boost: the caster, one friend under the pointer, or every friend this close. */
  gives?: 'self' | { friend: number } | { friends: number };
  /** A place that keeps working. It stands where it was aimed, or moves with the caster when `range` is 0. It begins `after` seconds, if that is set. */
  zone?: { range: number; radius: number; seconds: number; every: number; after?: number; hit?: Hit; boost?: Boost };
  dash?: Ranks;
  /** How fast the dash goes, if not as fast as the others. */
  pace?: number;
  /** Up into the air and over any wall, to come down in the middle of the area just as it strikes. Set for seconds on the ground before the jump. */
  leap?: number;
  /** The dash goes to the pointer while they keep facing the way they did. */
  sidestep?: boolean;
  blink?: Ranks;
  /** Seconds after the start at which the one it is aimed at is bitten. The damage is shared out over the bites, and the caster stands still until it is over. */
  bites?: readonly number[];
  /** Nothing happens to them before the first bite, not even what else it does. */
  late?: boolean;
  /** They step out of the shadows behind the one it is aimed at, and all of it strikes at the first bite. */
  behind?: boolean;
  /** A `one` that ends an enemy warden is ready again at once. */
  resets?: boolean;
  /** Blows one after another while the caster is busy: `shape` is struck at each of `at`, sharing out the damage, and then whoever is near in front meets the shield. */
  combo?: { at: readonly number[]; bash: { at: number; range: number; arc: number; hit: Hit } };
  /** Leaps by itself over any wall to the nearest enemy within `reach`, wardens first, and holds them. `off` and `down` are the seconds at which they leave the ground and land. The `bites` then hurt everyone inside the `nova`. */
  pounce?: { reach: number; off: number; down: number; holds: number };
  /** A dash that goes all the way instead of to the pointer, but stops at the first enemy warden or boss in front. */
  rams?: boolean;
  summon?: { kind: PetKind; count: Ranks; seconds: number };
  /** Paid in health. */
  health?: number;
  /** What makes its healing, its shield or armor and the attacks of its creatures stronger. */
  scales?: { heal?: Scale; shield?: Scale; /** Each second. */ regen?: Scale; pets?: Scale; each?: Scale; next?: Scale };
  /** Said after the other facts. */
  extra?: string;
  /** The area waits, unseen by enemies, for the first of them to step on it. */
  trap?: { seconds: number; radius: number; most: number };
  /** What the cloud around them leaves on the ground wherever they go. */
  trail?: { every: number; seconds: number; radius: number };
  /** They may walk and strike meanwhile. Everyone else stands still until it is done. */
  roams?: boolean;
  /** Seconds after which the feet are free again, because what was thrown has left. The rest of the move is only follow-through. */
  frees?: number;
  /** How many times as quick as its move was made. All its times are already divided by it, so this is only for drawing. */
  haste?: number;
  /** Share of the caster's own full health that it costs them when it goes off. */
  recoil?: number;
  /** Swallows the nearest soldier of the caster's own team. */
  eats?: { reach: number; heal: Ranks };
  /** What was thrown lies where it stopped. Walking over it makes the ability ready again, and the next throw does this share more damage. */
  drops?: { seconds: number; radius: number; hones: number };
  /** What circles over the place does so high up in the sky, and what falls from it spreads out. */
  aloft?: boolean;
  /** Rocks along the line, starting this far ahead, that nobody can walk through. */
  wall?: { seconds: number; from: number };
  /** Damage blocked by the shield is kept for the ability that `spends` it. With `stacks`, each use adds one of three, and all three are worth one heal of this ability. */
  keeps?: 'blocked' | 'stacks';
  spends?: boolean;
  /** It goes off harder and wider in the lasting place of another ability. */
  fueled?: { by: Slot; radius: number; times: number };
}
export interface Warden {
  name: string;
  title: string;
  role: 'Fighter' | 'Tank' | 'Assassin' | 'Marksman' | 'Mage' | 'Support' | 'Summoner';
  about: string;
  hp: number;
  damage: number;
  attackEvery: number;
  /** Two shots close together and then a pause to reload, as many in all as with `attackEvery` between them. */
  loads?: boolean;
  /** Draws the blood out of whoever they attack from afar, so nothing flies there. */
  drains?: boolean;
  /** Attacks with a weapon in hand, however far that reaches. */
  stabs?: boolean;
  range: number;
  speed: number;
  /** Times the damage of an attack from right beside them, and from the end of their reach. */
  longshot?: { near: number; far: number };
  /** Share of extra damage to those who face away. */
  backstab?: number;
  /** Every third hit erupts, for this much and this much more per level. */
  embers?: { base: number; each: number; radius: number; scale?: Scale };
  /** The kind of damage they are about, and the kind their attacks do. */
  class?: 'Physical' | 'Magical' | 'Hybrid';
  deals?: DamageKind;
  /** Lessen physical and magical damage. */
  armor?: number;
  resist?: number;
  /** Share of ability power that each attack does on top. */
  spirit?: number;
  abilities: Record<Slot, Ability>;
}

const MELEE = 1.8;
const basic: Ranks = [9, 8.5, 8, 7.5];
const quick: Ranks = [7, 6.5, 6, 5.5];
const slow: Ranks = [14, 13, 12, 11];
const escape: Ranks = [16, 14, 12, 10];
const ultimate: Ranks = [85, 75, 65, 55];

export const WARDENS = {
  brannoc: {
    name: 'Brannoc', title: 'the Oathblade', role: 'Fighter', about: 'A steady knight who finishes what he starts',
    hp: 600, damage: 45, attackEvery: 0.9, range: MELEE, speed: 12.5,
    abilities: {
      q: { name: 'Sword and Board', kind: 'instant', takes: 1.4, look: 'combo', about: 'Three wide swings in front of you, then a shield bash that stuns whoever is close', color: 0xb48aff, mana: 25, cooldown: quick,
        combo: { at: [0.25, 0.54, 0.83], bash: { at: 1.12, range: 4.5, arc: Math.PI * 0.7, hit: { damage: [15, 25, 35, 45], stun: [0.5, 0.6, 0.7, 0.8], push: 2 } } },
        shape: { kind: 'arc', range: 8.5, arc: Math.PI * 0.8 }, hit: { damage: [50, 80, 110, 140] } },
      w: { name: 'Thrust', kind: 'instant', takes: 0.75, windup: 0.3, look: 'thrust', about: 'Stab everyone in a long line', color: 0xb48aff, mana: 35, cooldown: basic,
        shape: { kind: 'line', range: 18, width: 3 }, hit: { damage: [70, 110, 150, 190] } },
      e: { name: 'Shield Charge', kind: 'instant', takes: 0.7, look: 'ram', about: 'Rush forward behind your shield, and stun everyone where you crash into an enemy warden', color: 0xffd890, mana: 30, cooldown: [14, 12, 10, 8], dash: [10, 11, 12, 13], pace: 36, rams: true,
        shape: { kind: 'nova', radius: 4 }, hit: { damage: [35, 60, 85, 110], stun: [0.7, 0.85, 1, 1.15] } },
      r: { name: 'Execute', kind: 'instant', takes: 1.05, look: 'execute', bites: [0.55], resets: true, about: 'A phantom sword takes a fifth of an enemy\'s full health, or ends them outright when they are weak. Ready again at once if it ends a warden', color: 0xff3a3a, mana: 80, cooldown: [80, 65, 50, 35],
        shape: { kind: 'one', range: 8 }, hit: { share: 0.2, below: 0.35 } },
    },
  },
  hookmaw: {
    name: 'Hookmaw', title: 'the Gravebutcher', role: 'Tank', about: 'Drags enemies out of safety and never lets go',
    hp: 760, damage: 42, attackEvery: 1.05, range: MELEE, speed: 11.6,
    abilities: {
      q: { name: 'Meat Hook', kind: 'debuff', takes: 0.6, windup: 0.3, look: 'hook', about: 'Throw a hook on a chain that drags back the first enemy it meets', color: 0xb8b0a0, mana: 45, cooldown: slow,
        shape: { kind: 'shot', range: 26, width: 2.6, speed: 38 }, hit: { damage: [60, 100, 140, 180], push: -26, stun: [0.4, 0.5, 0.6, 0.7] } },
      w: { name: 'Stench', kind: 'debuff', takes: 0.8, look: 'stench', about: 'Your belly spills a foul cloud that follows you, hurting and slowing', color: 0x8fae3a, mana: 40, cooldown: [13, 12, 11, 10],
        zone: { range: 0, radius: 6.5, seconds: 5, every: 0.5, hit: { damage: [12, 18, 24, 30], slow: { by: 0.25, seconds: 0.7 } } } },
      e: { name: 'Blubber', kind: 'buff', takes: 0.8, look: 'drool', about: 'Shrug off blows and heal for a while', color: 0xd8a08a, mana: 30, cooldown: slow,
        gives: 'self', boost: { seconds: 4, tough: 0.3, regen: [15, 22, 30, 38] } },
      r: { name: 'Devour', kind: 'channeled', takes: 1.5, look: 'devour', bites: [0.36, 0.72, 1.08, 1.44], about: 'Hook one enemy, hold them still and eat them alive', color: 0xc03a3a, mana: 90, cooldown: ultimate,
        shape: { kind: 'one', range: 6 }, hit: { damage: [120, 190, 260, 330], stun: [1.5, 1.75, 2, 2.25], drain: 0.7, push: -6 } },
    },
  },
  torrgar: {
    name: 'Torrgar', title: 'the Quakehorn', role: 'Tank', about: 'A minotaur who makes the ground fight for him',
    hp: 700, damage: 46, attackEvery: 1.1, range: MELEE, speed: 12,
    abilities: {
      q: { name: 'Rift', kind: 'debuff', takes: 0.95, about: 'Slam your hammer down and split the ground ahead, stunning everyone on it', color: 0xd8a050, mana: 50, cooldown: slow, windup: 0.4, look: 'quake',
        shape: { kind: 'line', range: 18, width: 3.4 }, hit: { damage: [60, 95, 130, 165], stun: [0.8, 1, 1.2, 1.4] } },
      w: { name: 'Granite Hide', kind: 'buff', takes: 0.8, about: 'Cover yourself in a shell of stone', color: 0xa89a88, mana: 35, cooldown: slow,
        gives: 'self', boost: { seconds: 5, shield: [90, 140, 190, 240] } },
      e: { name: 'Bull Rush', kind: 'instant', takes: 0.55, about: 'Charge horns first, and throw back whoever stands where you stop', color: 0xd8a050, mana: 40, cooldown: escape,
        dash: [10, 11, 12, 13], shape: { kind: 'nova', radius: 5 }, hit: { damage: [40, 70, 100, 130], push: 5, slow: { by: 0.3, seconds: 1.5 } } },
      r: { name: 'Worldbreaker', kind: 'debuff', takes: 1.15, about: 'Leap up and drive your hammer into the ground, hurting and stunning everyone around you', color: 0xff9a3a, mana: 100, cooldown: ultimate, windup: 0.6, look: 'quake',
        shape: { kind: 'nova', radius: 10 }, hit: { damage: [130, 200, 270, 340], stun: [1, 1.2, 1.4, 1.6] } },
    },
  },
  grusk: {
    name: 'Grusk', title: 'the Unbroken', role: 'Fighter', about: 'An axe-spinning brawler who is worst when cornered',
    hp: 640, damage: 47, attackEvery: 0.95, range: MELEE, speed: 12.5,
    abilities: {
      q: { name: 'Axe Toss', kind: 'instant', takes: 0.85, about: 'Hurl an axe through a line of enemies, slowing them', color: 0xe0c090, mana: 30, cooldown: basic, windup: 0.25, look: 'axe',
        shape: { kind: 'shot', range: 19, width: 2.6, speed: 34, pierce: true }, hit: { damage: [55, 90, 125, 160], slow: { by: 0.35, seconds: 2 } } },
      w: { name: 'Whirling Steel', kind: 'channeled', takes: 3, about: 'Spin with both axes out while you walk', color: 0xe0e0e8, mana: 45, cooldown: [12, 11, 10, 9], look: 'axe',
        zone: { range: 0, radius: 6, seconds: 3, every: 0.5, hit: { damage: [18, 28, 38, 48] } } },
      e: { name: 'Bloodlust', kind: 'buff', takes: 0.95, about: 'Strike faster and heal from your blows', color: 0xff4a3a, mana: 35, cooldown: slow,
        gives: 'self', boost: { seconds: 5, frenzy: 0.4, leech: 0.2 } },
      r: { name: 'Last Stand', kind: 'buff', takes: 1.45, about: 'Nothing holds you, and little hurts you', color: 0xff7a2a, mana: 80, cooldown: ultimate,
        gives: 'self', boost: { seconds: 6, heal: [100, 160, 220, 280], tough: 0.4, rage: 0.3, speed: 0.2, immune: true } },
    },
  },
  edric: {
    name: 'Edric', title: 'Dawnwall', role: 'Support', about: 'A paladin who keeps his friends standing',
    hp: 680, damage: 40, attackEvery: 1, range: MELEE, speed: 12,
    abilities: {
      q: { name: 'Hammer of Dawn', kind: 'debuff', takes: 0.8, windup: 0.4, look: 'smite', about: 'Your hammer throws a star of holy light that stuns the first enemy it meets', color: 0xffe28a, mana: 40, cooldown: slow,
        shape: { kind: 'shot', range: 18, width: 2.4, speed: 36 }, hit: { damage: [60, 95, 130, 165], stun: [0.8, 1, 1.2, 1.4] } },
      w: { name: 'Purging Light', kind: 'buff', takes: 0.8, look: 'purge', about: 'Heal a friend or yourself, and burn enemies around you', color: 0xfff0b0, mana: 45, cooldown: [12, 11, 10, 9],
        gives: { friend: 18 }, boost: { seconds: 0, heal: [70, 110, 150, 190] }, shape: { kind: 'nova', radius: 6 }, hit: { damage: [40, 65, 90, 115] } },
      e: { name: 'Aegis', kind: 'buff', takes: 1, look: 'crown', about: 'Read a blessing that crowns and shields a friend or yourself', color: 0xffe28a, mana: 35, cooldown: [13, 12, 11, 10],
        gives: { friend: 18 }, boost: { seconds: 4, shield: [80, 125, 170, 215], speed: 0.15 } },
      r: { name: 'Sanctuary', kind: 'buff', takes: 1, look: 'sanctuary', about: 'Hallow the ground, so friends on it grow wings, heal and hardly bleed', color: 0xffe28a, mana: 100, cooldown: ultimate,
        zone: { range: 14, radius: 9, seconds: 6, every: 0.5, boost: { seconds: 0.7, tough: 0.35, regen: [25, 40, 55, 70] } } },
    },
  },
  vesper: {
    name: 'Vesper', title: 'Nightglass', role: 'Assassin', about: 'Unseen until the knife is already in',
    hp: 520, damage: 50, attackEvery: 0.85, range: MELEE, speed: 13.4,
    abilities: {
      q: { name: 'Glass Knife', kind: 'instant', takes: 0.8, windup: 0.2, look: 'glass', about: 'A spinning knife that slows, and leaves them bleeding', color: 0xc9a0ff, mana: 25, cooldown: quick,
        shape: { kind: 'shot', range: 17, width: 2, speed: 46 }, hit: { damage: [45, 75, 105, 135], slow: { by: 0.35, seconds: 1.6 } } },
      w: { name: 'Fade', kind: 'buff', takes: 0.6, look: 'vanish', about: 'Vanish in a puff of smoke, unseen until you strike', color: 0x5a4a90, mana: 45, cooldown: [20, 18, 16, 14],
        gives: 'self', boost: { seconds: 4, hidden: true, speed: 0.25 } },
      e: { name: 'Shadowstep', kind: 'instant', takes: 0.4, look: 'shade', about: 'Step out of the dark somewhere close, with quicker hands', color: 0x7a5ad0, mana: 40, cooldown: escape,
        blink: [11, 12, 13, 14], gives: 'self', boost: { seconds: 2.5, frenzy: 0.3 } },
      r: { name: 'Deathmark', kind: 'instant', takes: 0.9, look: 'reap', behind: true, bites: [0.36], about: 'Step out of the dark behind them and bring both daggers down, deeper the more hurt they are', color: 0xe04a9a, mana: 80, cooldown: ultimate,
        shape: { kind: 'one', range: 8 }, hit: { damage: [110, 170, 230, 290], missing: [0.2, 0.25, 0.3, 0.35], weak: { by: 0.15, seconds: 3 } } },
    },
  },
  kiru: {
    name: 'Kiru', title: 'the Gale', role: 'Assassin', about: 'A wandering blade who fights like the wind',
    hp: 550, damage: 44, attackEvery: 0.75, range: MELEE, speed: 13,
    abilities: {
      q: { name: 'Windcut', kind: 'instant', takes: 0.7, windup: 0.3, look: 'windblade', about: 'A slash from overhead that sends a phantom blade through everyone ahead', color: 0xc9a8ff, mana: 20, cooldown: [5, 4.6, 4.2, 3.8],
        shape: { kind: 'shot', range: 14, width: 2.6, speed: 42, pierce: true }, hit: { damage: [40, 65, 90, 115] } },
      w: { name: 'Tailwind', kind: 'buff', takes: 0.8, look: 'windorb', about: 'Put your sword away and run faster inside an orb of wind that shields you', color: 0xdccbff, mana: 30, cooldown: slow,
        gives: 'self', boost: { seconds: 3, speed: 0.3, shield: [50, 80, 110, 140] } },
      e: { name: 'Passing Blade', kind: 'instant', takes: 0.6, look: 'mirror', about: 'Dash through enemies and cut them on the way, with your mirror image behind you', color: 0xc9a8ff, mana: 30, cooldown: [11, 10, 9, 8],
        dash: [10, 10.5, 11, 11.5], shape: { kind: 'line', range: 12, width: 3.6 }, hit: { damage: [45, 75, 105, 135] } },
      r: { name: 'Cyclone', kind: 'debuff', takes: 1.2, look: 'whirlwind', about: 'A whirlwind that lifts everyone in a place off their feet', color: 0xb98cff, mana: 90, cooldown: ultimate,
        shape: { kind: 'area', range: 14, radius: 6, delay: 0.45 }, hit: { damage: [130, 200, 270, 340], stun: [1, 1.2, 1.4, 1.6] } },
    },
  },
  fenra: {
    name: 'Fenra', title: 'Moonfang', role: 'Fighter', about: 'A wolf who hunts with his pack and runs down the wounded',
    hp: 600, damage: 46, attackEvery: 0.85, range: MELEE, speed: 13,
    abilities: {
      q: { name: 'Rend', kind: 'debuff', takes: 0.75, windup: 0.3, look: 'rend', about: 'One huge sweep of burning claws that sets everyone in front of you on fire', color: 0xff8a2a, mana: 30, cooldown: basic,
        shape: { kind: 'arc', range: 8.5, arc: Math.PI * 0.95 }, hit: { damage: [30, 50, 70, 90], burn: { each: [12, 18, 24, 30], seconds: 3 } } },
      w: { name: 'Call the Pack', kind: 'instant', takes: 1.2, look: 'howl', about: 'Howl, and two wolves come out of the leaves to fight beside you', color: 0x8ee86a, mana: 55, cooldown: [24, 22, 20, 18],
        summon: { kind: 'wolf', count: [2, 2, 2, 2], seconds: 16 } },
      e: { name: 'Pounce', kind: 'instant', takes: 0.75, look: 'pounce', about: 'Lunge forward until you hit an enemy warden, and knock down everyone where you land', color: 0xcfe8b0, mana: 40, cooldown: escape,
        dash: [11, 12, 13, 14], rams: true, pace: 32, shape: { kind: 'nova', radius: 4.5 }, hit: { damage: [35, 60, 85, 110], stun: [0.7, 0.85, 1, 1.15] } },
      r: { name: 'Blood Moon', kind: 'buff', takes: 1.1, look: 'moon', about: 'Howl and give in to the beast: red, bigger, on all fours, faster, wilder and hungry', color: 0xff2a4a, mana: 80, cooldown: ultimate,
        gives: 'self', boost: { seconds: 8, heal: [60, 100, 140, 180], frenzy: 0.6, speed: 0.25, leech: 0.25 } },
    },
  },
  lyris: {
    name: 'Lyris', title: 'Farsight', role: 'Marksman', about: 'An elven archer who keeps enemies cold and distant',
    hp: 490, damage: 38, attackEvery: 0.9, range: 12.5, speed: 12.4,
    abilities: {
      q: { name: 'Frost Arrow', kind: 'debuff', takes: 0.75, about: 'Fill your bow with cold and loose an arrow that chills whoever it strikes', color: 0x9ae0ff, mana: 25, cooldown: quick, windup: 0.4, look: 'frost',
        shape: { kind: 'shot', range: 22, width: 2, speed: 48 }, hit: { damage: [45, 75, 105, 135], slow: { by: 0.4, seconds: 2 } } },
      w: { name: 'Volley', kind: 'instant', takes: 0.75, about: 'Turn your bow flat and loose seven arrows in a fan. Each one hurts whoever it strikes', color: 0xe8f4ff, mana: 40, cooldown: [11, 10, 9, 8], windup: 0.34, look: 'volley',
        shape: { kind: 'shot', range: 14, width: 1, speed: 48, fan: { count: 7, arc: Math.PI * 0.35 } }, hit: { damage: [15, 24, 33, 42] } },
      e: { name: 'Sidestep', kind: 'instant', takes: 0.4, about: 'Step swiftly to any side without turning, and shoot faster', color: 0xb8f0c0, mana: 35, cooldown: escape, look: 'step',
        dash: [8, 9, 10, 11], sidestep: true, gives: 'self', boost: { seconds: 3, frenzy: 0.35 } },
      r: { name: 'Comet Arrow', kind: 'debuff', takes: 1.2, about: 'Plant your bow and loose an arrow of ice that crosses the battlefield and stuns the first enemy it meets', color: 0xbfe8ff, mana: 90, cooldown: ultimate, windup: 0.7, look: 'comet',
        shape: { kind: 'shot', range: 90, width: 3.2, speed: 60 }, hit: { damage: [140, 210, 280, 350], stun: [1, 1.3, 1.6, 1.9] } },
    },
  },
  bram: {
    name: 'Bram', title: 'Cinderlock', role: 'Marksman', about: 'A stout dwarf with a very big gun and very little patience',
    hp: 500, damage: 44, attackEvery: 1.1, loads: true, range: 13.5, speed: 11.8,
    abilities: {
      q: { name: 'Buckshot', kind: 'instant', takes: 0.95, windup: 0.5, look: 'buckshot', about: 'Load both barrels and fire them at once, a burst of pellets that knocks enemies back', color: 0xffb05a, mana: 35, cooldown: [11, 10, 9, 8],
        shape: { kind: 'arc', range: 9, arc: Math.PI * 0.45 }, hit: { damage: [55, 90, 125, 160], push: 6 } },
      w: { name: 'Firebrew', kind: 'instant', takes: 0.85, look: 'flask', about: 'Toss a flask that bursts into flames where it lands', color: 0xff8a3a, mana: 40, cooldown: basic,
        shape: { kind: 'area', range: 17, radius: 5, delay: 0.9 }, hit: { damage: [65, 105, 145, 185], slow: { by: 0.25, seconds: 1.5 } } },
      e: { name: 'Primer', kind: 'buff', takes: 1, look: 'prime', about: 'Pour a flask into the barrels, and every shot hits harder for a while', color: 0xffe08a, mana: 35, cooldown: slow,
        gives: 'self', boost: { seconds: 5, rage: 0.35, frenzy: 0.15 } },
      r: { name: 'Long Shot', kind: 'instant', takes: 1.3, look: 'longshot', bites: [0.8], about: 'Kneel, take aim, and hit one enemy from very far away', color: 0xff5a2a, mana: 90, cooldown: ultimate,
        shape: { kind: 'one', range: 34 }, hit: { damage: [170, 250, 330, 410], missing: [0.1, 0.12, 0.14, 0.16] } },
    },
  },
  pim: {
    name: 'Pim', title: 'Boomspark', role: 'Marksman', about: 'A tinker whose inventions mostly explode',
    hp: 480, damage: 36, attackEvery: 1, range: 11.5, speed: 12.2,
    abilities: {
      q: { name: 'Dynamite', kind: 'instant', takes: 0.7, about: 'Pull a stick of dynamite out of the bag and toss it at a place', color: 0xffb03a, mana: 25, cooldown: [6, 5.5, 5, 4.5], look: 'dynamite',
        shape: { kind: 'area', range: 17, radius: 4, delay: 0.75 }, hit: { damage: [50, 80, 110, 140] } },
      w: { name: 'Paper Wings', kind: 'instant', takes: 0.6, about: 'Beat the paper wings and shoot forward. The gust batters and slows whoever was close', color: 0xe8dfc8, mana: 40, cooldown: escape, look: 'gust',
        dash: [11, 12, 13, 14], pace: 28, shape: { kind: 'nova', radius: 5.5, start: true }, hit: { damage: [40, 65, 90, 115], slow: { by: 0.4, seconds: 1.5 } } },
      e: { name: 'Molotov', kind: 'instant', takes: 0.7, about: 'Pull a bottle out of the bag and lob it. Where it breaks, a puddle of fire burns whoever stands in it, until it dies down', color: 0xff7a1a, mana: 50, cooldown: [14, 13, 12, 11], look: 'molotov',
        shape: { kind: 'area', range: 15, radius: 5, delay: 0.9 }, hit: { damage: [25, 40, 55, 70] },
        zone: { range: 15, radius: 5, seconds: 6, every: 0.5, hit: { damage: [9, 14, 19, 24] } } },
      r: { name: 'The Big One', kind: 'instant', takes: 1.5, about: 'Press the red button, leap high into the air, over any wall, and ram the whole bag of bombs into the ground', color: 0xff4a1a, mana: 100, cooldown: ultimate, look: 'slam', leap: 0.42,
        shape: { kind: 'area', range: 18, radius: 9, delay: 1.35 }, hit: { damage: [190, 280, 370, 460], push: 4 } },
    },
  },
  ignara: {
    name: 'Ignara', title: 'the Ashen Queen', role: 'Mage', about: 'Burns quickly, and burns everything',
    hp: 480, damage: 34, attackEvery: 1.05, range: 11.5, speed: 12.2,
    abilities: {
      q: { name: 'Wyrmfire', kind: 'instant', takes: 1.2, about: 'Gather flames in your hands and blow them over everyone ahead', color: 0xff6a1a, mana: 35, cooldown: basic, windup: 0.45, look: 'breath',
        shape: { kind: 'line', range: 16, width: 5 }, hit: { damage: [55, 90, 125, 160], burn: { each: [8, 13, 18, 23], seconds: 3 } } },
      w: { name: 'Sunspot', kind: 'debuff', takes: 1, about: 'A swirl of sunlight on the ground that flares up and stuns', color: 0xffb03a, mana: 45, cooldown: [12, 11.5, 11, 10.5], look: 'sun',
        shape: { kind: 'area', range: 17, radius: 4.5, delay: 0.6 }, hit: { damage: [60, 95, 130, 165], stun: [0.9, 1.1, 1.3, 1.5] } },
      e: { name: 'Kindle', kind: 'buff', takes: 1.05, about: 'Set yourself ablaze: move and throw fireballs faster', color: 0xffd05a, mana: 30, cooldown: slow, look: 'blaze',
        gives: 'self', boost: { seconds: 5, speed: 0.2, frenzy: 0.4 } },
      r: { name: 'Cinder Crescent', kind: 'instant', takes: 1.15, about: 'Sweep out a crescent of fire that crosses the whole map until it meets an enemy warden. Nothing else stops it', color: 0xff5a1a, mana: 100, cooldown: ultimate, windup: 0.6, look: 'crescent',
        shape: { kind: 'shot', range: 400, width: 7, speed: 36, wardens: true }, hit: { damage: [240, 340, 440, 540] } },
    },
  },
  isolde: {
    name: 'Isolde', title: 'Winterveil', role: 'Mage', about: 'Nobody hurries near her',
    hp: 490, damage: 32, attackEvery: 1.1, range: 11.5, speed: 11.8,
    abilities: {
      q: { name: 'Shatter', kind: 'debuff', takes: 0.8, about: 'Burst ice over a place, hurting and slowing', color: 0xa0e4ff, mana: 35, cooldown: basic, look: 'rime',
        shape: { kind: 'area', range: 16, radius: 5.5, delay: 0.25 }, hit: { damage: [50, 85, 120, 155], slow: { by: 0.4, seconds: 2.5 } } },
      w: { name: 'Icebound', kind: 'debuff', takes: 0.55, about: 'Freeze one enemy\'s feet to the ground', color: 0x6ac8ff, mana: 40, cooldown: [13, 12, 11, 10], look: 'icebound',
        shape: { kind: 'one', range: 14 }, hit: { damage: [45, 70, 95, 120], root: [1.2, 1.5, 1.8, 2.1] } },
      e: { name: 'Frost Mantle', kind: 'buff', takes: 0.8, about: 'Wrap a friend or yourself in ice', color: 0xd0f4ff, mana: 35, cooldown: slow, look: 'mantle',
        gives: { friend: 18 }, boost: { seconds: 5, shield: [80, 120, 160, 200], tough: 0.1 } },
      r: { name: 'Whiteout', kind: 'debuff', takes: 1.2, about: 'A snowstorm that freezes a whole field', color: 0xe8fbff, mana: 110, cooldown: ultimate, look: 'snow',
        zone: { range: 16, radius: 9, seconds: 5, every: 0.5, hit: { damage: [28, 42, 56, 70], slow: { by: 0.45, seconds: 0.8 } } } },
    },
  },
  zephon: {
    name: 'Zephon', title: 'Stormcrown', role: 'Mage', about: 'Lightning finds you wherever you stand',
    hp: 480, damage: 35, attackEvery: 1, range: 11.5, speed: 12.4,
    abilities: {
      q: { name: 'Forked Bolt', kind: 'instant', takes: 0.55, about: 'Lightning that leaps to others nearby', color: 0x8ac0ff, mana: 30, cooldown: quick, look: 'forked',
        shape: { kind: 'one', range: 14, jumps: 3 }, hit: { damage: [50, 80, 110, 140] } },
      w: { name: 'Thunderclap', kind: 'debuff', takes: 0.8, about: 'Conjure a ring of lightning that closes round one enemy and stuns them', color: 0xa8d8ff, mana: 45, cooldown: [12, 11, 10, 9], look: 'stormring',
        shape: { kind: 'one', range: 16 }, hit: { damage: [75, 115, 155, 195], stun: [0.4, 0.5, 0.6, 0.7] } },
      e: { name: 'Arc Flash', kind: 'buff', takes: 0.45, about: 'Become a ball of lightning that rushes along and shocks whoever is near', color: 0xbfe0ff, mana: 45, cooldown: escape, look: 'ball',
        gives: 'self', boost: { seconds: 3, speed: 0.6 }, zone: { range: 0, radius: 4.5, seconds: 3, every: 0.5, hit: { damage: [6, 9, 13, 16], slow: { by: 0.3, seconds: 0.6 } } } },
      r: { name: 'Wrath of the Sky', kind: 'instant', takes: 1.2, about: 'A rain cloud gathers over every enemy around him, and then lightning strikes them', color: 0xa8d8ff, mana: 110, cooldown: ultimate, look: 'wrath',
        shape: { kind: 'nova', radius: 17 }, hit: { damage: [160, 240, 320, 400], dooms: 1.2 } },
    },
  },
  morwen: {
    name: 'Morwen', title: 'the Hollow', role: 'Mage', about: 'What she binds stays bound',
    hp: 500, damage: 33, attackEvery: 1.05, range: 11.5, speed: 12,
    abilities: {
      q: { name: 'Black Chain', kind: 'debuff', takes: 0.95, about: 'A bolt that roots the first enemy it meets', color: 0xa05ad0, mana: 45, cooldown: slow, windup: 0.3, look: 'void',
        shape: { kind: 'shot', range: 21, width: 2.4, speed: 32 }, hit: { damage: [60, 95, 130, 165], root: [1.4, 1.7, 2, 2.3] } },
      w: { name: 'Blighted Ground', kind: 'debuff', takes: 0.9, about: 'Curse the earth, which wears down anyone on it', color: 0x6a2a8a, mana: 45, cooldown: [11, 10, 9, 8], look: 'void',
        zone: { range: 15, radius: 6, seconds: 5, every: 0.5, hit: { damage: [12, 19, 26, 33], weak: { by: 0.12, seconds: 0.7 } } } },
      e: { name: 'Veil of Night', kind: 'buff', takes: 1.35, about: 'Shield a friend or yourself so that nothing can hold them', color: 0x5a4a8a, mana: 40, cooldown: slow, look: 'void',
        gives: { friend: 18 }, boost: { seconds: 4, shield: [70, 110, 150, 190], immune: true } },
      r: { name: 'The Maw', kind: 'channeled', takes: 2.5, about: 'Open a hole in the world that pulls everyone in', color: 0x3a1a5a, mana: 110, cooldown: ultimate, look: 'void',
        zone: { range: 14, radius: 8, seconds: 2.5, every: 0.5, hit: { damage: [34, 50, 66, 82], push: -4, stun: [0.3, 0.35, 0.4, 0.45] } } },
    },
  },
  sythar: {
    name: 'Sythar', title: 'the Pale Priest', role: 'Mage', about: 'Takes life from one side and hands it to the other',
    hp: 540, damage: 34, attackEvery: 1.05, range: 10.5, speed: 12,
    abilities: {
      q: { name: 'Death Pulse', kind: 'instant', takes: 0.8, about: 'Hurt enemies around you and heal friends', color: 0x8affa0, mana: 40, cooldown: [9, 8.5, 8, 7.5], look: 'pulse',
        shape: { kind: 'nova', radius: 9 }, hit: { damage: [50, 80, 110, 140] }, gives: { friends: 9 }, boost: { seconds: 0, heal: [35, 55, 75, 95] } },
      w: { name: 'Pestilence', kind: 'debuff', takes: 0.8, about: 'A sickly cloud that slows and rots', color: 0x7a9a3a, mana: 40, cooldown: [12, 11, 10, 9], look: 'plague',
        zone: { range: 14, radius: 5.5, seconds: 4, every: 0.5, hit: { damage: [10, 16, 22, 28], slow: { by: 0.25, seconds: 0.7 } } } },
      e: { name: 'Soul Siphon', kind: 'instant', takes: 0.55, about: 'Draw the life out of one enemy', color: 0x4ae0a0, mana: 40, cooldown: [12, 11, 10, 9], look: 'siphon',
        shape: { kind: 'one', range: 11 }, hit: { damage: [55, 85, 115, 145], drain: 0.8, slow: { by: 0.2, seconds: 1.5 } } },
      r: { name: 'Final Toll', kind: 'instant', takes: 1.2, about: 'The bell rings louder for those who are nearly gone', color: 0xd0ffd8, mana: 100, cooldown: ultimate, look: 'grasp',
        shape: { kind: 'one', range: 12 }, hit: { damage: [80, 120, 160, 200], missing: [0.4, 0.5, 0.6, 0.7], stun: [0.8, 1, 1.2, 1.4] } },
    },
  },
  ellewyn: {
    name: 'Ellewyn', title: 'the Grovekeeper', role: 'Summoner', about: 'A dryad who sows trouble wherever she steps',
    hp: 510, damage: 34, attackEvery: 1.05, range: 11.5, speed: 12.2,
    abilities: {
      q: { name: 'Grasping Roots', kind: 'debuff', takes: 0.8, about: 'Roots burst from the ground and hold everyone there', color: 0x6ad05a, mana: 45, cooldown: slow, look: 'roots',
        shape: { kind: 'area', range: 16, radius: 4.5, delay: 0.55 }, hit: { damage: [50, 80, 110, 140], root: [1, 1.25, 1.5, 1.75] } },
      w: { name: 'Wake the Carnations', kind: 'instant', takes: 1.2, about: 'Wobbly little flower people sprout and fight for you', color: 0xff8cc4, mana: 60, cooldown: [26, 24, 22, 20],
        summon: { kind: 'carnation', count: [2, 2, 3, 3], seconds: 18 } },
      e: { name: 'Blossom', kind: 'buff', takes: 0.8, about: 'Heal a friend or yourself, a lot now and more over time', color: 0xffa8d0, mana: 45, cooldown: slow, look: 'blossom',
        gives: { friend: 18 }, boost: { seconds: 4, heal: [50, 75, 100, 125], regen: [10, 15, 20, 25] } },
      r: { name: 'Heart of the Wild', kind: 'debuff', takes: 1.4, about: 'A ring of dandelions grows that tears at enemies and mends friends', color: 0xff7abf, mana: 110, cooldown: ultimate, look: 'meadow',
        zone: { range: 15, radius: 9, seconds: 6, every: 0.5, hit: { damage: [20, 30, 40, 50], slow: { by: 0.35, seconds: 0.7 } }, boost: { seconds: 0.7, regen: [20, 30, 40, 50] } } },
    },
  },
  marrow: {
    name: 'Old Marrow', title: 'the Bogseer', role: 'Summoner', about: 'Hexes, totems and patience',
    hp: 520, damage: 33, attackEvery: 1.05, range: 11, speed: 12,
    abilities: {
      q: { name: 'Hex', kind: 'debuff', takes: 0.55, about: 'A purple skull circles one enemy, who forgets how to cast and how to run', color: 0xb45aff, mana: 45, cooldown: slow, look: 'hex', bites: [0.5], late: true,
        shape: { kind: 'one', range: 13 }, hit: { damage: [40, 65, 90, 115], silence: [1.4, 1.7, 2, 2.3], slow: { by: 0.5, seconds: 2 } } },
      w: { name: 'Mending Totem', kind: 'buff', takes: 0.9, about: 'Pull a totem out of the ground. The skull on it breathes healing over every friend around it', color: 0x7affc0, mana: 45, cooldown: [18, 17, 16, 15], look: 'totem',
        zone: { range: 10, radius: 8, seconds: 7, every: 0.5, after: 0.6, boost: { seconds: 0.7, regen: [16, 24, 32, 40] } } },
      e: { name: 'Spirit Lash', kind: 'instant', takes: 1, about: 'Fling a skull out of the staff that hunts one enemy down, and then bounces on to others close by', color: 0xb45aff, mana: 35, cooldown: basic, windup: 0.9, look: 'lash',
        shape: { kind: 'one', range: 13, jumps: 2, speed: 30 }, hit: { damage: [55, 85, 115, 145], weak: { by: 0.1, seconds: 2.5 } } },
      r: { name: 'Serpent Rain', kind: 'instant', takes: 1.3, about: 'A great spirit serpent circles over a place and shakes off its scales, which rain down on every enemy under it', color: 0x9a3aff, mana: 110, cooldown: ultimate, look: 'serpent',
        zone: { range: 15, radius: 7.5, seconds: 8, every: 0.5, after: 1.2, hit: { damage: [22, 33, 44, 55] } } },
    },
  },
  caelia: {
    name: 'Caelia', title: 'the Lightbearer', role: 'Support', about: 'An angel who arrives exactly in time',
    hp: 520, damage: 35, attackEvery: 1, range: 4.8, speed: 12.6,
    abilities: {
      q: { name: 'Sunlance', kind: 'instant', takes: 1.2, about: 'Hurl your burning lance through everyone in its way, and draw a new one from the heavens', color: 0xff9a2a, mana: 30, cooldown: quick, windup: 0.45, look: 'lance',
        shape: { kind: 'shot', range: 20, width: 2.2, speed: 44, pierce: true }, hit: { damage: [45, 75, 105, 135] } },
      w: { name: 'Grace', kind: 'buff', takes: 1, about: 'Heal a friend or yourself and quicken their step', color: 0xfff4c8, mana: 45, cooldown: [13, 12, 11, 10], look: 'grace',
        gives: { friend: 20 }, boost: { seconds: 2.5, heal: [70, 105, 140, 175], speed: 0.2 } },
      e: { name: 'Glide', kind: 'instant', takes: 1.05, about: 'Rise into the air and swoop down lance first, dazzling those you land beside', color: 0xffffff, mana: 40, cooldown: escape, windup: 0.5, look: 'swoop',
        dash: [11, 12, 13, 14], shape: { kind: 'nova', radius: 5 }, hit: { damage: [30, 50, 70, 90], weak: { by: 0.12, seconds: 2.5 }, slow: { by: 0.25, seconds: 1.5 } } },
      r: { name: 'Intervention', kind: 'buff', takes: 1.45, about: 'For a moment almost nothing can harm a friend or you, and nothing can hold them', color: 0xffd86a, mana: 100, cooldown: ultimate,
        gives: { friend: 24 }, boost: { seconds: 3, heal: [120, 180, 240, 300], tough: 0.8, immune: true } },
    },
  },
  vorgath: {
    name: 'Vorgath', title: 'the Crimson Count', role: 'Fighter', about: 'Every wound he gives closes one of his own',
    hp: 580, damage: 38, attackEvery: 0.95, drains: true, range: 7, speed: 12.4,
    abilities: {
      q: { name: 'Sanguine Kiss', kind: 'instant', takes: 0.95, look: 'blood', bites: [0.35, 0.6, 0.85], about: 'Hold out your cane and draw the blood of one enemy into its stone', color: 0xff3a5a, mana: 25, cooldown: [7, 6.5, 6, 5.5],
        shape: { kind: 'one', range: 9.5 }, hit: { damage: [45, 72, 99, 126], drain: 0.5 } },
      w: { name: 'Blood Pool', kind: 'channeled', takes: 2, look: 'pool', about: 'Melt into a pool of blood that slides away and is hard to hurt, and rise from it again', color: 0xa01a2a, mana: 45, cooldown: [20, 18, 16, 14],
        gives: 'self', boost: { seconds: 2, tough: 0.7, speed: 0.3, immune: true }, zone: { range: 0, radius: 4.5, seconds: 2, every: 0.5, hit: { damage: [14, 22, 30, 38], slow: { by: 0.3, seconds: 0.7 } } } },
      e: { name: 'Swooping Bat', kind: 'instant', takes: 0.85, windup: 0.4, look: 'bat', about: 'A great bat swoops down from the sky and tears through a line of enemies', color: 0x8a3a5a, mana: 35, cooldown: basic,
        shape: { kind: 'shot', range: 18, width: 3.6, speed: 30, pierce: true }, hit: { damage: [50, 82, 114, 146] } },
      r: { name: 'Crimson Feast', kind: 'instant', takes: 1.75, look: 'feast', pounce: { reach: 14, off: 0.2, down: 0.5, holds: 1 }, bites: [0.58, 0.85, 1.12, 1.4], about: 'Leap to the nearest enemy, wardens first, and drink from them while the blood of everyone around flows to your cane', color: 0xe00a2a, mana: 100, cooldown: ultimate,
        shape: { kind: 'nova', radius: 9 }, hit: { damage: [120, 180, 240, 300], drain: 0.5, weak: { by: 0.12, seconds: 3 } } },
    },
  },
} satisfies Record<string, Warden>;
export type WardenId = keyof typeof WARDENS;
export const WARDEN_IDS = Object.keys(WARDENS) as WardenId[];
/** A warden for everyone: what they chose, and for the rest a random one that nobody has. */
export function draft(chosen: ReadonlyArray<WardenId | null>, random = Math.random): WardenId[] {
  const free = WARDEN_IDS.filter((id) => !chosen.includes(id));
  return chosen.map((id) => id ?? free.splice(Math.floor(random() * free.length), 1)[0]);
}
export const wardenOf = (id: WardenId): Warden => WARDENS[id];
/** What an ability costs at a rank. */
export const manaOf = (a: Ability, rank: number) => a.mana - (a.cheaper ?? 0) * (Math.max(1, rank) - 1);

/** How much of the time between two attacks goes into the swing, and into coming back from it. Who shoots or throws is free to walk once it has left them. */
export const SWING = { before: 0.4, after: 0.25 };
/** The same for a gun with two barrels, whose second shot comes at half the time. */
export const SWING_TWICE = { before: 0.3, after: 0.12 };

/** Whether their attack crosses a distance, and isn't a blow. */
export const fromAfar = (id: WardenId) => WARDENS[id].range > 5 && !(WARDENS[id] as Warden).stabs;

/** Rules that the ideas turn on. See ideas.ts. */
export const RULES = {
  /** Whoever is slowed can't use a movement ability. */
  slowsHold: false,
  /** Whoever uses an ability stands still until it is done, unless it is instant, `roams` or `frees` them sooner. */
  standStill: false,
  /** A warden's attack takes time, holds them where they are and always runs to its end. No ability can start during it, nor the other way round. See runSwing(). */
  swings: false,
  /** A warden with nothing to do only attacks whoever is near if their player has turned that on. */
  asksToAttack: false,
};

/** Summoned creatures. Each rank after the first adds a third to their health and damage. */
export const PETS = {
  wolf: { hp: 170, damage: 15, attackEvery: 0.9, range: 1.4, speed: 14, radius: 0.8, aggro: 14, bounty: 5 },
  carnation: { hp: 190, damage: 12, attackEvery: 1.2, range: 1.4, speed: 9, radius: 0.9, aggro: 13, bounty: 5 },
} satisfies Record<PetKind, object>;
export const PET_GROWTH = 1 / 3;

const list = (v: readonly number[], unit = '') => (new Set(v).size === 1 ? `${v[0]}${unit}` : `${v.join(' / ')}${unit}`);
const title = (v: string) => `${v[0].toUpperCase()}${v.slice(1)}`;
const percent = (v: number) => `${Math.round(v * 100)}%`;
/** Such as " (+80% bonus AD)", or with what someone has, " (+80% bonus AD, now 24)". */
const shareText = (c: Scale | undefined, m?: Might) => {
  if (!c) return '';
  const parts = [...(c.ad ? [`+${percent(c.ad)} bonus AD`] : []), ...(c.ap ? [`+${percent(c.ap)} AP`] : [])].join(' ');
  const now = m ? (c.ad ?? 0) * m.ad + (c.ap ?? 0) * m.ap : 0;
  return parts && ` (${parts}${now ? `, now +${Math.round(now * 10) / 10}` : ''})`;
};
const hitText = (h: Hit, m?: Might, every?: number): string[] => {
  const out: string[] = [];
  const kind = h.deals ? `${title(h.deals)} damage` : 'Damage';
  if (h.damage) out.push(`${kind} ${list(h.damage)}${shareText(h.scale, m)}${every ? ` every ${every} s` : ''}`);
  if (h.share) out.push(`${h.deals ? `${title(h.deals)} damage, ` : ''}${percent(h.share)} of their full health${h.damage ? '' : shareText(h.scale, m)}`);
  if (h.missing) out.push(`plus ${list(h.missing.map((v) => Math.round(v * 100)), '%')} of the health they are missing`);
  if (h.below) out.push(`kills below ${percent(h.below)} health`);
  if (h.burn) out.push(`${list(h.burn.each)}${shareText(h.burn.scale, m)} more each second for ${h.burn.seconds} s`);
  if (h.stun) out.push(`stuns ${list(h.stun, ' s')}`);
  if (h.root) out.push(`roots ${list(h.root, ' s')}`);
  if (h.silence) out.push(`silences ${list(h.silence, ' s')}`);
  if (h.slow) out.push(`slows by ${percent(h.slow.by)}${RULES.slowsHold ? ' and stops movement abilities' : ''}`);
  if (h.weak) out.push(`they take ${percent(h.weak.by)} more damage`);
  if (h.push) out.push(h.push > 0 ? 'knocks back' : 'pulls in');
  if (h.drain) out.push(`heals you for ${percent(h.drain)} of it`);
  return out;
};
const boostText = (b: Boost, c: Ability['scales'], m?: Might): string[] => {
  const out: string[] = [];
  if (b.heal) out.push(`Heals ${list(b.heal)}${shareText(c?.heal, m)}`);
  if (b.shield) out.push(`shield of ${list(b.shield)}${shareText(c?.shield, m)}`);
  if (b.plate) out.push(`stone shell of ${list(b.plate.each)}${shareText(c?.shield, m)} that lasts until it is used up, ${b.plate.most} times that at most`);
  if (b.regen) out.push(`heals ${list(b.regen)}${shareText(c?.regen, m)} each second`);
  if (b.tough) out.push(`${percent(b.tough)} less damage taken`);
  if (b.speed) out.push(`${percent(b.speed)} faster walking`);
  if (b.might) out.push(`${list(b.might)} bonus AD`);
  if (b.rage) out.push(`${percent(b.rage)} harder attacks`);
  if (b.frenzy) out.push(`${percent(b.frenzy)} faster attacks`);
  if (b.each) out.push(`each attack does ${list(b.each)}${shareText(c?.each, m)} more`);
  if (b.leech) out.push(`attacks heal you for ${percent(b.leech)}`);
  if (b.immune) out.push('can\'t be stunned, held or slowed');
  if (b.lasts) out.push(`for ${list(b.lasts, ' s')}`);
  else if (b.seconds > 1 && !b.plate) out.push(`for ${b.seconds} s`);
  if (b.next) out.push(`your next attack or ability within ${b.next.seconds} s does ${list(b.next.damage)}${shareText(c?.next, m)} more to the first enemy it hits`);
  return out;
};
/** The numbers behind an ability, in words. With what a warden's items bring, also what that adds now. */
export function abilityFacts(a: Ability, m?: Might): string {
  const facts = [
    ...(a.shape?.kind === 'shot' && a.shape.fan ? [`${a.shape.fan.count} arrows`] : []),
    ...(a.hit ? hitText(a.hit, m) : []), ...(a.zone?.hit ? hitText(a.zone.hit, m, a.zone.every) : []), ...(a.boost ? boostText(a.boost, a.scales, m) : []),
    ...(a.zone?.boost ? boostText(a.zone.boost, a.scales, m) : []), ...(a.zone ? [`lasts ${a.zone.seconds} s`] : []),
    ...(a.dash ?? a.blink ? [`distance ${list((a.dash ?? a.blink)!)}`] : []),
    ...(a.pounce ? [`leaps up to ${a.pounce.reach} and stuns the one it lands on for ${a.pounce.holds} s`] : []),
    ...(a.summon ? [`${list(a.summon.count)} for ${a.summon.seconds} s, stronger with each rank${a.scales?.pets ? `, and each of their attacks does more${shareText(a.scales.pets, m)}` : ''}`] : []),
    ...(a.combo && a.combo.bash.hit.damage ? [`the bash does ${list(a.combo.bash.hit.damage)}${shareText(a.combo.bash.hit.scale, m)}`] : []),
    ...(a.extra ? [`${a.extra}${a.eats ? shareText(a.scales?.heal, m) : ''}`] : []),
  ].join(', ');
  const how = a.kind === 'regular' ? 'Regular cast' : a.kind === 'instant' && RULES.standStill ? 'Instant, usable while walking' : '';
  const kind = how || `${a.kind[0].toUpperCase()}${a.kind.slice(1)}${a.kind === 'channeled' ? `, ${a.takes} s` : ''}`;
  return `${kind}. ${facts[0].toUpperCase()}${facts.slice(1)}. ${list(([1, 2, 3, 4] as const).map((r) => manaOf(a, r)))} mana, ${list(a.cooldown, ' s')} wait`;
}


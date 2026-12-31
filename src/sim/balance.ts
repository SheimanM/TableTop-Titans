// Every tunable number in the game rules lives here, except the wardens' own in wardens.ts.

import { SLOTS, SPELL_RANKS } from './wardens';

export const TICK_RATE = 20;
export const DT = 1 / TICK_RATE;

export const RESOURCES = ['food', 'wood', 'gold'] as const;
export type Resource = (typeof RESOURCES)[number];
export type Stock = Record<Resource, number>;

export const START_STOCK: Stock = { food: 200, wood: 300, gold: 100 };
export const cost = (food: number, wood: number, gold: number): Stock => ({ food, wood, gold });

/** What all wardens share. Health, damage and speed differ, and are in wardens.ts. */
export const HERO = {
  radius: 1.8, dashSpeed: 50, respawn: 8,
  /** Extra seconds of respawn for each minute the match has run, up to the limit. */
  respawnPerMinute: 2, respawnMax: 45, bounty: 100, carry: 40, gatherPerSecond: 4,
  /** Drawn this many times the size of the original model. */
  scale: 2,
  regen: 5, // health per second, everywhere
  mana: 200, manaRegen: 3,
};

export const WORKER = {
  hp: 120, damage: 0, attackEvery: 1, range: 0, speed: 10, radius: 0.6,
  aggro: 0, carry: 25, gatherPerSecond: 3,
  startCount: 3, max: 8, trainSeconds: 8,
  cost: cost(50, 0, 0),
};

export const GOBLIN = {
  hp: 220, damage: 16, attackEvery: 1.2, range: 1.4, speed: 7, radius: 0.7,
  aggro: 8, leash: 17, bounty: 15,
};

/** The first boss. Meant for two heroes, or one with upgrades. `buff` goes to the whole team that kills it. */
export const OGRE = {
  hp: 1800, damage: 48, attackEvery: 1.6, range: 2.4, speed: 6.5, radius: 3.2,
  scale: 2,
  aggro: 8, leash: 17, bounty: 150, buff: 'ogre',
} as const;

/** Everyone who can turn up at the boss camp. A new one needs its numbers here, experience in XP and a model in view/models.ts. */
export const BOSSES = { ogre: OGRE };
export type BossKind = keyof typeof BOSSES;
export const isBoss = (kind: string): kind is BossKind => Object.hasOwn(BOSSES, kind);
/** The camp in the lake at the centre of the map. */
export const BOSS_CAMP = {
  /** Bosses arrive in this order, and after the last it starts again from the first. The first one is there when the match begins. */
  queue: ['ogre'] as readonly BossKind[],
  /** Every this many seconds on the match clock the next boss arrives, unless the last one is still alive. */
  every: 120,
  /** Gems for the team that kills one. They buy tower kits. */
  gems: 1,
};

/** Holds a gold fort with the lookouts. Meant for a warden with a few levels, or two. */
export const BRUTE = {
  hp: 1000, damage: 38, attackEvery: 1.4, range: 2, speed: 7, radius: 1.5,
  aggro: 12, leash: 30, bounty: 40,
};
/** Archers on the palisade of a gold fort. They never leave it, and they change sides with the fort. */
export const LOOKOUT = {
  hp: 260, damage: 18, attackEvery: 1.6, range: 17, speed: 0, radius: 0.7,
  aggro: 17, leash: 99, bounty: 10,
};

/** Who can wait at an experience camp. The map says for each camp who and how many, by their places in this list, so only add at the end. */
export const XP_FOES = ['goblin', 'raider', 'wolfrider', 'axethrower', 'brute', 'mauler'] as const;
export const XP_CAMP = {
  /** Clearing one pays this many times what its enemies were worth, on top of them, to each warden of the team this close to it. */
  bonus: 1, reach: 40,
  /** The most of one kind at a camp. */
  most: 6,
};

/** A cleared camp fills up again after this long, unless someone captures it first. */
export const CAMP_RESPAWN = 75;
/** Guards return this long after a captured camp is broken. Nobody can capture it again before that. */
export const GUARDS_RETURN = 30;
/** Workers stay away from nodes with living camp monsters this close. */
export const GUARD_RADIUS = 14;

/** Small nodes are quick to gather and run out for good. */
export const NODE = {
  food: { amount: 300, radius: 1.5 },
  wood: { amount: 120, radius: 1.0 },
  gold: { amount: 600, radius: 2.0 },
};
/** Large nodes never run out, but filling up at one goes at this share of the usual speed. */
export const LARGE_NODE = { speed: 0.5, radius: { food: 3, wood: 2.8, gold: 3.6 } };

export const BASE_RADIUS = 9;
/** Heroes return to life at their fountain. It restores this share of health and mana each second. */
export const FOUNTAIN = { reach: 16, heal: 0.12 };
/** Seconds a hero must stand still, unhurt, to be sent back to the fountain. */
export const RECALL_SECONDS = 6;

/** How far each thing sees, for its whole team. High ground blocks the view. */
export const SIGHT = { hero: 38, soldier: 28, worker: 22, building: 34, unfinished: 14 };
/** Seconds a hero in tall grass can be seen after striking someone. */
export const REVEAL_SECONDS = 2;

// ---------------------------------------------------------------- lane units

/** One order brings a whole squad, for one price. Bounty and experience are for each soldier in it. */
export const SOLDIERS = {
  footman: {
    name: 'Footman', about: 'Strong against archers', hp: 240, damage: 15, attackEvery: 1, range: 1.2, speed: 8, radius: 0.8,
    aggro: 13, bounty: 2, xp: 5, squad: 4, trainSeconds: 8, cost: cost(30, 0, 20),
  },
  spearman: {
    name: 'Spearman', about: 'Strong against footmen', hp: 220, damage: 15, attackEvery: 1.1, range: 2.6, speed: 8, radius: 0.8,
    aggro: 13, bounty: 2, xp: 5, squad: 4, trainSeconds: 8, cost: cost(25, 30, 0),
  },
  archer: {
    name: 'Archer', about: 'Strong against spearmen', hp: 150, damage: 17, attackEvery: 1.3, range: 13, speed: 8, radius: 0.7,
    aggro: 16, bounty: 2, xp: 5, squad: 4, trainSeconds: 9, cost: cost(15, 35, 10),
  },
  cavalry: {
    name: 'Cavalry', about: 'Strong against all foot soldiers. Weak against wardens and towers',
    hp: 480, damage: 24, attackEvery: 1, range: 1.6, speed: 12, radius: 1.1,
    aggro: 15, bounty: 4, xp: 9, squad: 4, trainSeconds: 14, cost: cost(60, 0, 70),
  },
  /** Only attacks buildings. */
  ram: {
    name: 'Ram', about: 'Only attacks buildings', hp: 650, damage: 150, attackEvery: 2.4, range: 1.2, speed: 6, radius: 1.4,
    aggro: 16, bounty: 20, xp: 35, squad: 1, trainSeconds: 18, cost: cost(0, 80, 50),
  },
  // Hired at mercenary camps, for gold alone and without any training. Each does the work of several ordinary soldiers.
  wolfrider: {
    name: 'Wolf rider', about: 'Fast, and hits hard up close', hp: 1300, damage: 70, attackEvery: 1, range: 1.8, speed: 12.5, radius: 1.1,
    aggro: 15, bounty: 10, xp: 20, squad: 2, trainSeconds: 0, cost: cost(0, 0, 165),
  },
  axethrower: {
    name: 'Axe thrower', about: 'Heavy blows from a distance. Has Flak, so it can hit what flies', hp: 800, damage: 78, attackEvery: 1.3, range: 12, speed: 8, radius: 0.9,
    aggro: 16, bounty: 10, xp: 20, squad: 2, trainSeconds: 0, cost: cost(0, 0, 180),
  },
  mauler: {
    name: 'Ogre mauler', about: 'One huge fighter who soaks up damage', hp: 3900, damage: 150, attackEvery: 1.5, range: 2.2, speed: 7, radius: 1.7,
    aggro: 14, bounty: 25, xp: 45, squad: 1, trainSeconds: 0, cost: cost(0, 0, 195),
  },
  bogwitch: {
    name: 'Bog witch', about: 'Heals wardens and soldiers around her', hp: 1800, damage: 65, attackEvery: 1.3, range: 11, speed: 8, radius: 0.9,
    aggro: 15, bounty: 20, xp: 40, squad: 1, trainSeconds: 0, cost: cost(0, 0, 170),
  },
  frostmage: {
    name: 'Frost mage', about: 'Ice bolts that burst and slow everyone they reach. Has Flak, so it can hit what flies', hp: 700, damage: 46, attackEvery: 1.4, range: 12, speed: 8, radius: 0.8,
    aggro: 16, bounty: 10, xp: 20, squad: 2, trainSeconds: 0, cost: cost(0, 0, 185),
  },
  sapper: {
    name: 'Goblin sapper', about: 'Only attacks buildings. Runs into one and blows up, along with everyone beside it', hp: 420, damage: 200, attackEvery: 1, range: 1.2, speed: 11, radius: 0.7,
    aggro: 14, bounty: 7, xp: 13, squad: 5, trainSeconds: 0, cost: cost(0, 0, 150),
  },
  hurler: {
    name: 'Boulder hurler', about: 'Throws rocks from very far away. Strong against buildings and crowds', hp: 1400, damage: 120, attackEvery: 3, range: 19, speed: 6.5, radius: 1.5,
    aggro: 21, bounty: 25, xp: 45, squad: 1, trainSeconds: 0, cost: cost(0, 0, 200),
  },
  golem: {
    name: 'Stone golem', about: 'Slow. Its slams hit everyone around it and stun them briefly', hp: 3200, damage: 85, attackEvery: 2.4, range: 2.2, speed: 6, radius: 1.6,
    aggro: 13, bounty: 25, xp: 45, squad: 1, trainSeconds: 0, cost: cost(0, 0, 210),
  },
  stalker: {
    name: 'Night stalker', about: 'Hunts wardens before anyone else, and hits them harder', hp: 1100, damage: 65, attackEvery: 0.9, range: 1.6, speed: 12, radius: 0.9,
    aggro: 17, bounty: 10, xp: 20, squad: 2, trainSeconds: 0, cost: cost(0, 0, 175),
  },
  drummer: {
    name: 'War drummer', about: 'Soldiers around the drum hit harder and march faster', hp: 2300, damage: 60, attackEvery: 1.2, range: 2, speed: 8, radius: 1.1,
    aggro: 13, bounty: 20, xp: 40, squad: 1, trainSeconds: 0, cost: cost(0, 0, 160),
  },
  shieldbearer: {
    name: 'Shieldbearer', about: 'Takes half damage from towers, arrows and anything else that flies', hp: 1700, damage: 48, attackEvery: 1.1, range: 1.8, speed: 8, radius: 1.1,
    aggro: 14, bounty: 10, xp: 20, squad: 2, trainSeconds: 0, cost: cost(0, 0, 175),
  },
  drake: {
    name: 'Fire drake', about: 'Flies, so only towers and those with Flak can hurt it. Its fire burns everyone near the target. Has Flak itself', hp: 1900, damage: 55, attackEvery: 1.5, range: 7, speed: 8.5, radius: 1.5,
    aggro: 15, bounty: 25, xp: 45, squad: 1, trainSeconds: 0, cost: cost(0, 0, 200),
  },
  /** Holds a raider camp while it is neutral, and rides out against enemy camps for whoever captures it. Can't be trained. */
  raider: {
    name: 'Raider', about: 'Breaks captured camps', hp: 420, damage: 28, attackEvery: 1, range: 1.6, speed: 10.5, radius: 0.9,
    aggro: 8, bounty: 15, xp: 15, squad: 4, trainSeconds: 0, cost: cost(0, 0, 0),
  },
};
export type SoldierKind = keyof typeof SOLDIERS;
/** Everyone who can be hired. */
export const MERCS = [
  'wolfrider', 'axethrower', 'mauler', 'bogwitch', 'frostmage', 'sapper', 'hurler', 'golem', 'stalker', 'drummer', 'shieldbearer', 'drake',
] as const satisfies readonly SoldierKind[];
export type MercKind = (typeof MERCS)[number];
/** Each player brings this many kinds of them to a match, and can hire only those. */
export const LOADOUT = 3;
export const FIRST_MERCS: readonly MercKind[] = ['wolfrider', 'axethrower', 'mauler'];
/** Whether this is a loadout: the right number, all of them real, and nobody twice. */
export const isLoadout = (raw: unknown): raw is MercKind[] =>
  Array.isArray(raw) && raw.length === LOADOUT && raw.every((k, i) => (MERCS as readonly unknown[]).includes(k) && raw.indexOf(k) === i);
/** A loadout for everyone: what they chose, and three random ones for the rest. */
export function draftMercs(chosen: ReadonlyArray<readonly MercKind[] | null>, random = Math.random): MercKind[][] {
  return chosen.map((mine) => {
    if (mine) return [...mine];
    const free = [...MERCS];
    return Array.from({ length: LOADOUT }, () => free.splice(Math.floor(random() * free.length), 1)[0]);
  });
}
/** What a mercenary's blows and presence do on top. Lasting effects are the same ones abilities use. */
export interface Knack {
  /** The blow also reaches everyone this close to the target, or to whoever strikes when `around` is set, for this share of the damage. */
  splash?: { reach: number; share: number; around?: boolean };
  slow?: { power: number; seconds: number };
  stun?: number;
  burn?: { each: number; seconds: number };
  /** Times the damage against buildings. */
  siege?: number;
  /** Their first blow is their last. */
  blast?: boolean;
  /** Picks wardens over everyone else. */
  hunts?: boolean;
  /** Attacks nothing but buildings, like a ram. */
  razes?: boolean;
  /** In the air: only towers and those with Flak can hurt it, and nothing on the ground is in its way. */
  flies?: boolean;
  /** Can hurt what flies. Wardens who fight from afar can too, with everything they do. */
  flak?: boolean;
  /** The share of damage from afar that never reaches them. */
  wards?: number;
  /** Given to friends this close. Several of the same kind don't add up. */
  aura?: { reach: number; regen?: number; rage?: number; speed?: number };
}
export const KNACKS: Partial<Record<string, Knack>> = {
  ram: { razes: true },
  bogwitch: { aura: { reach: 12, regen: 45 } },
  axethrower: { flak: true },
  frostmage: { flak: true, splash: { reach: 3, share: 0.35 }, slow: { power: 0.35, seconds: 2 } },
  sapper: { splash: { reach: 4.5, share: 0.7, around: true }, siege: 2, blast: true, razes: true },
  hurler: { splash: { reach: 3.5, share: 0.6 }, siege: 1.8 },
  golem: { splash: { reach: 4.5, share: 1, around: true }, stun: 0.5 },
  stalker: { hunts: true },
  drummer: { aura: { reach: 13, rage: 0.25, speed: 0.15 } },
  shieldbearer: { wards: 0.5 },
  drake: { flies: true, flak: true, splash: { reach: 4, share: 0.5 }, burn: { each: 10, seconds: 3 } },
};
/** The ones that guard experience camps are weaker than those for hire. */
export const WILD: Partial<Record<string, typeof SOLDIERS.wolfrider>> = {
  wolfrider: { ...SOLDIERS.wolfrider, hp: 900, damage: 48 },
  axethrower: { ...SOLDIERS.axethrower, hp: 550, damage: 55 },
  mauler: { ...SOLDIERS.mauler, hp: 2400, damage: 95 },
};
/** How many times harder an attacker hits a kind of unit. Anything not listed is 1. */
export const COUNTERS: Record<string, Record<string, number>> = {
  footman: { archer: 1.75 },
  archer: { spearman: 1.75 },
  spearman: { footman: 1.75 },
  cavalry: { footman: 1.75, archer: 1.75, spearman: 1.75 },
  stalker: { hero: 1.5 },
  hero: { cavalry: 1.75 },
  tower: { cavalry: 2 },
};
export const counter = (by: string, target: string) => COUNTERS[by]?.[target] ?? 1;

/** Lane units each player may have at once to begin with, counting those in training and those waiting for the next wave. Mercenaries come on top. */
export const ARMY_MAX = 24;
/** What each further level of a barracks costs, and what it brings: more soldiers in a squad for the same price, and room for a bigger army, up to `most`. */
export const LEVELS = { costs: [cost(0, 150, 100), cost(0, 250, 200)], squad: 2, room: 6, most: 48 };
/** What workers and wardens bring home is worth this much more every minute, up to `most` times as much. */
export const INCOME = { perMinute: 0.1, most: 2 };
export const QUEUE_MAX = 5;

// ---------------------------------------------------------------- buildings

interface BuildingStats {
  name: string; about: string; hp: number; radius: number; cost: Stock; buildSeconds: number;
  trains: SoldierKind[]; damage: number; range: number; attackEvery: number; bounty: number;
}
const plain = { trains: [] as SoldierKind[], damage: 0, range: 0, attackEvery: 1, bounty: 60 };
export const BUILDINGS = {
  keep: {
    ...plain, name: 'Keep', about: 'Lose this and you lose the match', hp: 5000, radius: BASE_RADIUS,
    cost: cost(0, 0, 0), buildSeconds: 0, damage: 45, range: 24, bounty: 0,
  },
  barracks: {
    ...plain, name: 'Barracks', about: 'Trains footmen, spearmen, archers and cavalry', hp: 1300, radius: 4.5,
    cost: cost(0, 150, 0), buildSeconds: 18, trains: ['footman', 'spearman', 'archer', 'cavalry'],
  },
  workshop: {
    ...plain, name: 'Workshop', about: 'Trains rams that break buildings', hp: 1200, radius: 4.5,
    cost: cost(0, 180, 100), buildSeconds: 24, trains: ['ram'],
  },
  tower: {
    ...plain, name: 'Tower', about: 'Shoots nearby enemies. Goes in a large or small stone circle', hp: 1400, radius: 2.6,
    cost: cost(0, 100, 60), buildSeconds: 16, damage: 32, range: 22, bounty: 100,
  },
  /** Stands at each base gate and halfway along each lane from the start. It can't be built. */
  wizard: {
    ...plain, name: 'Wizard tower', about: 'Drops meteors on anyone near it, and gate towers guard the keep too. Step out of the red circle', hp: 1500, radius: 3,
    cost: cost(0, 0, 0), buildSeconds: 0, range: 27, attackEvery: 10, bounty: 150,
  },
  storehouse: {
    ...plain, name: 'Storehouse', about: 'Workers drop resources here, so trips are shorter', hp: 800, radius: 3.4,
    cost: cost(0, 90, 0), buildSeconds: 12,
  },
  // Captured, never built. See CAMPS in map.ts.
  mercs: {
    ...plain, name: 'Mercenary camp', about: 'Hire strong soldiers here for gold. The enemy can break it, which brings its guards back', hp: 900, radius: 3,
    cost: cost(0, 0, 0), buildSeconds: 0,
  },
  raiders: {
    ...plain, name: 'Raider camp', about: 'Send a raiding party against a camp the enemy has captured, to turn it neutral again', hp: 900, radius: 3,
    cost: cost(0, 0, 0), buildSeconds: 0,
  },
  supplies: {
    ...plain, name: 'Resource camp', about: 'Paid your team when you captured it. The enemy can break it, and then its guards bring new supplies', hp: 900, radius: 3,
    cost: cost(0, 0, 0), buildSeconds: 0,
  },
  guardhouse: {
    ...plain, name: 'Guardhouse', about: 'Holds the gold fort. Its mine pays your team as long as the guardhouse is yours', hp: 1800, radius: 3.2,
    cost: cost(0, 0, 0), buildSeconds: 0, bounty: 100,
  },
} satisfies Record<string, BuildingStats>;
/** Halfway wizard towers: a hero alone with their team inside the circle this long claims one. */
export const CLAIM = { range: 12.5, seconds: 8 };
/** The same for a mercenary, raider or resource camp, once its guards are dead. */
export const CAPTURE = { range: 9, seconds: 5 };
/** Bands a mercenary camp has for hire, whichever they are. All of them are back this many seconds after the first one left. */
export const HIRES = { charges: 3, seconds: 180 };
/** How many times the usual gold it takes to have a band march at once instead of with the next wave. */
export const RUSH = { price: 1.5 };
export const rushCost = (k: SoldierKind): Stock => ({ ...SOLDIERS[k].cost, gold: Math.round((SOLDIERS[k].cost.gold * RUSH.price) / 5) * 5 });
/**
 * Everyone's soldiers set out at the same moments from in front of their keep: every `every` seconds at first,
 * and every `later` seconds once the match is `after` seconds old.
 * Until they meet someone they all walk at one speed, so that a wave arrives together.
 */
export const WAVE = { every: 30, later: 20, after: 600, pace: 8, wide: 6 };
/** Seconds before a raider camp has another party. */
export const RAID_WAIT = 90;
/** What a resource camp pays the team that captures it, all at once. */
export const SUPPLIES: Stock = { food: 250, wood: 250, gold: 200 };
/** Guards return with new supplies this long after a captured resource camp is broken. */
export const SUPPLIES_RETURN = 120;
/** What a gold fort pays its team, and how often. */
export const FORT_GOLD = { amount: 10, seconds: 5 };
export type BuildingKind = keyof typeof BUILDINGS;
export const BUILDABLE = ['barracks', 'tower', 'storehouse', 'workshop'] as const satisfies readonly BuildingKind[];
/** Clear ground kept between two buildings, so units can always get past. */
export const BUILD_GAP = 3.5;

/** The wizard tower's spell. It lands where the target was standing when it was cast. */
export const METEOR = {
  delay: 1.4, radius: 6,
  /** Wizards also reach anyone this close to their keep, however far away they stand. */
  keepRange: 26,
  /** Share of a hero's full health. Everyone else caught in it dies. */
  heroShare: 0.3,
};

// ---------------------------------------------------------------- hero levels and spells

/** What each warden's four abilities do is in wardens.ts. */
export const LEVEL_MAX = SLOTS.length * SPELL_RANKS;
/** Experience to go from this level to the next. */
export const xpToNext = (level: number) => 50 + 35 * (level - 1);
export const XP = { worker: 10, goblin: 15, brute: 50, lookout: 15, ogre: 150, hero: 100, pet: 8 };
/** Share of the experience a player gets when their soldier or tower lands the final blow instead of their hero. */
export const XP_ARMY_SHARE = 0.5;

// ---------------------------------------------------------------- items and buffs

/** Where a warden wears things, one in each place, in the order they are shown. */
export const BODY = ['head', 'chest', 'legs', 'feet', 'main', 'off'] as const;
export type BodySlot = (typeof BODY)[number];
export const BODY_NAMES: Record<BodySlot, string> = { head: 'Head', chest: 'Chest', legs: 'Legs', feet: 'Feet', main: 'Main-Hand', off: 'Off-Hand' };

/** What each level of something worn adds. `ad` and `ap` are attack damage and ability power, `heal` is health per second and `speed` a share of walking speed. */
export interface Gains { ad?: number; ap?: number; armor?: number; resist?: number; health?: number; heal?: number; speed?: number }
interface GearFacts { slot: BodySlot; name: string; about: string; gives: Gains; base: Stock }
const gear = (slot: BodySlot, name: string, about: string, gives: Gains, base: Stock): GearFacts => ({ slot, name, about, gives, base });
/** Bought at the shop in the own fountain. Buying the same again raises its level, and another for the same place takes over from it. */
export const GEAR = {
  helm: gear('head', 'Helm', '+150 health and faster healing', { health: 150, heal: 3 }, cost(120, 0, 30)),
  armor: gear('chest', 'Armor', '+20 armor', { armor: 20 }, cost(0, 65, 50)),
  cloak: gear('chest', 'Cloak', '+20 magic resistance', { resist: 20 }, cost(0, 65, 50)),
  greaves: gear('legs', 'Greaves', '+15 armor', { armor: 15 }, cost(0, 50, 35)),
  leggings: gear('legs', 'Woven leggings', '+15 magic resistance', { resist: 15 }, cost(0, 50, 35)),
  boots: gear('feet', 'Boots', '+7% walking speed', { speed: 0.07 }, cost(60, 40, 30)),
  sword: gear('main', 'Sword', '+10 attack damage', { ad: 10 }, cost(50, 0, 80)),
  staff: gear('main', 'Staff', '+25 ability power', { ap: 25 }, cost(50, 0, 80)),
  runeblade: gear('main', 'Runeblade', '+10 attack damage, +20 ability power', { ad: 10, ap: 20 }, cost(75, 0, 120)),
  dagger: gear('off', 'Dagger', '+5 attack damage', { ad: 5 }, cost(30, 0, 40)),
  orb: gear('off', 'Orb', '+12 ability power', { ap: 12 }, cost(30, 0, 40)),
  shield: gear('off', 'Shield', '+10 armor, +10 magic resistance', { armor: 10, resist: 10 }, cost(0, 45, 30)),
};
export type GearKind = keyof typeof GEAR;
export const GEAR_KINDS = Object.keys(GEAR) as GearKind[];
export const GEAR_MAX = 4;
/** What the next level costs, for something of this level. */
export function gearCost(kind: GearKind, level: number): Stock {
  const b = GEAR[kind].base;
  return { food: b.food * (level + 1), wood: b.wood * (level + 1), gold: b.gold * (level + 1) };
}
/** The share of everything paid for something that comes back when another takes its place. */
export const TRADE_IN = 0.5;
export function tradeIn(kind: GearKind, level: number): Stock {
  const [b, n] = [GEAR[kind].base, (level * (level + 1)) / 2 * TRADE_IN];
  return { food: Math.floor(b.food * n), wood: Math.floor(b.wood * n), gold: Math.floor(b.gold * n) };
}

/** Every warden has one of each, for nothing. An empty one fills up again by itself. */
export const POTIONS = [
  { kind: 'health', name: 'Health potion', about: 'Restores 20% of your health over 5 seconds', share: 0.2, seconds: 5, refill: 60, color: 0xe0405a },
  { kind: 'mana', name: 'Mana potion', about: 'Restores 30% of your mana over 5 seconds', share: 0.3, seconds: 5, refill: 60, color: 0x4a8cff },
] as const;

/** Bought with gems, and carried in the slot for consumables. Whoever carries one can use it on a tower of their team nearby, which spends it. */
export const TOWER_KIT = {
  name: 'Tower kit', about: 'Use it on one of your towers', gems: 1,
  /** How much more health and damage each one gives, as a share of what the tower started with, and how many one tower can take. */
  health: 0.4, damage: 0.3, most: 2,
  /** How near its wall to stand. */
  reach: 12,
  /** The most one warden can carry. */
  stack: 5,
};
export type ItemKind = GearKind | 'kit';
export const ITEM_KINDS: readonly ItemKind[] = [...GEAR_KINDS, 'kit'];

/** Three-goblin camps each give one of the first three to the hero who clears them. The last is the ogre's, see BOSSES. */
export const BUFFS = {
  armor: { name: 'Stone skin', about: '25% less damage taken', seconds: 90, color: 0xff8a3a },
  haste: { name: 'Haste', about: '+25% walking speed', seconds: 90, color: 0x4a8cff },
  power: { name: 'Power', about: '+30% damage', seconds: 90, color: 0x4fd06a },
  ogre: { name: "Ogre's might", about: '+30% damage and fast healing', seconds: 120, color: 0xff4a3a },
};
export type BuffKind = keyof typeof BUFFS;

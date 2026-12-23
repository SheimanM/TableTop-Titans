// Every tunable number in the game rules lives here.

export const TICK_RATE = 20;
export const DT = 1 / TICK_RATE;

export const RESOURCES = ['food', 'wood', 'gold'] as const;
export type Resource = (typeof RESOURCES)[number];
export type Stock = Record<Resource, number>;

export const START_STOCK: Stock = { food: 200, wood: 300, gold: 100 };
export const cost = (food: number, wood: number, gold: number): Stock => ({ food, wood, gold });

export const HERO = {
  hp: 600, damage: 45, attackEvery: 0.9, range: 1.8, speed: 12.5, radius: 1.8,
  aggro: 9, respawn: 8,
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

/** Waits in the lake at the centre of the map. Meant for two heroes, or one with upgrades. */
export const OGRE = {
  hp: 1800, damage: 48, attackEvery: 1.6, range: 2.4, speed: 6.5, radius: 3.2,
  scale: 2,
  aggro: 8, leash: 17, bounty: 150,
};

export const CAMP_RESPAWN = 75;
/** Workers stay away from nodes with living camp monsters this close. */
export const GUARD_RADIUS = 14;

export const NODE = {
  food: { amount: 300, regrow: 60, radius: 1.5 },
  wood: { amount: 120, regrow: 90, radius: 1.0 },
  gold: { amount: 600, regrow: 120, radius: 2.0 },
};
export const RICH_GOLD_AMOUNT = 1500;
/** Rich mines are gathered this many times faster. */
export const RICH_MULTIPLIER = 2;

export const BASE_RADIUS = 9;
/** Heroes return to life at their fountain. It restores this share of health and mana each second. */
export const FOUNTAIN = { range: 14, heal: 0.12 };
/** Seconds a hero must stand still, unhurt, to be sent back to the fountain. */
export const RECALL_SECONDS = 6;

/** How far each thing sees, for its whole team. High ground blocks the view. */
export const SIGHT = { hero: 38, soldier: 28, worker: 22, building: 34, unfinished: 14 };
/** Seconds a hero in tall grass can be seen after striking someone. */
export const REVEAL_SECONDS = 2;

// ---------------------------------------------------------------- lane units

export const SOLDIERS = {
  footman: {
    name: 'Footman', about: 'Strong against archers', hp: 240, damage: 15, attackEvery: 1, range: 1.2, speed: 8, radius: 0.8,
    aggro: 13, bounty: 8, xp: 20, trainSeconds: 8, cost: cost(30, 0, 20),
  },
  spearman: {
    name: 'Spearman', about: 'Strong against footmen', hp: 220, damage: 15, attackEvery: 1.1, range: 2.6, speed: 8, radius: 0.8,
    aggro: 13, bounty: 8, xp: 20, trainSeconds: 8, cost: cost(25, 30, 0),
  },
  archer: {
    name: 'Archer', about: 'Strong against spearmen', hp: 150, damage: 17, attackEvery: 1.3, range: 13, speed: 8, radius: 0.7,
    aggro: 16, bounty: 8, xp: 20, trainSeconds: 9, cost: cost(15, 35, 10),
  },
  cavalry: {
    name: 'Cavalry', about: 'Strong against all foot soldiers. Weak against heroes and towers',
    hp: 480, damage: 24, attackEvery: 1, range: 1.6, speed: 12, radius: 1.1,
    aggro: 15, bounty: 16, xp: 35, trainSeconds: 14, cost: cost(60, 0, 70),
  },
  /** Only attacks buildings. */
  ram: {
    name: 'Ram', about: 'Only attacks buildings', hp: 650, damage: 150, attackEvery: 2.4, range: 1.2, speed: 6, radius: 1.4,
    aggro: 16, bounty: 20, xp: 35, trainSeconds: 18, cost: cost(0, 80, 50),
  },
};
export type SoldierKind = keyof typeof SOLDIERS;
/** How many times harder an attacker hits a kind of unit. Anything not listed is 1. */
export const COUNTERS: Record<string, Record<string, number>> = {
  footman: { archer: 1.75 },
  archer: { spearman: 1.75 },
  spearman: { footman: 1.75 },
  cavalry: { footman: 1.75, archer: 1.75, spearman: 1.75 },
  hero: { cavalry: 1.75 },
  tower: { cavalry: 2 },
};
export const counter = (by: string, target: string) => COUNTERS[by]?.[target] ?? 1;

/** Lane units each player may have at once, counting those in training. */
export const ARMY_MAX = 16;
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
    ...plain, name: 'Tower', about: 'Shoots nearby enemies. Goes in a stone circle', hp: 1400, radius: 2.6,
    cost: cost(0, 100, 60), buildSeconds: 16, damage: 32, range: 22, bounty: 100,
  },
  /** Stands at each base gate from the start. It can't be built again. */
  wizard: {
    ...plain, name: 'Wizard tower', about: 'Drops meteors on anyone near it or near the keep. Step out of the red circle', hp: 1500, radius: 3,
    cost: cost(0, 0, 0), buildSeconds: 0, range: 27, attackEvery: 10, bounty: 150,
  },
  storehouse: {
    ...plain, name: 'Storehouse', about: 'Workers drop resources here, so trips are shorter', hp: 800, radius: 3.4,
    cost: cost(0, 90, 0), buildSeconds: 12,
  },
} satisfies Record<string, BuildingStats>;
export type BuildingKind = keyof typeof BUILDINGS;
export const BUILDABLE = ['barracks', 'tower', 'storehouse', 'workshop'] as const satisfies readonly BuildingKind[];
/** Clear ground needed around a building, so units can always get past. */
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

/** Four spells with four ranks each. Lists hold one number per rank. */
export const SPELLS = {
  cleave: {
    name: 'Cleave', about: 'Slash everyone in an arc in front of you',
    mana: 25, cooldown: [7, 6.5, 6, 5.5], damage: [50, 80, 110, 140], range: 6.5, arc: Math.PI * 0.8,
  },
  thrust: {
    name: 'Thrust', about: 'Stab everyone in a long line',
    mana: 35, cooldown: [9, 8.5, 8, 7.5], damage: [70, 110, 150, 190], range: 15, width: 3,
  },
  dash: {
    name: 'Dash', about: 'Rush a short way in any direction',
    mana: 30, cooldown: [14, 12, 10, 8], distance: [10, 11, 12, 13], speed: 50,
  },
  execute: {
    name: 'Execute', about: 'Takes 20% of an enemy\'s full health, or kills it outright below 35%',
    mana: 80, cooldown: [80, 65, 50, 35], range: 8, share: 0.2, below: 0.35,
    /** Hero level needed for each rank. */
    needs: [5, 8, 11, 14],
  },
} as const;
export type SpellKind = keyof typeof SPELLS;
export const SPELL_KINDS = Object.keys(SPELLS) as SpellKind[];
export const SPELL_RANKS = 4;
export const LEVEL_MAX = SPELL_KINDS.length * SPELL_RANKS;
/** Experience to go from this level to the next. */
export const xpToNext = (level: number) => 50 + 35 * (level - 1);
export const XP = { worker: 10, goblin: 15, ogre: 150, hero: 100 };
/** Share of the experience a player gets when their soldier or tower lands the final blow instead of their hero. */
export const XP_ARMY_SHARE = 0.5;

// ---------------------------------------------------------------- hero upgrades and buffs

export const UPGRADES = {
  weapon: { name: 'Sword', about: '+25% damage', base: cost(50, 0, 80) },
  armor: { name: 'Armor', about: '12% less damage taken', base: cost(0, 80, 60) },
  vigor: { name: 'Vigor', about: '+150 health and faster healing', base: cost(120, 0, 30) },
  boots: { name: 'Boots', about: '+7% walking speed', base: cost(60, 40, 30) },
};
export type UpgradeKind = keyof typeof UPGRADES;
export const UPGRADE_MAX = 4;
export function upgradeCost(kind: UpgradeKind, level: number): Stock {
  const b = UPGRADES[kind].base;
  return { food: b.food * (level + 1), wood: b.wood * (level + 1), gold: b.gold * (level + 1) };
}

/** Three-goblin camps each give one of the first three to the hero who clears them. The ogre gives its buff to the whole team. */
export const BUFFS = {
  armor: { name: 'Stone skin', about: '25% less damage taken', seconds: 90, color: 0xff8a3a },
  haste: { name: 'Haste', about: '+25% walking speed', seconds: 90, color: 0x4a8cff },
  power: { name: 'Power', about: '+30% damage', seconds: 90, color: 0x4fd06a },
  ogre: { name: "Ogre's might", about: '+30% damage and fast healing', seconds: 120, color: 0xff4a3a },
};
export type BuffKind = keyof typeof BUFFS;

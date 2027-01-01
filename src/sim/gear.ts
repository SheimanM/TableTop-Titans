// What a warden wears, and how it is upgraded.
// Each place on the body starts with two or three items. At each tier an item either goes pure or merges with another of its tier,
// and there is no way back other than selling it. A merge is the same item from either side.
// Everything follows from the names in TREES, the stats of the first tier in STARTS and the traits of the second in TWISTS.

/** Where a warden wears things, one in each place, in the order they are shown. */
export const BODY = ['head', 'chest', 'legs', 'feet', 'main', 'off'] as const;
export type BodySlot = (typeof BODY)[number];
export const BODY_NAMES: Record<BodySlot, string> = { head: 'Head', chest: 'Chest', legs: 'Legs', feet: 'Feet', main: 'Main-Hand', off: 'Off-Hand' };

/** Every item by tier. First the pure ones, in the order of the tier before, then the merges: first with second, first with third and so on. */
export const TREES = {
  head: [
    ['Helm', 'Circlet'],
    ['Great Helm', 'Crown', 'War Crown'],
    ['Titan Helm', 'Crown of Stars', "Conqueror's Crown", "King's Helm", 'Helm of Ages', "Oracle's Crown"],
  ],
  chest: [
    ['Armor', 'Cloak'],
    ['Plate Armor', 'Spellcloak', 'Warded Mail'],
    ['Dragonplate', 'Nightcloak', 'Runic Mail', 'Templar Plate', 'Juggernaut Mail', 'Veilmail'],
  ],
  legs: [
    ['Greaves', 'Woven Leggings'],
    ['Plated Greaves', 'Rune Leggings', 'Battle Leggings'],
    ['Colossus Greaves', 'Spellwoven Leggings', "Campaigner's Leggings", 'Crusader Greaves', 'Marching Greaves', 'Pilgrim Leggings'],
  ],
  feet: [
    ['Swift Boots', 'Iron Boots', 'War Boots'],
    ['Winged Boots', 'Stone Treads', 'Warpath Boots', "Charger's Boots", "Raider's Boots", 'Battle Treads'],
  ],
  main: [
    ['Sword', 'Staff', 'Dagger'],
    ['Greatsword', 'Archstaff', 'Stiletto', 'Runeblade', 'Sabre', 'Hexknife'],
    [
      'Titanblade', 'Worldstaff', 'Nightfang', 'Runic Claymore', 'Crimson Sabre', 'Soulknife',
      'Warmage Glaive', 'Executioner', 'Oathblade', 'Reaver', 'Doomcleaver', 'Starneedle', 'Stormblade', 'Bloodstaff', 'Witchspire',
      'Glyphfang', "Duelist's Edge", 'Venomtooth', 'Moonblade', 'Spellthief', 'Soulreaper',
    ],
  ],
  off: [
    ['Shield', 'Orb', 'Gauntlets'],
    ['Tower Shield', 'Great Orb', 'War Gauntlets', 'Warding Mirror', 'Spiked Buckler', 'Spellgrips'],
    [
      'Bulwark', 'Eye of Ages', 'Titan Fists', 'Mirror of Dawn', 'Ironthorn', 'Runefists',
      'Aegis Orb', "Warlord's Guard", 'Bastion Mirror', 'Thornwall', 'Guardian Grips', 'Meteor Fists', 'Moonmirror', 'Briar Orb', 'Spirit Hands',
      'Splitglass', "Ravager's Buckler", 'Thunderfists', 'Shardguard', 'Dreamcatcher', 'Bonespike Grips',
    ],
  ],
} as const satisfies Record<BodySlot, readonly (readonly string[])[]>;
/** An item goes by its name. */
export type GearKind = (typeof TREES)[BodySlot][number][number];

/** What an item adds. `ad` and `ap` are attack damage and ability power, and `might` counts for the one its warden uses. `heal` and `flow` are health and mana per second.
 *  `speed`, `haste` and `grit` are shares: of walking speed, of attack speed, and of the time that bad effects no longer last. */
export interface Gains { ad?: number; ap?: number; might?: number; armor?: number; resist?: number; health?: number; heal?: number; mana?: number; flow?: number; speed?: number; haste?: number; grit?: number }

/** What the items of the first tier give, in the order of TREES. */
const STARTS: Record<BodySlot, readonly Gains[]> = {
  head: [{ health: 150, heal: 3 }, { mana: 40, flow: 1 }],
  chest: [{ armor: 20 }, { resist: 20 }],
  legs: [{ armor: 15 }, { resist: 15 }],
  feet: [{ haste: 0.06 }, { armor: 10 }, { might: 1 }],
  main: [{ ad: 10 }, { ap: 25 }, { haste: 0.1 }],
  off: [{ armor: 10, resist: 10 }, { ap: 12 }, { grit: 0.08 }],
};
/** What one `might` is worth. */
export const MIGHT = { ad: 5, ap: 12 };
/** How often what the first tier gives goes into each tier, for whatever is pure. */
const TIMES = [1, 2, 4];
/** Merges are spread thinner, and give this much more in all. */
const MERGED = 1.1;
/** All boots are equally fast, except that the swift ones start out faster. Their extra turns into attack speed. */
const PACE = [0.1, 0.2];
const SWIFT = 0.05;

/** What the first tier of each costs in gold. The next tiers cost three and six times as much, and boots, which end earlier, two times. */
const PRICES: Record<BodySlot, number> = { head: 50, chest: 50, legs: 40, feet: 60, main: 80, off: 40 };
const DEARER: Record<number, readonly number[]> = { 3: [1, 3, 6], 2: [1, 2] };

/** What the second tier can do besides its stats. A pure item of the third tier does twice as much, and a merge does what both its parents did. `n` is what it does the first time. */
export const TRAITS = {
  Cleave: { n: 0.25, about: (n: number) => `Attacks deal ${percent(n)} of their damage to enemies beside the target` },
  'Quick mind': { n: 0.1, about: (n: number) => `Abilities cool down ${percent(n)} sooner` },
  Pierce: { n: 0.2, about: (n: number) => `Attacks ignore ${percent(n)} of armor and magic resistance` },
  Spellstrike: { n: 1, about: (n: number) => `The first attack after an ability deals ${20 * n} (+${20 * n}% AP) more` },
  Leech: { n: 0.08, about: (n: number) => `Attacks heal you for ${percent(n)} of their damage` },
  Hex: { n: 1, about: (n: number) => `Attacks burn for ${10 * n} (+${10 * n}% AP) over 3 seconds` },
  Guard: { n: 0.05, about: (n: number) => `${percent(n)} less damage taken` },
  Thrift: { n: 0.15, about: (n: number) => `Abilities cost ${percent(n)} less mana` },
  Retaliate: { n: 0.15, about: (n: number) => `Attack ${percent(n)} faster for 3 seconds after something bad is done to you, such as a stun or a slow` },
  Ward: { n: 1, about: (n: number) => `Using an ability shields you from ${40 * n} (+${20 * n}% AP) damage for 3 seconds, once every ${RESTS.ward} seconds` },
  Thorns: { n: 0.15, about: (n: number) => `Whoever attacks you takes ${percent(n)} of the damage back` },
  Hunt: { n: 0.1, about: (n: number) => `${percent(n)} more damage to enemies under ${percent(HUNTED)} health` },
  'Second wind': { n: 0.1, about: (n: number) => `Falling under ${percent(FALTERS)} health heals ${percent(n)} of it over 5 seconds, once every ${RESTS.wind} seconds` },
  Clarity: { n: 0.15, about: (n: number) => `Ending an enemy warden brings back ${percent(n)} of your mana` },
  Insight: { n: 0.1, about: (n: number) => `${percent(n)} more experience` },
  Weighty: { n: 0.1, about: (n: number) => `Whoever attacks you attacks ${percent(n)} slower for 2 seconds` },
  Veil: { n: 1, about: (n: number) => `Halves the damage of an enemy ability that deals ${VEILED} or more, once every ${RESTS.veil / n} seconds` },
  'Last stand': { n: 0.1, about: (n: number) => `${percent(n)} less damage taken while under ${percent(STANDS)} health` },
  Breacher: { n: 0.1, about: (n: number) => `${percent(n)} less damage taken from towers` },
  Alchemy: { n: 0.2, about: (n: number) => `Potions fill up ${percent(n)} faster` },
  Recovery: { n: 0.01, about: (n: number) => `Heal ${percent(n)} of your health each second after ${CALM} seconds without a fight` },
  Homeward: { n: 2, about: (n: number) => `Returning to your fountain takes ${n} seconds less` },
  Trample: { n: 1, about: () => 'Enemies don\'t block your way' },
  Ambush: { n: 0.15, about: (n: number) => `Your first hit after ${CALM} seconds without a fight deals ${percent(n)} more` },
  Skirmish: { n: 3, about: (n: number) => `Each attack gives you ${n} armor for 4 seconds, up to ${n * SKIRMISHES}` },
  Plunder: { n: 0.1, about: (n: number) => `What you defeat pays ${percent(n)} more gold` },
  Momentum: { n: 0.1, about: (n: number) => `${percent(n)} less damage taken for 2 seconds after using an ability` },
};
export type Trait = keyof typeof TRAITS;
/** Seconds until these can happen again. */
export const RESTS = { wind: 90, ward: 10, veil: 30 };
export type Rest = keyof typeof RESTS;
/** Shares of full health: whom Hunt goes for, when Second wind comes and when Last stand begins. */
export const HUNTED = 0.35, FALTERS = 0.3, STANDS = 0.4;
/** The least an ability must do for a Veil to go up. */
export const VEILED = 40;
/** Seconds without dealing or taking damage until a fight is over. */
export const CALM = 6;
/** How often Skirmish adds up. */
export const SKIRMISHES = 5;

/** The traits of the second tier, in the order of TREES. */
const TWISTS: Record<BodySlot, readonly Trait[]> = {
  head: ['Second wind', 'Clarity', 'Insight'],
  chest: ['Weighty', 'Veil', 'Last stand'],
  legs: ['Breacher', 'Alchemy', 'Recovery'],
  feet: ['Homeward', 'Trample', 'Ambush', 'Skirmish', 'Plunder', 'Momentum'],
  main: ['Cleave', 'Quick mind', 'Pierce', 'Spellstrike', 'Leech', 'Hex'],
  off: ['Guard', 'Thrift', 'Retaliate', 'Ward', 'Thorns', 'Hunt'],
};

const percent = (n: number) => `${Math.round(n * 100)}%`;

export interface GearFacts {
  slot: BodySlot;
  /** 1 to 3. */
  tier: number;
  /** In gold, for this tier alone. */
  price: number;
  gives: Gains;
  /** How strong each trait is: 1, or 2 for a pure item of the third tier. */
  traits: Partial<Record<Trait, number>>;
  /** What it is made of: nothing, one item that went pure, or two that merged. */
  from: readonly GearKind[];
  /** What it can become. */
  into: readonly GearKind[];
}

/** Shares are kept to a hundredth, and everything else whole. */
const tidy = (what: string, n: number) => {
  const by = ['speed', 'haste', 'grit'].includes(what) ? 100 : what === 'might' ? 10 : 1;
  return Math.round(n * by + 1e-9) / by;
};

function forge(): Record<GearKind, GearFacts> {
  const out: Record<string, GearFacts & { into: GearKind[] }> = {};
  for (const slot of BODY) {
    const tiers: readonly (readonly GearKind[])[] = TREES[slot];
    const starts = STARTS[slot];
    /** How much of each start is in the items of the tier before. */
    let before: number[][] = [];
    tiers.forEach((names, t) => {
      const pairs: number[][] = t === 0 ? names.map(() => []) : before.map((_, i) => [i]);
      if (t > 0) for (let i = 0; i < before.length; i++) for (let j = i + 1; j < before.length; j++) pairs.push([i, j]);
      if (pairs.length !== names.length) throw new Error(`${slot} needs ${pairs.length} items in tier ${t + 1}`);
      const mixes = pairs.map((of, k) => starts.map((_, i) => (t === 0 ? Number(i === k) : of.reduce((n, o) => n + before[o][i], 0) / of.length)));
      names.forEach((name, k) => {
        if (out[name]) throw new Error(`Two items are called ${name}`);
        const gives: Record<string, number> = {};
        const times = TIMES[t] * (Math.max(...mixes[k]) === 1 ? 1 : MERGED);
        if (slot === 'feet') gives.speed = PACE[t] + (name === 'Swift Boots' ? SWIFT : 0);
        starts.forEach((start, i) => {
          if (name === 'Swift Boots') return; // its extra is speed
          for (const [what, n] of Object.entries(start)) if (mixes[k][i]) gives[what] = (gives[what] ?? 0) + n * mixes[k][i] * times;
        });
        for (const what of Object.keys(gives)) gives[what] = tidy(what, gives[what]);
        const from = pairs[k].map((o) => tiers[t - 1][o]);
        const traits: GearFacts['traits'] = t === 1 ? { [TWISTS[slot][k]]: 1 } : t === 2 ? Object.fromEntries(pairs[k].map((o) => [TWISTS[slot][o], from.length === 1 ? 2 : 1])) : {};
        out[name] = { slot, tier: t + 1, price: PRICES[slot] * DEARER[tiers.length][t], gives, traits, from, into: [] };
        for (const f of from) out[f].into.push(name);
      });
      before = mixes;
    });
  }
  return out as Record<GearKind, GearFacts>;
}
export const GEAR = forge();
export const GEAR_KINDS = Object.keys(GEAR) as GearKind[];
export const TIERS = 3;
/** How far this place can go. */
export const tiersOf = (slot: BodySlot) => TREES[slot].length;
/** What a bare place can start with, or what something worn can become. */
export const nextFor = (slot: BodySlot, worn: GearKind | null): readonly GearKind[] => (worn ? GEAR[worn].into : TREES[slot][0]);
/** Everything that was paid for something, over all its tiers. */
export const paidFor = (kind: GearKind) => TREES[GEAR[kind].slot].slice(0, GEAR[kind].tier).reduce((n, _, t) => n + PRICES[GEAR[kind].slot] * DEARER[tiersOf(GEAR[kind].slot)][t], 0);
/** The share of it that comes back when it is sold. */
export const SELLS_FOR = 0.5;
export const worthBack = (kind: GearKind) => Math.floor(paidFor(kind) * SELLS_FOR);
/** What a trait does at a strength, in words. */
export const traitFacts = (trait: Trait, strength: number) => TRAITS[trait].about(TRAITS[trait].n * strength);

// Kinds of damage, and what makes each ability stronger.
// Physical damage is lessened by armor and magical damage by magic resistance. True damage ignores both.
// An ability does what wardens.ts and ideas.ts say, plus a share of its warden's bonus attack damage (`ad`) and ability power (`ap`).
// Both come from items, so without any every ability does just what its rank says.
// The shares follow League of Legends: about 100% bonus AD or 50 to 80% AP for a usual ability, more for an ultimate,
// less for healing, and for what strikes many times a small share each time.
// ideas.ts puts all of this into the wardens. Numbers for whatever strikes more than once are for each time, except `hit` of what is shared out over several blows.

import type { Ability, Scale, Slot, Warden, WardenId } from './wardens';

export type DamageKind = 'physical' | 'magical' | 'true';

interface SlotScale {
  /** For hybrids: which kind this one does, if not that of their attacks. */
  deals?: DamageKind;
  hit?: Scale; burn?: Scale; bash?: Scale;
  /** Each beat of the lasting place. */
  zone?: Scale; zoneBurn?: Scale;
  heal?: Scale; shield?: Scale;
  /** Each second. */
  regen?: Scale;
  /** Each attack of the creatures it calls. */
  pets?: Scale;
  /** Each attack while it lasts, and the next hit. */
  each?: Scale; next?: Scale;
}
interface Nature {
  class: NonNullable<Warden['class']>;
  /** What their attacks do, and their abilities unless those say otherwise. */
  deals: DamageKind;
  armor: number;
  resist: number;
  /** Share of ability power that each attack does on top. */
  spirit?: number;
  spells: Record<Slot, SlotScale>;
}
const ad = (n: number): Scale => ({ ad: n });
const ap = (n: number): Scale => ({ ap: n });
const both = (a: number, p: number): Scale => ({ ad: a, ap: p });

const physical = (armor: number, resist: number, spells: Nature['spells']): Nature => ({ class: 'Physical', deals: 'physical', armor, resist, spells });
const magical = (armor: number, resist: number, spells: Nature['spells']): Nature => ({ class: 'Magical', deals: 'magical', armor, resist, spirit: 0.4, spells });
const hybrid = (deals: DamageKind, armor: number, resist: number, spells: Nature['spells']): Nature => ({ class: 'Hybrid', deals, armor, resist, spirit: 0.1, spells });

/** An empty entry has no share of its own. Those three get better with each rank, and make attacks better, which grow with the items by themselves. */
export const NATURES: Record<WardenId, Nature> = {
  grusk: physical(26, 18, { q: { hit: ad(1) }, w: { zone: ad(0.2) }, e: {}, r: { heal: ad(1) } }),
  kiru: physical(18, 14, { q: { hit: ad(0.9) }, w: { shield: ad(0.8) }, e: { hit: ad(0.8) }, r: { hit: ad(1.5) } }),
  fenra: physical(24, 18, { q: { hit: ad(0.4), burn: ad(0.25) }, w: { pets: ad(0.2) }, e: { hit: ad(0.7) }, r: { heal: ad(0.8) } }),
  bram: physical(18, 14, { q: { hit: ad(1) }, w: { hit: ad(0.4), burn: ad(0.2) }, e: {}, r: { hit: ad(1.5) } }),
  vorgath: physical(20, 18, { q: { hit: ad(0.9) }, w: { zone: ad(0.15) }, e: { hit: ad(0.9) }, r: { hit: ad(1.4) } }),
  caelia: physical(20, 22, { q: { hit: ad(0.9) }, w: { heal: ad(0.8) }, e: { hit: ad(0.6) }, r: { heal: ad(1.2) } }),
  pim: physical(14, 16, { q: { hit: ad(0.8) }, w: { hit: ad(0.6) }, e: { hit: ad(0.3), zone: ad(0.05), zoneBurn: ad(0.12) }, r: { hit: ad(1.6) } }),
  torrgar: physical(32, 26, { q: { hit: ad(0.8) }, w: { shield: ad(0.8) }, e: { hit: ad(0.7) }, r: { hit: ad(1.4) } }),

  vesper: magical(18, 20, { q: { hit: ap(0.5) }, w: { next: ap(0.2) }, e: {}, r: { hit: ap(0.8) } }),
  ellewyn: magical(18, 20, { q: { hit: ap(0.6) }, w: { pets: ap(0.15) }, e: { heal: ap(0.35), regen: ap(0.05) }, r: { zone: ap(0.1), regen: ap(0.05) } }),
  ignara: magical(16, 20, { q: { hit: ap(0.5), burn: ap(0.07) }, w: { hit: ap(0.65) }, e: { each: ap(0.15) }, r: { hit: ap(0.8), burn: ap(0.07) } }),
  isolde: magical(18, 22, { q: { hit: ap(0.65) }, w: { hit: ap(0.5) }, e: { shield: ap(0.6) }, r: { zone: ap(0.1) } }),
  zephon: magical(16, 20, { q: { hit: ap(0.6) }, w: { hit: ap(0.7) }, e: { zone: ap(0.04) }, r: { hit: ap(0.85) } }),
  morwen: magical(18, 22, { q: { hit: ap(0.8) }, w: { zone: ap(0.08) }, e: { shield: ap(0.6) }, r: { zone: ap(0.15) } }),
  sythar: magical(20, 24, { q: { hit: ap(0.5), heal: ap(0.3) }, w: { zone: ap(0.07) }, e: { hit: ap(0.5) }, r: { hit: ap(0.75) } }),

  hookmaw: hybrid('physical', 28, 24, { q: { hit: both(0.45, 0.2) }, w: { deals: 'magical', zone: both(0.04, 0.04) }, e: { heal: both(0.4, 0.3) }, r: { hit: both(0.6, 0.4) } }),
  edric: hybrid('physical', 28, 26, { q: { deals: 'magical', hit: both(0.4, 0.3) }, w: { deals: 'magical', hit: both(0.2, 0.2), heal: both(0.2, 0.2) }, e: { shield: both(0.4, 0.3) }, r: { regen: both(0.06, 0.04) } }),
  lyris: hybrid('physical', 14, 16, { q: { deals: 'magical', hit: both(0.3, 0.2) }, w: { hit: both(0.11, 0.06) }, e: { next: both(0.4, 0.3) }, r: { deals: 'magical', hit: both(0.6, 0.45) } }),
  marrow: hybrid('magical', 14, 22, { q: { hit: both(0.2, 0.25) }, w: { regen: both(0.03, 0.03) }, e: { hit: both(0.3, 0.25) }, r: { deals: 'physical', zone: both(0.04, 0.03) } }),
  brannoc: hybrid('physical', 26, 20, { q: { hit: both(0.45, 0.2), bash: both(0.15, 0.08) }, w: { deals: 'magical', hit: both(0.4, 0.3) }, e: { hit: both(0.3, 0.2) }, r: { deals: 'magical', hit: both(0.45, 0.3) } }),
};
/** Ignara's third hits, on top of what they do by her level. */
const EMBERS = ap(0.15);

type Open<T> = { -readonly [K in keyof T]: T[K] };
/** Puts the kinds, the shares, armor and magic resistance into a warden. */
export function putNature(id: WardenId, warden: Warden) {
  const n = NATURES[id];
  Object.assign(warden, { class: n.class, deals: n.deals, armor: n.armor, resist: n.resist, spirit: n.spirit ?? 0 });
  if (warden.embers) warden.embers = { ...warden.embers, scale: EMBERS };
  for (const slot of Object.keys(n.spells) as Slot[]) {
    const c = n.spells[slot];
    const a: Open<Ability> = warden.abilities[slot];
    const deals = c.deals ?? n.deals;
    a.scales = { heal: c.heal, shield: c.shield, regen: c.regen, pets: c.pets, each: c.each, next: c.next };
    if (a.hit) a.hit = { ...a.hit, deals, scale: c.hit, burn: a.hit.burn && { ...a.hit.burn, scale: c.burn } };
    if (a.combo) a.combo = { ...a.combo, bash: { ...a.combo.bash, hit: { ...a.combo.bash.hit, deals, scale: c.bash } } };
    if (a.zone?.hit) a.zone = { ...a.zone, hit: { ...a.zone.hit, deals, scale: c.zone, burn: a.zone.hit.burn && { ...a.zone.hit.burn, scale: c.zoneBurn } } };
  }
}

/** What a warden's items bring them. */
export interface Might { ad: number; ap: number }
export const NO_MIGHT: Might = { ad: 0, ap: 0 };
export const worthOf = (scale: Scale | undefined, m: Might) => (scale ? (scale.ad ?? 0) * m.ad + (scale.ap ?? 0) * m.ap : 0);
/** The share of a kind of damage that gets through so much armor or magic resistance: 25 lets 80% through, and 100 half. */
export const getsThrough = (resistance: number) => 100 / (100 + resistance);

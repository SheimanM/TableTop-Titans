// What makes the wardens' abilities differ. The game has all of it on (today.ts); each has a switch for tests and comparisons. 13 was turned down.
// The general changes at the end go for everyone and have one switch together.
// An idea changes the plain data in wardens.ts. The rules it needs are in spells.ts and game.ts, and do nothing without it.

import { forgetStats } from './game';
import { putNature } from './scaling';
import { RULES, SLOTS, WARDENS, type Ability, type Ranks, type Slot, type Warden, type WardenId } from './wardens';

type Change = Partial<Omit<Warden, 'abilities'>> & { abilities?: Partial<Record<Slot, Partial<Ability>>> };
export interface Idea { id: number; warden: WardenId; text: string; change: Change;
  /** What it changes on other wardens. */
  others?: Partial<Record<WardenId, Change>> }

export const IDEAS: readonly Idea[] = [
  { id: 1, warden: 'vorgath', text: 'Abilities cost health instead of mana', change: { abilities: {
    q: { mana: 0, health: 25, extra: 'costs 25 health' }, w: { mana: 0, health: 45, extra: 'costs 45 health' },
    e: { mana: 0, health: 35, extra: 'costs 35 health' }, r: { mana: 0, health: 100, extra: 'costs 100 health' } } } },
  { id: 2, warden: 'zephon', text: 'W slows instead of stunning, and nobody can use a movement ability while slowed', change: { abilities: {
    w: { about: 'Conjure a ring of lightning that closes round one enemy and slows them', hit: { damage: [75, 115, 155, 195], slow: { by: 0.4, seconds: 2 } } } } } },
  { id: 3, warden: 'ellewyn', text: 'Q is a hidden seed that roots the first to step on it', change: { abilities: {
    q: { about: 'Plant a seed that enemies can\'t see. Roots burst out under the first of them to step on it', extra: 'lies there 20 s, three at most', trap: { seconds: 20, radius: 2, most: 3 } } } } },
  { id: 4, warden: 'hookmaw', text: 'E heals only by eating a soldier of your own team', change: { abilities: {
    e: { about: 'Shrug off blows, and swallow the nearest soldier of your own team to heal', extra: 'swallowing one heals 110 / 160 / 210 / 260', boost: { seconds: 4, tough: 0.3 }, eats: { reach: 7, heal: [110, 160, 210, 260] } } } } },
  { id: 5, warden: 'sythar', text: 'W halves enemy healing, and E heals him less', change: { abilities: {
    w: { about: 'A sickly cloud that slows and rots. Nobody in it heals more than half as much', extra: 'halves healing', zone: { range: 14, radius: 5.5, seconds: 4, every: 0.5, hit: { damage: [10, 16, 22, 28], slow: { by: 0.25, seconds: 0.7 }, blight: { by: 0.5, seconds: 0.7 } } } },
    e: { hit: { damage: [55, 85, 115, 145], drain: 0.5, slow: { by: 0.2, seconds: 1.5 } } } } } },
  { id: 6, warden: 'bram', text: 'Q hits hard up close and weakly at its edge', change: { damage: 38, abilities: {
    q: { about: 'Load both barrels and fire them at once. Brutal up close, weak at the edge, and it knocks enemies back', extra: '160% damage up close, 60% at the edge', hit: { damage: [55, 90, 125, 160], push: 6, falloff: { near: 1.6, far: 0.6, over: 9 } } } } } },
  { id: 7, warden: 'morwen', text: 'Q ties two enemies together, and they share damage', change: { abilities: {
    q: { about: 'A bolt that briefly roots the first enemy it meets and chains them to the one nearest to them. What hurts one hurts the other', extra: 'they share 40% of all damage for 4 s', hit: { damage: [60, 95, 130, 165], root: [0.7, 0.85, 1, 1.15], tie: { share: 0.4, seconds: 4, reach: 10 } } } } } },
  { id: 8, warden: 'fenra', text: 'E stuns only enemies already burning from Q', change: { abilities: {
    e: { about: 'Lunge forward until you hit an enemy warden, and knock down everyone burning where you land', hit: { damage: [35, 60, 85, 110], stun: [0.7, 0.85, 1, 1.15], kindled: true }, extra: 'stuns only those burning from Rend' } } } },
  { id: 9, warden: 'isolde', text: 'E freezes the feet of whoever hits the shield up close', change: { abilities: {
    e: { about: 'Wrap a friend or yourself in ice. While it holds, it freezes the feet of anyone who strikes it up close', extra: 'roots close attackers 0.6 / 0.7 / 0.8 / 0.9 s, each once in 2.5 s', boost: { seconds: 5, shield: [80, 120, 160, 200], tough: 0.1, rime: [0.6, 0.7, 0.8, 0.9] } } } } },
  { id: 10, warden: 'grusk', text: 'Q leaves the axe behind; picking it up readies Q and makes it hit harder', change: { abilities: {
    q: { about: 'Hurl an axe through a line of enemies, slowing them. Walk over it where it lands and you can throw again at once, harder than before', extra: 'the axe lies there 6 s, and once picked up the next throw does 30% more damage', drops: { seconds: 6, radius: 3, hones: 0.3 } } } } },
  { id: 11, warden: 'lyris', text: 'Arrows hit harder the farther they fly', change: { longshot: { near: 0.8, far: 1.3 }, about: 'An elven archer whose arrows hit harder the farther they fly', abilities: {
    q: { extra: '80% damage up close, 150% at full range', hit: { damage: [45, 75, 105, 135], slow: { by: 0.4, seconds: 2 }, grows: { near: 0.8, far: 1.5, over: 22 } } },
    w: { extra: '80% damage up close, 150% at full range', hit: { damage: [15, 24, 33, 42], grows: { near: 0.8, far: 1.5, over: 14 } } },
    r: { extra: '80% damage up close, 150% from 40 away', hit: { damage: [140, 210, 280, 350], stun: [1, 1.3, 1.6, 1.9], grows: { near: 0.8, far: 1.5, over: 40 } } } } } },
  { id: 12, warden: 'brannoc', text: 'Q silences instead of stunning, and W on a warden Q just hit readies Q', change: { abilities: {
    q: { about: 'Three wide swings in front of you, then a shield bash that silences whoever is close. Thrust at a warden you just hit and it is ready again', extra: 'marks wardens for 3 s', combo: { at: [0.25, 0.54, 0.83], bash: { at: 1.12, range: 4.5, arc: Math.PI * 0.7, hit: { damage: [15, 25, 35, 45], silence: [0.5, 0.6, 0.7, 0.8], push: 2, marks: 3 } } }, hit: { damage: [50, 80, 110, 140], marks: 3 } },
    w: { about: 'Stab everyone in a long line. If it meets a warden Sword and Board just hit, that is ready again', hit: { damage: [70, 110, 150, 190], collects: 'q' } } } } },
  { id: 14, warden: 'kiru', text: 'W blows away enemy shots while it lasts', change: { abilities: {
    w: { about: 'Put your sword away and run faster inside an orb of wind that shields you and blows enemy shots out of the air', extra: 'stops everything thrown or shot at you, but not towers or lightning', boost: { seconds: 3, speed: 0.3, shield: [50, 80, 110, 140], gale: 5 } } } } },
  { id: 15, warden: 'torrgar', text: 'Q raises a rock wall that blocks the way for 3 seconds', change: { abilities: {
    q: { about: 'Slam your hammer down and split the ground ahead, stunning everyone on it. Rocks rise out of the rift, and only you can walk through', extra: 'the wall stands 3 s', wall: { seconds: 3, from: 4 } } } } },
  { id: 16, warden: 'ignara', text: 'Her hits stack, and the third one erupts. Everything that burns does damage over time', change: { about: 'Burns quickly, and burns everything. Every third hit on an enemy erupts', embers: { base: 15, each: 1.5, radius: 4 }, abilities: {
    r: { hit: { damage: [180, 255, 330, 405], burn: { each: [20, 28, 37, 45], seconds: 3 } } } } },
    // The same harm as before, but part of it comes later.
    others: {
      bram: { abilities: { w: { hit: { damage: [35, 60, 85, 110], slow: { by: 0.25, seconds: 1.5 }, burn: { each: [10, 15, 20, 25], seconds: 3 } } } } },
      pim: { abilities: { e: { zone: { range: 15, radius: 5, seconds: 6, every: 0.5, hit: { damage: [5, 8, 11, 14], burn: { each: [8, 12, 16, 20], seconds: 1.5 } } } } } },
    } },
  { id: 17, warden: 'vesper', text: 'Hits from behind deal extra damage', change: { about: 'Unseen until the knife is already in. Hits from behind deal 30% more', backstab: 0.3 } },
  { id: 18, warden: 'edric', text: 'E stores the damage it blocks, and Q throws it back', change: { abilities: {
    e: { about: 'Read a blessing that crowns and shields a friend or yourself. Your hammer keeps what the shield blocks', extra: 'keeps what it blocks', keeps: 'blocked' },
    q: { about: 'Your hammer throws a star of holy light that stuns the first enemy it meets, with all the harm Aegis has blocked', extra: 'plus what Aegis blocked', spends: true } } } },
  { id: 19, warden: 'pim', text: 'Q explodes bigger if it lands in E\'s fire', change: { abilities: {
    q: { about: 'Pull a stick of dynamite out of the bag and toss it at a place. In the fire of a Molotov it explodes much bigger', extra: 'in fire: 150% damage and a wider blast', fueled: { by: 'e', radius: 6.5, times: 1.5 } } } } },
  { id: 20, warden: 'caelia', text: 'Each W charges Q, up to three times, for extra damage', change: { abilities: {
    w: { about: 'Heal a friend or yourself and quicken their step. Each time charges your next Sunlance a little more', extra: 'a third of what it heals goes to Q, up to three times', keeps: 'stacks' },
    q: { about: 'Hurl your burning lance through everyone in its way, with the charge from Grace', extra: 'plus the charge from Grace', spends: true } } } },
];

/** The switch for the general changes. */
export const GENERAL = 100;
/** The switch for kinds of damage, armor and what makes abilities stronger. See scaling.ts. */
export const NATURE = 101;
const GENERAL_CHANGES: Partial<Record<WardenId, Change>> = {
  torrgar: { abilities: {
    w: { about: 'Cover yourself in a shell of stone that stays until it is chipped away', boost: { seconds: 1, plate: { each: [90, 140, 190, 240], most: 2 } } },
    e: { about: 'Charge horns first until you hit an enemy warden, and throw back whoever stands where you stop', rams: true } } },
  grusk: { abilities: { w: { roams: true } } },
  marrow: { abilities: { r: { aloft: true, about: 'A great spirit serpent circles high in the sky and shakes off its scales, which rain down on every enemy under it' } } },
  hookmaw: { abilities: { w: { about: 'Your belly spills a foul cloud that follows you and leaves smog on the ground wherever you go, hurting and slowing', trail: { every: 2.6, seconds: 3.5, radius: 3 } } } },
  kiru: { abilities: { w: { takes: 0.35 } } },
  pim: { abilities: {
    w: { pace: 36 },
    r: { about: 'Press the red button, leap high into the air, over any wall, and ram the whole bag of bombs into the ground. It hurts you too', extra: 'costs you 25% of your full health, and can end you', recoil: 0.25, hit: { damage: [230, 335, 440, 545], push: 4 } } } },
  vorgath: { abilities: { w: { roams: true } } },
};
/** What a new rank and the items do for abilities that only make attacks better. They come with the shares in scaling.ts. */
const NATURE_CHANGES: Partial<Record<WardenId, Change>> = {
  grusk: { abilities: { e: { boost: { seconds: 4, lasts: [4, 5, 6, 7], frenzy: 0.4, leech: 0.2 } } } },
  bram: { abilities: { e: { about: 'Pour a flask into the barrels. Every shot and every ability hits harder for a while', boost: { seconds: 5, might: [12, 18, 24, 30], frenzy: 0.15 } } } },
  vesper: { abilities: {
    w: { about: 'Vanish in a puff of smoke, unseen until you strike. Your first hit cuts deeper', boost: { seconds: 4, hidden: true, speed: 0.25, next: { damage: [25, 40, 55, 70], seconds: 6 } } },
    e: { cheaper: 4, cooldown: [15, 13, 11, 9] } } },
  ignara: { abilities: { e: { about: 'Set yourself ablaze: move faster, and throw hotter fireballs faster', boost: { seconds: 5, speed: 0.2, frenzy: 0.4, each: [4, 8, 12, 16] } } } },
  lyris: { abilities: { e: { about: 'Step swiftly to any side without turning, shoot faster, and make your next hit count', boost: { seconds: 3, frenzy: 0.35, next: { damage: [20, 35, 50, 65], seconds: 4 } } } } },
};
/** Stabs and slashes in one direction all reach as far as Brannoc's Thrust. */
const STABS: ReadonlyArray<Name> = ['brannoc w', 'kiru q', 'ignara q'];
const STAB = 18;
const [FARTHER, ULTIMATES, WIDER] = [1.3, 1.5, 1.2];
type Name = `${WardenId} ${Slot}`;
/** Used while walking. Everything else that was called instant is a regular cast. */
const INSTANT: ReadonlyArray<Name> = ['hookmaw e', 'torrgar w', 'grusk e', 'grusk r', 'edric w', 'edric e', 'vesper w', 'kiru r', 'vorgath q', 'vorgath e'];
/** They may walk again as soon as it has left them. */
const LETS_GO: ReadonlyArray<Name> = ['grusk q', 'edric q', 'vesper q', 'kiru q', 'lyris q', 'lyris w', 'morwen q'];
/** Cast this many times as fast. */
const HASTE: Partial<Record<Name, number>> = {
  'edric r': 1.5, 'fenra w': 1.5, 'ignara r': 1.5, 'isolde q': 1.5, 'zephon w': 1.5, 'morwen e': 1.5, 'sythar w': 1.5,
  'ellewyn q': 1.5, 'ellewyn w': 1.5, 'ellewyn e': 1.5, 'ellewyn r': 1.5, 'marrow e': 1.3, 'marrow w': 1.3, 'caelia w': 1.2, 'caelia r': 1.2, 'caelia q': 1.1,
};
/** Hit areas that grow on top of WIDER. */
const EXTRA: Partial<Record<Name, number>> = { 'grusk w': 1.3, 'marrow r': 1.2 };
/** Bram's blast reaches this much farther and is no wider at its end. */
const BLAST = 1.5;
const tenth = (n: number) => Math.round(n * 10) / 10;

/** Longer reaches and larger hit areas for a warden, whatever else has changed. What crosses the map stays as it is. */
/** Everyone walks as fast as everyone else. */
const PACE = 12;
/** How far their attacks reach: the fighters as far as Caelia's lance used to, and her lance as far as Vorgath. */
const REACH: Partial<Record<WardenId, number>> = { brannoc: 4.8, hookmaw: 4.8, torrgar: 4.8, grusk: 4.8, edric: 4.8, vesper: 4.8, kiru: 4.8, fenra: 4.8, caelia: 7 };
function stretch(id: WardenId, w: Warden) {
  Object.assign(w, { speed: PACE }, REACH[id] && { range: REACH[id] }, id === 'caelia' && { stabs: true });
  for (const slot of SLOTS) {
    const a = w.abilities[slot] as { -readonly [K in keyof Ability]: Ability[K] };
    const name = `${id} ${slot}` as const;
    const wide = (n: number) => tenth(n * (name === 'brannoc w' ? 1 : WIDER) * (EXTRA[name] ?? 1));
    const { shape: s, zone: z, hit } = a;
    const jump = id === 'lyris' ? 1 : FARTHER;
    if (a.dash) a.dash = a.dash.map((d) => tenth(d * jump)) as unknown as Ranks;
    if (a.blink) a.blink = a.blink.map((d) => tenth(d * jump)) as unknown as Ranks;
    if (s?.kind === 'arc') s.range = wide(s.range);
    if (name === 'bram q' && s?.kind === 'arc') {
      s.arc = 2 * Math.asin(Math.sin(s.arc / 2) / BLAST);
      s.range = tenth(s.range * BLAST);
      if (hit?.falloff) hit.falloff.over *= BLAST;
    }
    if (a.combo) a.combo.bash.range = wide(a.combo.bash.range);
    if (s?.kind === 'line' || s?.kind === 'shot') {
      if (STABS.includes(name)) s.range = STAB;
      else if (s.range < 60) s.range = tenth(s.range * FARTHER);
      s.width = wide(s.width);
    }
    if (s?.kind === 'area' || s?.kind === 'nova') s.radius = wide(s.radius);
    const reach = slot === 'r' ? ULTIMATES : FARTHER;
    if (s?.kind === 'area') s.range = tenth(s.range * reach);
    if (z) { z.radius = wide(z.radius); z.range = tenth(z.range * reach); }
    if (typeof a.gives === 'object' && 'friends' in a.gives) a.gives = { friends: wide(a.gives.friends) };
    if (a.trap) a.trap.radius = wide(a.trap.radius);
    if (a.fueled) a.fueled.radius = wide(a.fueled.radius);
    if (hit?.push && hit.push < -20 && s?.kind === 'shot') hit.push = -s.range; // the hook brings them all the way
    if (hit?.falloff) hit.falloff.over = wide(hit.falloff.over);
    if (hit?.grows && s?.kind === 'shot' && s.range < 60) hit.grows.over = s.range;
    if (a.kind === 'instant') a.kind = 'regular';
    if (INSTANT.includes(name)) a.kind = 'instant';
    hasten(a, HASTE[name] ?? 1);
    if (LETS_GO.includes(name)) a.frees = a.windup;
  }
}

/** Every time in it gets shorter. The view plays the move that much faster. */
function hasten(a: { -readonly [K in keyof Ability]: Ability[K] }, by: number) {
  if (by === 1) return;
  const less = (n: number) => Math.round((n / by) * 100) / 100;
  a.haste = by;
  a.takes = less(a.takes);
  if (a.windup) a.windup = less(a.windup);
  if (a.bites) a.bites = a.bites.map(less);
  if (a.shape?.kind === 'area') a.shape.delay = less(a.shape.delay);
  if (a.zone?.after) a.zone.after = less(a.zone.after);
}

const originals = structuredClone(WARDENS) as unknown as Record<WardenId, Warden>;
export const active = new Set<number>();
function put(id: WardenId, change: Change) {
  const { abilities, ...rest } = structuredClone(change);
  const w = WARDENS[id] as unknown as Warden;
  Object.assign(w, rest);
  for (const k of Object.keys(abilities ?? {}) as Slot[]) Object.assign(w.abilities[k], abilities![k]);
}
const putAll = (changes: Partial<Record<WardenId, Change>> = {}) => { for (const id of Object.keys(changes) as WardenId[]) put(id, changes[id]!); };

/** Puts everything back as it was, and then turns these on. */
export function useIdeas(ids: Iterable<number>) {
  active.clear();
  forgetStats();
  for (const id of ids) active.add(id);
  RULES.slowsHold = active.has(2);
  RULES.standStill = RULES.swings = RULES.asksToAttack = active.has(GENERAL);
  for (const key of Object.keys(originals) as WardenId[]) {
    const w = WARDENS[key] as unknown as Warden & Record<string, unknown>;
    const from = structuredClone(originals[key]);
    for (const k of Object.keys(w)) if (!(k in from)) delete w[k];
    Object.assign(w, from);
  }
  for (const i of IDEAS) if (active.has(i.id)) { put(i.warden, i.change); putAll(i.others); }
  const everyone = Object.keys(originals) as WardenId[];
  if (active.has(GENERAL)) {
    putAll(GENERAL_CHANGES);
    for (const id of everyone) stretch(id, WARDENS[id] as unknown as Warden);
  }
  if (active.has(NATURE)) putAll(NATURE_CHANGES);
  if (active.has(NATURE)) for (const id of everyone) putNature(id, WARDENS[id] as unknown as Warden);
}
/** Everything there is to try. */
export const EVERYTHING: readonly number[] = [...IDEAS.map((i) => i.id), GENERAL, NATURE];

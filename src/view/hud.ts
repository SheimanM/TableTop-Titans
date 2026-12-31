import './hud.css';
import {
  ARMY_MAX, BODY, BODY_NAMES, GEAR, GEAR_KINDS, GEAR_MAX, ITEM_KINDS, POTIONS, TOWER_KIT, gearCost, INCOME, LEVELS, BOSS_CAMP, BUFFS, BUILDABLE, BUILDINGS, CAPTURE, FORT_GOLD, HERO, HIRES, LEVEL_MAX, RESOURCES, SOLDIERS, SUPPLIES, TICK_RATE,
  WAVE, WORKER, isBoss, rushCost, xpToNext,
  type BuffKind, type BuildingKind, type BodySlot, type Gains, type GearKind, type ItemKind, type Resource, type SoldierKind, type Stock,
} from '../sim/balance';
import {
  armorOf, mightOf, resistOf, damageOf, dealsOf, atShop, buyProblem, canAfford, drinking, replacedBy, itemOf, kitProblem, takesKits, armyMax, armyOf, armySize, incomeOf, levelCost, squadOf, buildingById, canRaid, claimOf, enemyOf, heroOf, isAlive, isHired, isMonster, keepOf, learnProblem, maxHpOf, nextWave, unitById, waitingOf, workersOf, type Building, type Command, type GameState,
} from '../sim/game';
import { BASES, CAMPS, FORTS, FOUNTAINS, HALF, NODES, type Point, type Team } from '../sim/map';
import { isHidden } from '../sim/sight';
import { getsThrough } from '../sim/scaling';
import { RULES, SLOTS, SPELL_RANKS, ULTIMATE_LEVELS, abilityFacts, manaOf, wardenOf, type FxKind, type WardenId } from '../sim/wardens';
import { attackRange } from './aim';
import { saved } from '../sim/spells';
import { GEM_COLOR, RES_COLOR, TEAM_COLOR } from './models';
import { itemPicture, metalOf, potionPicture } from './items';
import type { TeamSight } from './sight';

const css = (hex: number) => '#' + hex.toString(16).padStart(6, '0');
const title = (s: string) => s[0].toUpperCase() + s.slice(1);
const minutes = (t: number) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
const clock = (s: GameState) => minutes(Math.floor(s.tick / TICK_RATE));
export const BUILD_KEYS = ['Z', 'X', 'C', 'V'];
export const TRAIN_KEYS = ['F', 'G', 'T', 'Y'];
const PLURAL: Partial<Record<SoldierKind, string>> = { footman: 'footmen', spearman: 'spearmen', archer: 'archers', wolfrider: 'wolf riders', axethrower: 'axe throwers', raider: 'raiders',
  frostmage: 'frost mages', sapper: 'goblin sappers', stalker: 'night stalkers', shieldbearer: 'shieldbearers' };
/** What one order brings, such as "4 footmen". */
export const plural = (u: SoldierKind, count: number = SOLDIERS[u].squad) => `${count} ${PLURAL[u] ?? SOLDIERS[u].name.toLowerCase()}`;
/** Camps a team's raiders can go for now, in the order their keys and numbers follow. */
export const raidTargets = (s: GameState, team: Team) => s.buildings.filter((b) => canRaid(b, team));
export const SPELL_KEYS = ['Q', 'W', 'E', 'R'];
/** One for each potion, and the last for the slot for consumables. */
export const ITEM_KEYS = ['4', '5', '6'];
const KIT_KEY = ITEM_KEYS[POTIONS.length];
const factsOf = (k: ItemKind) => (k === 'kit' ? TOWER_KIT : GEAR[k]);
const mostOf = (k: ItemKind) => (k === 'kit' ? TOWER_KIT.stack : GEAR_MAX);
const percent = (n: number) => `${Math.round(n * 100)}%`;
/** What the things an item adds are good for. */
const WHAT: Partial<Record<keyof Gains, string>> = {
  ad: 'Attack damage makes attacks hit harder, and the abilities of physical and hybrid wardens', ap: 'Ability power makes the abilities of magical and hybrid wardens stronger',
  armor: 'Armor lessens physical damage, also from towers and monsters', resist: 'Magic resistance lessens magical damage',
  health: 'You can take more before you fall, and heal faster everywhere', speed: 'You get around faster',
};
const UNITS: Record<keyof Gains, string> = { ad: 'AD', ap: 'AP', armor: 'armor', resist: 'MR', health: 'health', heal: 'healing per second', speed: 'speed' };
/** Everything an item adds at a level. */
const sumOf = (k: GearKind, level: number) => (Object.entries(GEAR[k].gives) as Array<[keyof Gains, number]>).map(([g, n]) => `+${g === 'speed' ? percent(n * level) : n * level} ${UNITS[g]}`).join(', ');
const KIT_ABOUT = `+${percent(TOWER_KIT.health)} health and +${percent(TOWER_KIT.damage)} damage for one of your team's towers. ${TOWER_KIT.most} at most on each`;
/** What to say about each lasting effect. The others say nothing. */
const FX_CHIPS: Partial<Record<FxKind, [string, number]>> = {
  stun: ['Stunned', 0xffe24a], root: ['Rooted', 0x6ad05a], silence: ['Silenced', 0xd08aff], slow: ['Slowed', 0x7ad0ff], weak: ['Exposed', 0x8a2ac0], burn: ['Burning', 0xff7a1a], doom: ['Storm above', 0xa8d8ff],
  hidden: ['Invisible', 0xa8b8ff], shield: ['Shield', 0x8ac8ff], immune: ['Unstoppable', 0xffe07a], tough: ['Tough', 0xd8c8a8], regen: ['Healing', 0x6aff8a],
  blight: ['Healing halved', 0x9adf3a], tie: ['Chained', 0xc07aff], plate: ['Armor', 0xc3c8cf], honed: ['Sharpened axe', 0xe0c090], ember: ['Smoldering', 0xff7a1a], gale: ['Shots blown away', 0xdccbff], rime: ['Freezing shield', 0xa0e4ff],
  rage: ['Stronger', 0xff4a2a], primed: ['More AD', 0xffe08a], flame: ['Hotter fireballs', 0xffb03a], edge: ['Stronger next hit', 0xd8a0ff], frenzy: ['Faster attacks', 0xff8a4a], speed: ['Swift', 0xffffff], leech: ['Life drain', 0xff3a5a],
};

/** Shown under the health and mana of your warden. */
const STATS = [['ad', 'AD'], ['ap', 'AP'], ['armor', 'Armor'], ['resist', 'MR']] as const;

export interface HudActions {
  send(c: Command): void;
  look(p: Point): void;
  walk(p: Point): void;
  place(kind: BuildingKind): void;
  /** A potion, or after those what is in the slot for consumables. */
  use(slot: number): void;
}

export class Hud {
  private el: HTMLElement;
  private get = <T extends HTMLElement>(q: string) => this.el.querySelector<T>(q)!;
  private map: CanvasRenderingContext2D;
  private ground = document.createElement('canvas');
  private noteTimer = 0;
  private siteKey = '';
  /** Numbered on the minimap while a raider camp is selected. */
  private targets: Building[] = [];

  /** What was clicked in the shop although something else has to go for it. A second click means it. */
  private sure: ItemKind | null = null;
  private sureTimer = 0;
  /** What the shop describes: whatever the pointer was on last. */
  private shown: ItemKind = 'helm';
  private wearing: GameState['players'][number]['gear'] | null = null;
  /** Whether buying this takes off something else, as things stand. */
  private swaps: ((k: ItemKind) => boolean) | null = null;
  private player = 0;
  private warden: WardenId = 'brannoc';
  /** What to call each player, in player order. Null in a match against the computer. */
  private names: string[] | null = null;

  constructor(board: HTMLCanvasElement, private sight: TeamSight, private act: HudActions) {
    this.el = document.getElementById('hud')!;
    this.el.innerHTML = `
      <div id="score" class="panel"></div>
      <div id="stock" class="panel"><div class="cells">${RESOURCES.map((r, i) => `
        <div class="res" data-res="${r}">
          <span class="name"><i class="dot" style="background:${css(RES_COLOR[r])}"></i>${title(r)}</span>
          <span class="amount">0</span>
          <span class="hands"></span>
          <button title="Move one of your workers to ${r}">+1 <kbd>${i + 1}</kbd></button>
        </div>`).join('')}
        <div class="res gems" title="Your team's gems. Bosses drop them"><span class="name"><i class="dot" style="background:${css(GEM_COLOR)}"></i>Gems</span><span class="amount">0</span></div></div>
      </div>
      <div id="note" class="panel" role="status"></div>
      <div id="map" class="panel"><canvas width="448" height="448"></canvas></div>
      <div id="box" hidden></div>
      <div id="deck">
        <div id="picked" class="panel" hidden><strong></strong><span class="soft">Right-click a resource to gather it, or anywhere else to send them there</span></div>
        <div id="site" class="panel" hidden></div>
        <div id="spells" class="panel">
          <div id="level"><strong></strong><div class="xp"><i></i></div><span class="soft"></span></div>
          ${SLOTS.map((k, i) => `<div class="spell" data-spell="${k}">
            <button class="icon"><kbd>${SPELL_KEYS[i]}</kbd><span></span>
              <span class="pips">${'<i></i>'.repeat(SPELL_RANKS)}</span><b class="wait"></b></button>
            <button class="learn" hidden>+</button></div>`).join('')}
          <div id="uses">${ITEM_KEYS.map((key, i) => `<button class="slot" data-use="${i}"><span class="pic"></span><kbd>${key}</kbd><b></b><span class="wait"></span></button>`).join('')}</div>
        </div>
        <div id="main" class="panel">
          <section id="hero">
            <div class="row"><strong id="who"></strong><span id="doing"></span></div>
            <div class="life"><i></i><span></span></div>
            <div class="life mana"><i></i><span></span></div>
            <div id="stats">${STATS.map(([k, name]) => `<span data-stat="${k}"><b></b>${name}</span>`).join('')}</div>
            <div class="row"><span id="crew" class="soft"></span><button id="train">Worker <kbd>B</kbd></button></div>
            <button id="auto" aria-pressed="false" title="When it is on, your warden attacks enemies who come close while standing still. Attacks you order yourself always go on"><span>Auto attack: off</span> <kbd>A</kbd></button>
            <button id="reach" aria-pressed="false" title="Keep a circle around your warden that shows how far you can attack"><span></span> <kbd>Alt</kbd></button>
            <div class="row"><span id="army" class="soft"></span><span id="income" class="soft" title="How much more than at the start everything workers and wardens bring home is worth"></span></div>
            <div class="row"><span id="waiting" class="soft" title="Trained soldiers and mercenaries who set out with the next wave"></span><button id="hold" aria-pressed="false" title="Keep everyone who waits back, to gather a bigger wave. After you let them go they set out with the next one"><span>Hold</span> <kbd>N</kbd></button></div>
            <div id="buffs"></div>
          </section>
          <section><h3>Build</h3><div class="grid">${BUILDABLE.map((k, i) => `
            <button data-build="${k}" title="${BUILDINGS[k].about}">
              <div class="row"><span>${BUILDINGS[k].name}</span><kbd>${BUILD_KEYS[i]}</kbd></div><div class="price"></div></button>`).join('')}
          </div></section>
          <section id="bag"><div class="row"><h3>Equipment</h3><button id="open" title="Look through the shop from anywhere. You can buy in your fountain, or while you wait to return to life">Shop <kbd>P</kbd></button></div>
            <div class="slots">${BODY.map((k) => `<button class="slot" data-wear="${k}"><span class="pic"></span><b></b><span class="part">${BODY_NAMES[k]}</span></button>`).join('')}</div>
          </section>
        </div>
      </div>
      <div id="shop" class="panel" hidden>
        <div class="row"><h2>Shop</h2><button id="close">Close <kbd>P</kbd></button></div>
        <p class="where"></p>
        <div class="split">
          <div id="ware" aria-live="polite"><span class="pic"></span><strong></strong><span class="soft at"></span><p class="gives"></p><p class="soft what"></p><p class="next"></p><p class="fits"></p><p class="old"></p><p class="do"></p></div>
          <div>${[...BODY, 'kit' as const].map((at) => `<div class="part"><h3>${at === 'kit' ? 'Consumable' : BODY_NAMES[at]}</h3>${ITEM_KINDS.filter((k) => (k === 'kit' ? at === 'kit' : GEAR[k].slot === at)).map((k) => `
            <button class="ware" data-buy="${k}" aria-label="${factsOf(k).name}"><span class="pic"></span><b></b><span class="price"></span></button>`).join('')}</div>`).join('')}</div>
        </div>
      </div>
      <div id="help" class="panel shut">
        <h2>How to play</h2>
        <dl>
          <dt><kbd>Right-click</kbd></dt><dd>Walk, attack, or gather with your warden</dd>
          <dt><kbd>Left-click</kbd></dt><dd>Select a building or one of your workers</dd>
          <dt>Drag a box</dt><dd>Select several workers. Your next right-click sends them to a resource or a place, then you control your warden again. Sent to a bare spot, they walk there and go on with their job at the nearest resource of that kind. Workers with nothing to do take the nearest resource of any kind</dd>
          <dt><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd></dt><dd>Move a worker to food, wood or gold</dd>
          <dt><kbd>Q</kbd> <kbd>W</kbd> <kbd>E</kbd> <kbd>R</kbd></dt><dd>Use an ability. With quick targeting, hold the key to see its range and let go to use it at the pointer. With regular targeting, press the key and then left-click. A right-click or <kbd>Esc</kbd> calls it off. Hold <kbd>Shift</kbd> to raise it when you have a point. Rest the pointer on one to read what it does</dd>
          <dt><kbd>Alt</kbd></dt><dd>Tap to show or hide how far you can attack</dd>
          ${RULES.asksToAttack ? '<dt><kbd>A</kbd></dt><dd>Turn auto attack on or off. When it is on, your warden attacks enemies who come close while standing still</dd>' : ''}
          <dt><kbd>B</kbd></dt><dd>Tap to train a worker. Hold to return to your fountain, which restores health and mana</dd>
          <dt><kbd>Z</kbd> to <kbd>V</kbd></dt><dd>Place a building in a small stone circle on your half. Towers fit the large circles along the lanes too</dd>
          <dt>Halfway towers</dt><dd>Stand inside the circle of an unclaimed wizard tower for 8 seconds to claim it for your team. Break an enemy one and it can be claimed again</dd>
          <dt>Waves</dt><dd>Trained soldiers wait inside until the next wave. All of them, on both sides, set out from their keeps at the same moment: every ${WAVE.every} seconds, and every ${WAVE.later} seconds once the match is ${WAVE.after / 60} minutes old. <kbd>N</kbd> holds yours back to gather a bigger wave, and lets them go again. They still count towards your army limit</dd>
          <dt>Barracks levels</dt><dd>Select your barracks and press <kbd>U</kbd> to improve it, twice at most. Each level adds ${LEVELS.squad} soldiers to every squad for the same price, and room for ${LEVELS.room} more in your army, up to ${LEVELS.most}</dd>
          <dt>Income</dt><dd>Whatever workers and wardens bring home is worth ${INCOME.perMinute * 100}% more every minute, until it is worth ${INCOME.most} times as much</dd>
          <dt>Mercenary camps</dt><dd>Beat the guards, then stand in the ring for ${CAPTURE.seconds} seconds to capture one. Select it to hire the three kinds you chose before the match for gold. They set out with the next wave, or from the camp at once if you pay for Send now. They come on top of your army limit, which starts at ${ARMY_MAX}. It has ${HIRES.charges} hires for your whole team, and all of them come back ${HIRES.seconds / 60} minutes after the first is used. The guards attack everyone who comes close</dd>
          <dt>Flying and Flak</dt><dd>Fire drakes fly. Towers can hurt them, and so can everyone with Flak: wardens who fight from afar, with all their abilities, and axe throwers, frost mages and fire drakes. Nobody else can</dd>
          <dt>Standing in the way</dt><dd>Nobody can walk through an enemy, so they have to go round, and a line without gaps holds them off. Friends still let each other through. Dashes and leaps get past, and what flies passes over</dd>
          <dt>Raider camps</dt><dd>Raiders only fight back. Capture theirs the same way, then select it to send a raiding party that turns an enemy camp neutral</dd>
          <dt>Resource camps</dt><dd>Beat the guards and capture one the same way, and your team gets ${SUPPLIES.food} food, ${SUPPLIES.wood} wood or ${SUPPLIES.gold} gold at once. It pays again only after someone breaks it and beats the new guards</dd>
          ${CAMPS.some((c) => c.kind === 'xp') ? '<dt>Experience camps</dt><dd>Purple on the minimap. Clear one, and every warden of your team close by gets extra experience. It fills up again later</dd>' : ''}
          <dt>Boss camp</dt><dd>A boss waits in the lake at the center of the map. Kill it and your team gets ${BOSS_CAMP.gems} gem${BOSS_CAMP.gems === 1 ? '' : 's'} and a buff. Every ${BOSS_CAMP.every / 60} minutes the next one arrives, unless a boss is still alive</dd>
          <dt>Resources</dt><dd>Small ones are quick to gather but run out for good. Large ones never run out, at half the speed</dd>
          <dt>Gold forts</dt><dd>Go in through a gate and break the guardhouse to take the fort. It pays ${FORT_GOLD.amount} gold every ${FORT_GOLD.seconds} seconds, and its archers fight for you</dd>
          <dt>Shop</dt><dd>A merchant stands in your fountain. Click the stall or press <kbd>P</kbd> to look, and buy while you are in the fountain or waiting to return to life. Your warden wears one thing on each part of the body. Buying the same again raises its level, up to ${GEAR_MAX}. Something else for the same part takes its place, and half of what you paid for the old one comes back</dd>
          <dt><kbd>${ITEM_KEYS[0]}</kbd> <kbd>${ITEM_KEYS[1]}</kbd></dt><dd>Drink your health or mana potion. Each fills up again by itself in ${POTIONS[0].refill} seconds</dd>
          <dt><kbd>${KIT_KEY}</kbd></dt><dd>Use a tower kit. The shop sells them for ${TOWER_KIT.gems} gem${TOWER_KIT.gems === 1 ? '' : 's'}. Walk up to one of your team's towers or wizard towers, press the key and click the tower. Each kit gives it ${percent(TOWER_KIT.health)} more health and ${percent(TOWER_KIT.damage)} more damage. A tower takes ${TOWER_KIT.most} at most, and loses them when it falls</dd>
          <dt>Damage</dt><dd>Armor lessens physical damage and magic resistance lessens magical damage: 25 of either takes away a fifth, 100 a half. Soldiers and mercenaries do true damage, which ignores both. Towers and monsters do physical damage, and soldiers have no armor</dd>
          <dt>AD and AP</dt><dd>Swords add attack damage and staffs ability power. Point at an ability to see which of them makes it stronger, and by how much</dd>
          <dt>Counters</dt><dd>Footmen beat archers, archers beat spearmen, spearmen beat footmen. Cavalry beats all three, but wardens and towers beat cavalry</dd>
          <dt>Sight</dt><dd>You see what your team sees. The rest is gray. Nobody sees into or past tall grass from outside it, but you see out of the patch you stand in. Whoever strikes from it shows for 2 seconds</dd>
          <dt><kbd>S</kbd></dt><dd>Stop</dd>
          <dt><kbd>Arrows</kbd></dt><dd>Look around. <kbd>Space</kbd> returns to your warden</dd>
          <dt><kbd>Wheel</kbd></dt><dd>Zoom</dd>
        </dl>
        <button id="toggle">Help <kbd>H</kbd></button>
      </div>
      <div id="cover"></div>`;

    for (const r of RESOURCES) {
      this.get(`[data-res=${r}] button`).addEventListener('click', () => act.send({ player: this.player, type: 'assignWorker', job: r }));
    }
    for (const k of BUILDABLE) this.get(`[data-build=${k}]`).addEventListener('click', () => act.place(k));
    for (const k of ITEM_KINDS) {
      const e = this.get(`[data-buy=${k}]`);
      e.addEventListener('click', () => { this.shown = k; this.buy(k); });
      for (const over of ['pointerenter', 'focus']) e.addEventListener(over, () => { this.shown = k; });
    }
    for (const id of ['#open', '#close']) this.get(id).addEventListener('click', () => this.toggleShop());
    for (const e of this.el.querySelectorAll<HTMLElement>('[data-use]')) e.addEventListener('click', () => act.use(Number(e.dataset.use)));
    for (const e of this.el.querySelectorAll<HTMLElement>('[data-wear]')) e.addEventListener('click', () => { this.shown = this.wearing?.[e.dataset.wear as BodySlot]?.kind ?? GEAR_KINDS.find((g) => GEAR[g].slot === e.dataset.wear)!; this.toggleShop(true); });
    for (const [i, k] of SLOTS.entries()) {
      // Raising is the only thing to do with a click, because a cast needs a direction.
      this.get(`[data-spell=${k}] .learn`).addEventListener('click', () => act.send({ player: this.player, type: 'learn', spell: k }));
      this.get(`[data-spell=${k}] .icon`).addEventListener('click', () => this.note(`Point where it should go and press ${SPELL_KEYS[i]} to use ${wardenOf(this.warden).abilities[k].name}`));
    }
    this.get('#train').addEventListener('click', () => act.send({ player: this.player, type: 'trainWorker' }));
    this.get('#auto').addEventListener('click', () => act.send({ player: this.player, type: 'auto', on: this.get('#auto').getAttribute('aria-pressed') !== 'true' }));
    this.get('#hold').addEventListener('click', () => act.send({ player: this.player, type: 'hold', on: this.get('#hold').getAttribute('aria-pressed') !== 'true' }));
    this.get('#reach').addEventListener('click', () => { attackRange.on = !attackRange.on; });
    this.get('#toggle').addEventListener('click', () => this.toggleHelp());
    // Buttons must not keep the keyboard, or Space would press them again.
    this.el.addEventListener('click', () => { if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur(); });

    const canvas = this.get<HTMLCanvasElement>('#map canvas');
    this.map = canvas.getContext('2d')!;
    // A small copy of the board, so redrawing the minimap stays cheap.
    this.ground.width = this.ground.height = canvas.width;
    const copy = this.ground.getContext('2d')!;
    copy.imageSmoothingQuality = 'high';
    copy.drawImage(board, 0, 0, canvas.width, canvas.width);
    const at = (e: MouseEvent): Point => {
      const b = canvas.getBoundingClientRect();
      return { x: ((e.clientX - b.left) / b.width) * HALF * 2 - HALF, z: ((e.clientY - b.top) / b.height) * HALF * 2 - HALF };
    };
    canvas.addEventListener('pointerdown', (e) => (e.button === 2 ? act.walk(at(e)) : act.look(at(e))));
    canvas.addEventListener('pointermove', (e) => { if (e.buttons & 1) act.look(at(e)); });
  }

  play(player: number, warden: WardenId, names: string[] | null) {
    this.player = player;
    this.warden = warden;
    this.get('#who').textContent = wardenOf(warden).name;
    for (const [i, k] of SLOTS.entries()) {
      const a = wardenOf(warden).abilities[k];
      const e = this.get(`[data-spell=${k}]`);
      e.style.setProperty('--tint', css(a.color));
      e.querySelector<HTMLElement>('.learn')!.title = `Raise ${a.name} (Shift+${SPELL_KEYS[i]})`;
    }
    this.names = names;
    this.might = '';
    this.siteKey = '';
    const { class: c } = wardenOf(warden);
    this.shown = c === 'Magical' ? 'staff' : c === 'Hybrid' ? 'runeblade' : 'sword';
    this.toggleShop(false);
  }

  toggleShop(open = this.get('#shop').hidden !== false) {
    this.get('#shop').hidden = !open;
  }
  get shopping() { return !this.get('#shop').hidden; }

  private buy(k: ItemKind) {
    const swap = this.swaps?.(k);
    clearTimeout(this.sureTimer);
    if (swap && this.sure !== k) {
      this.sure = k;
      this.sureTimer = window.setTimeout(() => { this.sure = null; }, 5000);
      return;
    }
    this.sure = null;
    this.act.send({ player: this.player, type: 'buy', item: k });
  }

  private drawItems(s: GameState, using: boolean) {
    const p = s.players[this.player];
    const near = atShop(s, this.player);
    this.wearing = p.gear;
    this.swaps = (k) => !buyProblem(s, this.player, k) && RESOURCES.every((r) => k === 'kit' || s.stock[p.team][r] >= gearCost(k, 0)[r]) && !!replacedBy(p, k);
    for (const k of BODY) {
      const [e, it] = [this.get(`[data-wear=${k}]`), p.gear[k]];
      this.html(e.querySelector('.pic')!, itemPicture(it?.kind ?? GEAR_KINDS.find((g) => GEAR[g].slot === k)!, it?.level));
      this.html(e.querySelector('b')!, it ? '<i></i>'.repeat(it.level) : '');
      const tip = it ? `${GEAR[it.kind].name}, level ${it.level} of ${GEAR_MAX}: ${GEAR[it.kind].about} per level` : `${BODY_NAMES[k]}: nothing yet. The shop sells ${GEAR_KINDS.filter((g) => GEAR[g].slot === k).map((g) => GEAR[g].name.toLowerCase()).join(', ')}`;
      if (e.title !== tip) e.title = tip;
      e.classList.toggle('empty', !it);
      e.style.setProperty('--metal', it ? metalOf(it.level)[1] : 'transparent');
    }
    for (const [i, o] of POTIONS.entries()) {
      const [e, left] = [this.get(`[data-use="${i}"]`), p.potions[i]];
      const on = drinking(p, i);
      this.html(e.querySelector('.pic')!, potionPicture(i, on ? (left - o.refill + o.seconds) / o.seconds : 1 - left / (o.refill - o.seconds)));
      this.set(`[data-use="${i}"] .wait`, left > 0 ? String(Math.ceil(left)) : '');
      e.classList.toggle('waiting', left > 0 && !on);
      e.classList.toggle('on', on);
      e.style.setProperty('--metal', css(o.color));
      const tip = `${o.name}: ${o.about.toLowerCase()}. It fills up again by itself in ${o.refill} seconds`;
      if (e.title !== tip) e.title = tip;
    }
    const kit = this.get(`[data-use="${POTIONS.length}"]`);
    this.html(kit.querySelector('.pic')!, itemPicture('kit'));
    this.html(kit.querySelector('b')!, p.kits ? String(p.kits) : '');
    kit.classList.toggle('empty', !p.kits);
    kit.classList.toggle('on', using);
    kit.style.setProperty('--metal', p.kits ? css(GEM_COLOR) : 'transparent');
    const tip = p.kits ? `Tower kit: ${KIT_ABOUT}. Press ${KIT_KEY} next to the tower, then click it` : 'Consumables: nothing yet. The shop sells tower kits for gems';
    if (kit.title !== tip) kit.title = tip;

    this.get('#open').classList.toggle('on', near);
    if (!this.shopping) return;
    this.set('#shop .where', near ? isAlive(heroOf(s, this.player)) ? 'You are in your fountain. Point at an item to read about it, and click to buy it' : 'Buy something while you wait to return to life' : 'Return to your fountain to buy. Hold B to go there');
    for (const k of ITEM_KINDS) {
      const e = this.get(`[data-buy=${k}]`);
      const have = itemOf(p, k);
      const full = have >= mostOf(k);
      this.html(e.querySelector('.pic')!, itemPicture(k, have + (full ? 0 : 1)));
      this.html(e.querySelector('b')!, k === 'kit' ? (have ? String(have) : '') : '<i></i>'.repeat(have));
      const cost = k === 'kit' ? null : gearCost(k, have);
      this.html(e.querySelector('.price')!, full ? '<span>Full</span>' : cost ? this.price(cost, s.stock[p.team])
        : `<span class="${s.gems[p.team] < TOWER_KIT.gems ? 'short' : ''}"><i class="dot" style="background:${css(GEM_COLOR)}"></i>${TOWER_KIT.gems}</span>`);
      e.style.setProperty('--metal', k === 'kit' ? css(GEM_COLOR) : metalOf(have)[1]);
      e.classList.toggle('worn', have > 0);
      e.classList.toggle('shown', this.shown === k);
      e.classList.toggle('sure', this.sure === k && !!replacedBy(p, k));
      // Not really disabled, or the pointer could not ask what it is.
      const off = !!buyProblem(s, this.player, k);
      e.setAttribute('aria-disabled', String(off));
      e.classList.toggle('poor', off || (cost ? !canAfford(s.stock[p.team], cost) : s.gems[p.team] < TOWER_KIT.gems));
    }
    this.describe(s, this.shown);
  }

  /** The pane at the left of the shop. */
  private describe(s: GameState, k: ItemKind) {
    const p = s.players[this.player];
    const have = itemOf(p, k);
    const full = have >= mostOf(k);
    const old = replacedBy(p, k);
    const name = (g: GearKind) => GEAR[g].name.toLowerCase();
    const say = (part: string, text: string) => this.set(`#ware ${part}`, text);
    this.html(this.get('#ware .pic'), itemPicture(k, have + (full ? 0 : 1)));
    say('strong', factsOf(k).name);
    say('.at', k === 'kit' ? `Consumable${have ? `, you carry ${have}` : ''}` : `${BODY_NAMES[GEAR[k].slot]}${have ? `, level ${have} of ${GEAR_MAX}` : ''}`);
    say('.gives', k === 'kit' ? `+${percent(TOWER_KIT.health)} health and +${percent(TOWER_KIT.damage)} damage for a tower` : `${GEAR[k].about} per level`);
    say('.what', k === 'kit' ? `Use it on one of your team's towers with ${KIT_KEY}. A tower takes ${TOWER_KIT.most} at most, and loses them when it falls` : (Object.keys(GEAR[k].gives) as Array<keyof Gains>).flatMap((g) => WHAT[g] ?? []).join('. '));
    say('.next', k === 'kit' || !have ? '' : full ? `You have all of it: ${sumOf(k, have)}` : `Now ${sumOf(k, have)}. Next level ${sumOf(k, have + 1)}`);
    say('.fits', this.fits(k));
    say('.old', old ? `Replaces your ${name(old.kind)}, level ${old.level}. Half of what you paid for it comes back` : '');
    const poor = k === 'kit' ? s.gems[p.team] < TOWER_KIT.gems : !canAfford(s.stock[p.team], gearCost(k, have));
    const sure = this.sure === k && !!old;
    say('.do', full ? (k === 'kit' ? 'You carry the most you can' : 'Highest level') : !atShop(s, this.player) ? '' : poor ? (k === 'kit' ? 'Not enough gems. The boss at the center drops them' : 'You can\'t afford it yet') : sure ? `Click again to give up your ${name(old.kind)}` : k !== 'kit' && have ? `Click to raise it to level ${have + 1}` : 'Click to buy it');
    this.get('#ware .do').classList.toggle('sure', sure && !poor);
  }

  /** A warning about something for more damage that this warden's abilities make no use of. */
  private fits(k: ItemKind) {
    const { class: c, name } = wardenOf(this.warden);
    if (!c || k === 'kit') return '';
    const { ad, ap }: Gains = GEAR[k].gives;
    if (!ad && !ap) return '';
    if (ad && ap) return c === 'Hybrid' ? '' : `Only half of it helps ${name}'s abilities`;
    return c === 'Hybrid' || c === (ad ? 'Physical' : 'Magical') ? '' : `Does nothing for ${name}'s abilities`;
  }

  toggleHelp() {
    const shut = this.get('#help').classList.toggle('shut');
    this.get('#toggle').innerHTML = `${shut ? 'Help' : 'Hide help'} <kbd>H</kbd>`;
  }

  note(text: string) {
    const n = this.get('#note');
    n.textContent = text;
    n.classList.add('on');
    clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => n.classList.remove('on'), 2600);
  }

  /** The box being dragged around workers, in screen pixels. */
  box(b: { x0: number; y0: number; x1: number; y1: number } | null) {
    const e = this.get('#box');
    e.hidden = !b;
    if (b) e.style.cssText = `left:${Math.min(b.x0, b.x1)}px;top:${Math.min(b.y0, b.y1)}px;width:${Math.abs(b.x1 - b.x0)}px;height:${Math.abs(b.y1 - b.y0)}px`;
  }

  private drawPicked(s: GameState, crew: ReadonlySet<number>) {
    this.get('#picked').hidden = !crew.size;
    if (!crew.size) return;
    const jobs = [...crew].map((id) => unitById(s, id)?.job);
    const parts = RESOURCES.flatMap((r) => { const n = jobs.filter((j) => j === r).length; return n ? [`${n} on ${r}`] : []; });
    this.set('#picked strong', `${crew.size} worker${crew.size === 1 ? '' : 's'} selected${parts.length ? `: ${parts.join(', ')}` : ''}`);
  }

  float(text: string, res: Resource | 'gem' | 'xp', at: { x: number; y: number }) {
    if (at.x < 0 || at.y < 0 || at.x > innerWidth || at.y > innerHeight) return;
    const f = document.createElement('div');
    f.className = 'float';
    f.textContent = text;
    f.style.cssText = `left:${at.x}px;top:${at.y}px;color:${css(res === 'xp' ? 0xc7a6ff : res === 'gem' ? GEM_COLOR : RES_COLOR[res])}`;
    f.addEventListener('animationend', () => f.remove());
    this.el.prepend(f);
  }

  private name(s: GameState, id: number) {
    if (id === this.player) return 'You';
    if (this.names) return this.names[id];
    const { team } = s.players[id];
    const nth = s.players.filter((p) => p.team === team && p.id <= id && p.id !== this.player).length;
    if (team !== s.players[this.player].team) return `Opponent ${nth}`;
    return s.players.filter((p) => p.team === team).length > 2 ? `Teammate ${nth}` : 'Teammate';
  }

  private set(q: string, text: string) {
    const e = this.get(q);
    if (e.textContent !== text) e.textContent = text;
  }
  private html(e: HTMLElement, html: string) {
    if (e.dataset.html === html) return;
    e.dataset.html = html;
    e.innerHTML = html;
  }
  private price(cost: Stock, stock: Stock) {
    return RESOURCES.filter((r) => cost[r]).map((r) =>
      `<span class="${stock[r] < cost[r] ? 'short' : ''}"><i class="dot" style="background:${css(RES_COLOR[r])}"></i>${cost[r]}</span>`).join('');
  }

  update(s: GameState, focus: Point, zoom: number, selected: number | null, placing: BuildingKind | null, chosen: ReadonlySet<number>, using: boolean) {
    const p = s.players[this.player];
    const stock = s.stock[p.team];
    const hero = heroOf(s, this.player);
    const crew = workersOf(s, this.player);
    for (const r of RESOURCES) {
      const hands = crew.filter((w) => w.job === r).length;
      this.set(`[data-res=${r}] .amount`, String(Math.floor(stock[r] + 1e-6)));
      this.set(`[data-res=${r}] .hands`, `${hands} worker${hands === 1 ? '' : 's'}`);
    }
    this.set('.gems .amount', String(s.gems[p.team]));
    const hp = Math.max(0, Math.ceil(hero.hp));
    this.get('#hero .life i').style.transform = `scaleX(${hp / hero.maxHp})`;
    this.set('#hero .life span', `${hp} / ${hero.maxHp}`);

    this.life = hero.hp;
    this.get('#hero .mana i').style.transform = `scaleX(${p.mana / HERO.mana})`;
    this.set('#hero .mana span', `${Math.floor(p.mana)} / ${HERO.mana}`);
    this.drawSpells(p);
    this.drawStats(s);

    let doing = 'Ready';
    if (!isAlive(hero)) doing = `Back in ${Math.ceil(hero.respawn)}s`;
    else if (hero.recall > 0) doing = `Returning in ${Math.ceil(hero.recall)}s`;
    else if (hero.returning && hero.carry) doing = `Bringing ${Math.floor(hero.carry.amount)} ${hero.carry.res}`;
    else if (hero.order.kind === 'gather') {
      const res = NODES[hero.order.node].res;
      doing = hero.working ? `Gathering ${Math.floor(hero.carry?.amount ?? 0)} / ${HERO.carry}` : `Going to gather ${res}`;
    } else if (hero.order.kind === 'attack') doing = 'Fighting';
    else if (hero.order.kind === 'move') doing = 'Walking';
    if (isAlive(hero) && isHidden(s, hero)) doing = doing === 'Ready' ? 'Hidden' : `${doing}, hidden`;
    this.set('#doing', doing);
    this.get('#reach').setAttribute('aria-pressed', String(attackRange.on));
    this.set('#reach span', `Attack range: ${attackRange.on ? 'on' : 'off'}`);
    this.get('#auto').hidden = !RULES.asksToAttack;
    this.get('#auto').setAttribute('aria-pressed', String(p.auto));
    this.set('#auto span', `Auto attack: ${p.auto ? 'on' : 'off'}`);
    const wait = p.training.length ? ` (${Math.ceil(p.training[0])}s)` : '';
    this.set('#crew', `Workers ${crew.length} / ${WORKER.max}${wait}`);
    this.get('#crew').title = `Everything your team brings home is worth ${Math.floor((incomeOf(s) - 1) * 100)}% more than at the start. That grows up to ${(INCOME.most - 1) * 100}%`;
    this.set('#income', `Income +${Math.floor((incomeOf(s) - 1) * 100)}%`);
    const waiting = waitingOf(s, this.player);
    const hired = [...armyOf(s, this.player), ...waiting].filter(isHired).length;
    this.set('#waiting', p.hold ? `Held back: ${waiting.length || 'nobody'}` : `Next wave: ${waiting.length || 'nobody'} ready`);
    this.get('#hold').setAttribute('aria-pressed', String(p.hold));
    this.set('#hold span', p.hold ? 'Let go' : 'Hold');
    this.set('#army', `Army ${armySize(s, this.player)} / ${armyMax(s, this.player)}${hired ? ` + ${hired} hired` : ''}`);
    const train = this.get<HTMLButtonElement>('#train');
    train.disabled = crew.length + p.training.length >= WORKER.max;
    train.title = `Train a worker for ${WORKER.cost.food} food`;
    train.classList.toggle('poor', stock.food < WORKER.cost.food);
    this.html(this.get('#buffs'), (Object.keys(hero.buffs) as BuffKind[]).map((k) =>
      `<span title="${BUFFS[k].about}"><i class="dot" style="background:${css(BUFFS[k].color)}"></i>${BUFFS[k].name} ${Math.ceil(hero.buffs[k]!)}s</span>`).join('')
      + (Object.keys(hero.fx) as FxKind[]).flatMap((k) => (FX_CHIPS[k] ? [`<span><i class="dot" style="background:${css(FX_CHIPS[k][1])}"></i>${FX_CHIPS[k][0]}${k === 'shield' || k === 'plate' ? ` ${Math.ceil(hero.fx[k]!.power)}` : ''}</span>`] : [])).join(''));

    for (const k of BUILDABLE) {
      const b = this.get(`[data-build=${k}]`);
      this.html(b.querySelector('.price')!, this.price(BUILDINGS[k].cost, stock));
      b.classList.toggle('poor', RESOURCES.some((r) => stock[r] < BUILDINGS[k].cost[r]));
      b.classList.toggle('on', placing === k);
    }
    this.drawItems(s, using);
    this.drawSite(s, selected === null ? undefined : buildingById(s, selected), stock);
    this.drawPicked(s, chosen);
    this.drawScore(s);
    this.drawMap(s, focus, zoom);
  }

  /** Health left, for abilities that are paid with it. */
  private life: number | null = null;

  /** What the texts of the abilities were last written for. */
  private might = '';
  private drawStats(s: GameState) {
    const p = s.players[this.player];
    const hero = heroOf(s, this.player);
    const m = mightOf(p, hero);
    const less = (n: number) => percent(1 - getsThrough(n));
    const [armor, resist] = [armorOf(p), resistOf(p)];
    const tips = {
      ad: `Attack damage. Each attack does ${Math.round(damageOf(s, hero))} ${dealsOf(s, hero)} damage. Bonus AD, ${m.ad} now, comes from the Sword and some abilities`,
      ap: 'Ability power. It comes from the Staff',
      armor: `Armor. You take ${less(armor)} less physical damage. Soldiers and mercenaries do true damage, which ignores it`,
      resist: `Magic resistance. You take ${less(resist)} less magical damage. Soldiers and mercenaries do true damage, which ignores it`,
    };
    const values = { ad: wardenOf(p.warden).damage + m.ad, ap: m.ap, armor, resist };
    for (const [k] of STATS) {
      this.set(`[data-stat=${k}] b`, String(Math.round(values[k])));
      const e = this.get(`[data-stat=${k}]`);
      if (e.title !== tips[k]) e.title = tips[k];
    }
    const now = `${this.warden} ${m.ad} ${m.ap}`;
    if (this.might === now) return;
    this.might = now;
    for (const k of SLOTS) {
      const a = wardenOf(this.warden).abilities[k];
      this.get(`[data-spell=${k}] .icon`).title = `${a.name}: ${a.about}.\n${abilityFacts(a, m)}`;
    }
  }

  private drawSpells(p: GameState['players'][number]) {
    const full = p.level >= LEVEL_MAX;
    this.set('#level strong', `Level ${p.level}`);
    this.get('#level .xp i').style.transform = `scaleX(${full ? 1 : p.xp / xpToNext(p.level)})`;
    this.set('#level span', p.points ? `${p.points} spell point${p.points === 1 ? '' : 's'}` : full ? 'Highest level' : `${Math.floor(p.xp)} / ${xpToNext(p.level)} XP`);
    for (const k of SLOTS) {
      const a = wardenOf(this.warden).abilities[k];
      const e = this.get(`[data-spell=${k}]`);
      const wait = p.cooldowns[k];
      const rank = p.spells[k];
      e.classList.toggle('unknown', !rank);
      e.classList.toggle('waiting', wait > 0);
      e.classList.toggle('dry', rank > 0 && (p.mana < manaOf(a, rank) || (a.health ?? 0) >= (this.life ?? Infinity)));
      e.classList.toggle('busy', !!p.busy && p.busy.slot !== k);
      e.classList.toggle('going', p.busy?.slot === k);
      this.set(`[data-spell=${k}] .wait`, wait > 0 ? String(Math.ceil(wait)) : '');
      const locked = k === 'r' && !rank && p.level < ULTIMATE_LEVELS[0];
      this.set(`[data-spell=${k}] .icon span`, locked ? `Level ${ULTIMATE_LEVELS[0]}` : a.spends && saved(p) >= 1 ? `${a.name} +${Math.round(saved(p))}` : a.name);
      e.querySelectorAll('.pips i').forEach((pip, i) => pip.classList.toggle('on', i < rank));
      e.querySelector<HTMLElement>('.learn')!.hidden = !!learnProblem(p, k);
    }
  }

  private drawScore(s: GameState) {
    const mine = s.players[this.player].team;
    const team = (t: 'good' | 'evil') => {
      const keep = keepOf(s, t);
      const share = keep ? keep.hp / maxHpOf(keep) : 0;
      return `<div class="keep" title="${t === mine ? 'Your' : 'Enemy'} keep"><i style="background:${css(TEAM_COLOR[t])};transform:scaleX(${share.toFixed(3)})"></i></div>
        ${s.players.filter((p) => p.team === t).map((p) => `<div class="who" title="Warden, level, kills / deaths"><i class="dot" style="background:${css(TEAM_COLOR[t])}"></i>
          <span>${this.name(s, p.id)}</span><span class="soft">${wardenOf(p.warden).name}, lv ${p.level}, ${p.kills} / ${p.deaths}</span></div>`).join('')}`;
    };
    this.html(this.get('#score'), `<div class="row"><div class="clock">${clock(s)}</div><div class="wave" title="Everyone's soldiers set out at the same moment: every ${WAVE.every} seconds, and every ${WAVE.later} after ${WAVE.after / 60} minutes">Next wave ${minutes(Math.ceil(nextWave(s)))}</div></div>${team(mine)}${team(enemyOf(mine))}`);
  }

  /** The panel for the building you have selected. */
  private drawSite(s: GameState, b: Building | undefined, stock: Stock) {
    const site = this.get('#site');
    site.hidden = !b;
    this.targets = [];
    if (!b) { this.siteKey = ''; return; }
    const st = BUILDINGS[b.kind];
    const mine = b.owner === this.player;
    const trains = st.trains as SoldierKind[];
    const owner = b.owner === null ? (b.team === s.players[this.player].team ? 'your team' : 'the enemy') : this.name(s, b.owner);
    const active = mine && b.built >= 1 && trains.length > 0;
    const { team } = s.players[this.player];
    const hires = b.kind === 'mercs' && b.team === team;
    if (b.kind === 'raiders' && b.team === team) this.targets = raidTargets(s, team);
    // Rebuild the buttons only when they change, so clicks are never lost between frames.
    const key = [b.id, active, b.lane, b.repeat, b.team, b.level, ...this.targets.map((t) => t.id)].join();
    if (key !== this.siteKey) {
      this.siteKey = key;
      site.innerHTML = `
        <div class="row"><strong>${b.kind === 'supplies' ? `${title(CAMPS[b.camp!].holds!)} camp` : st.name}</strong><span class="soft state"></span></div>
        <div class="life"><i></i><span></span></div>
        <div class="soft what"></div>
        ${active ? `<div class="acts">
          ${trains.map((u, i) => `<div class="kind"><button data-train="${u}" title="${SOLDIERS[u].about}"><div class="row"><span>${plural(u, squadOf(b, u))}</span><kbd>${TRAIN_KEYS[i]}</kbd></div><div class="price"></div></button>
            <button data-repeat="${u}" class="${b.repeat === u ? 'on' : ''}" title="Keep training these whenever you can afford it">Repeat</button></div>`).join('')}
          ${levelCost(b) ? `<button data-improve title="${LEVELS.squad} more soldiers in every squad for the same price, and room for ${LEVELS.room} more in your army, up to ${LEVELS.most}"><div class="row"><span>Level ${b.level + 2}</span><kbd>U</kbd></div><div class="price"></div></button>` : ''}
          <button data-lane title="Where units from here will march, also those waiting for the next wave">Lane: ${b.lane}<br><kbd>L</kbd> to switch</button>
        </div>` : ''}
        ${takesKits(b.kind) && b.team === team && b.built >= 1 ? `<div class="kits"><span class="soft">Tower kits</span>${Array.from({ length: TOWER_KIT.most }, (_, i) => `<i class="${i < b.level ? 'in' : ''}"></i>`).join('')}<button data-fit hidden>Use a kit</button></div>` : ''}
        ${hires ? `<div class="hires" title="Your whole team shares these. Every hire uses one">${'<i></i>'.repeat(HIRES.charges)}</div>
        <div class="acts">
          ${s.players[this.player].mercs.map((u, i) => `<div class="kind"><button data-hire="${u}" title="${SOLDIERS[u].about}. They set out from your keep with the next wave"><div class="row"><span>${SOLDIERS[u].squad} ${PLURAL[u] ?? SOLDIERS[u].name.toLowerCase()}</span><kbd>${TRAIN_KEYS[i]}</kbd></div><div class="price"></div></button>
            <button data-hire="${u}" data-now title="They march from this camp at once, for more gold"><div class="row"><span>Send now</span><kbd>Shift ${TRAIN_KEYS[i]}</kbd></div><div class="price"></div></button></div>`).join('')}
          <button data-lane title="Where mercenaries from here will march, also those of yours waiting for the next wave">Lane: ${b.lane}<br><kbd>L</kbd> to switch</button>
        </div>` : ''}
        ${this.targets.length ? `<div class="acts">
          ${this.targets.map((t, i) => `<button data-raid="${t.id}" title="Send raiders here. The number is on the minimap">
            <div class="row"><span>Raid camp ${i + 1}</span>${TRAIN_KEYS[i] ? `<kbd>${TRAIN_KEYS[i]}</kbd>` : ''}</div><div class="price">${t.kind === 'raiders' ? 'Raiders' : t.kind === 'supplies' ? title(CAMPS[t.camp!].holds!) : 'Mercenaries'}, ${t.x + t.z < 0 ? 'top' : 'bottom'} side</div></button>`).join('')}
        </div>` : ''}`;
      for (const e of site.querySelectorAll<HTMLElement>('[data-hire]')) {
        e.addEventListener('click', () => this.act.send({ player: this.player, type: 'hire', building: b.id, unit: e.dataset.hire as SoldierKind, ...('now' in e.dataset ? { now: true } : {}) }));
      }
      for (const e of site.querySelectorAll<HTMLElement>('[data-raid]')) {
        e.addEventListener('click', () => this.act.send({ player: this.player, type: 'raid', building: b.id, target: Number(e.dataset.raid) }));
      }
      for (const e of site.querySelectorAll<HTMLElement>('[data-train]')) {
        e.addEventListener('click', () => this.act.send({ player: this.player, type: 'train', building: b.id, unit: e.dataset.train as SoldierKind }));
      }
      for (const e of site.querySelectorAll<HTMLElement>('[data-repeat]')) {
        const unit = e.dataset.repeat as SoldierKind;
        e.addEventListener('click', () => this.act.send({ player: this.player, type: 'repeat', building: b.id, unit: b.repeat === unit ? null : unit }));
      }
      site.querySelector('[data-fit]')?.addEventListener('click', () => {
        this.act.send({ player: this.player, type: 'use', target: b.id });
      });
      site.querySelector('[data-improve]')?.addEventListener('click', () => this.act.send({ player: this.player, type: 'improve', building: b.id }));
      site.querySelector('[data-lane]')?.addEventListener('click', () => this.switchLane(b));
    }
    const fit = site.querySelector<HTMLElement>('[data-fit]');
    if (fit) {
      fit.hidden = !s.players[this.player].kits || b.level >= TOWER_KIT.most;
      const problem = kitProblem(s, this.player, b);
      fit.classList.toggle('poor', !!problem);
      fit.title = problem ?? KIT_ABOUT;
    }
    const [better, next] = [site.querySelector<HTMLElement>('[data-improve]'), levelCost(b)];
    if (better && next) {
      this.html(better.querySelector('.price')!, this.price(next, stock));
      better.classList.toggle('poor', RESOURCES.some((r) => stock[r] < next[r]));
    }
    for (const e of site.querySelectorAll<HTMLElement>('[data-train]')) {
      this.html(e.querySelector('.price')!, this.price(SOLDIERS[e.dataset.train as SoldierKind].cost, stock));
    }
    for (const e of site.querySelectorAll<HTMLElement>('[data-hire]')) {
      const unit = e.dataset.hire as SoldierKind;
      const cost = 'now' in e.dataset ? rushCost(unit) : SOLDIERS[unit].cost;
      this.html(e.querySelector('.price')!, this.price(cost, stock));
      e.classList.toggle('poor', b.charges < 1 || stock.gold < cost.gold);
    }
    site.querySelectorAll('.hires i').forEach((e, i) => e.classList.toggle('left', i < b.charges));
    for (const e of site.querySelectorAll<HTMLElement>('[data-raid]')) e.classList.toggle('poor', b.cooldown > 0);
    const hp = Math.ceil(b.hp);
    this.get('#site .life i').style.transform = `scaleX(${hp / maxHpOf(b)})`;
    this.set('#site .life span', `${hp} / ${Math.round(maxHpOf(b))}`);
    this.set('#site .state', b.built < 1 ? `Being built, ${Math.floor(b.built * 100)}%` : mine ? (b.kind === 'barracks' ? `Yours, level ${b.level + 1}` : 'Yours') : b.team === 'neutral' ? 'Unclaimed' : `Belongs to ${owner}`);
    const queue = b.queue.length
      ? `Training ${plural(b.queue[0].unit, squadOf(b, b.queue[0].unit)).toLowerCase()}, ${Math.ceil(b.queue[0].left)}s${b.queue.length > 1 ? `, then ${b.queue.length - 1} more` : ''}`
      : b.team === 'neutral' ? this.howToTake(s, b)
      : hires && b.cooldown > 0 ? `${b.charges ? `${b.charges} of ${HIRES.charges} hires left` : 'Nobody left to hire'}. All ${HIRES.charges} are back in ${minutes(Math.ceil(b.cooldown))}`
      : hires ? `${HIRES.charges} hires ready, shared by your team`
      : b.kind === 'raiders' && b.team === team ? (b.cooldown > 0 ? `The next raiding party is ready in ${Math.ceil(b.cooldown)}s` : this.targets.length ? 'A raiding party is ready. Choose a camp to break' : 'A raiding party is ready, but the enemy holds no camp')
      : st.about;
    this.set('#site .what', queue);
  }

  private howToTake(s: GameState, b: Building): string {
    if (b.kind === 'guardhouse') return 'Break the guardhouse to take the fort. Brutes and archers defend it';
    const { holds } = CAMPS[b.camp ?? 0];
    const wait = b.kind === 'supplies' ? `Keep a warden in its circle for ${CAPTURE.seconds} seconds, with no enemy warden there, to win ${SUPPLIES[holds!]} ${holds}` : `Keep a warden in its circle for ${claimOf(b.kind)!.seconds} seconds to claim it, with no enemy warden there`;
    // What the guards are up to is only known to those who can see the camp.
    if (b.camp === null || s.camps[b.camp].cleared) return wait;
    if (this.sight.sees(b) && s.camps[b.camp].respawn > 0) return `Its guards return in ${Math.ceil(s.camps[b.camp].respawn)}s. Beat them to capture it`;
    if (b.kind === 'supplies') return `Holds ${SUPPLIES[holds!]} ${holds}. Beat the guards, then keep a warden in its circle to win it`;
    return 'Beat the guards, then keep a warden in its circle to capture it';
  }

  switchLane(b: Building) {
    this.act.send({ player: this.player, type: 'setLane', building: b.id, lane: b.lane === 'top' ? 'bottom' : 'top' });
  }

  result(s: GameState): string {
    const won = s.winner === s.players[this.player].team;
    const total = (st: Stock) => Math.round(RESOURCES.reduce((n, r) => n + st[r], 0));
    return `<h1>${won ? 'Victory' : 'Defeat'}</h1>
      <p>${won ? 'The enemy keep has fallen' : 'Your keep has fallen'} after ${clock(s)}.</p>
      <table><tr><th></th><th>Warden</th><th>Kills</th><th>Deaths</th><th>Gathered</th><th>Spent</th></tr>
      ${s.players.map((p) => `<tr><td>${this.name(s, p.id)}</td><td>${wardenOf(p.warden).name}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${total(p.gathered)}</td><td>${total(p.spent)}</td></tr>`).join('')}</table>`;
  }

  private drawMap(s: GameState, focus: Point, zoom: number) {
    const c = this.map;
    const size = c.canvas.width;
    const at = (v: number) => ((v + HALF) / (HALF * 2)) * size;
    const dot = (p: Point, r: number, fill: string, edge = '#0009') => {
      c.beginPath();
      c.arc(at(p.x), at(p.z), r, 0, Math.PI * 2);
      c.fillStyle = fill;
      c.fill();
      c.strokeStyle = edge;
      c.lineWidth = 1.5;
      c.stroke();
    };
    c.drawImage(this.ground, 0, 0, size, size);
    NODES.forEach((n, i) => { if (this.sight.nodes[i] > 0) dot(n, n.endless ? 7 : n.res === 'wood' ? 2.5 : 4, css(RES_COLOR[n.res])); });
    for (const f of FORTS) dot(f, 6, css(RES_COLOR.gold));
    for (const c of CAMPS) if (c.kind === 'xp') dot(c, 6, '#b48aff');
    for (const t of ['good', 'evil'] as const) dot(FOUNTAINS[t], 9, t === 'good' ? '#7fe6ff' : '#ff8aa4');
    c.drawImage(this.sight.shade, 0, 0, size, size);
    for (const b of this.sight.known.values()) {
      const half = b.kind === 'keep' ? 13 : b.kind === 'tower' || b.kind === 'wizard' || b.camp !== null ? 5 : 7;
      c.globalAlpha = b.built < 1 ? 0.5 : 1;
      c.fillStyle = b.team === 'neutral' ? '#cfc8b8' : css(TEAM_COLOR[b.team]);
      c.strokeStyle = b.owner === this.player ? '#fff' : '#000b';
      c.lineWidth = 2;
      c.fillRect(at(b.x) - half, at(b.z) - half, half * 2, half * 2);
      c.strokeRect(at(b.x) - half, at(b.z) - half, half * 2, half * 2);
      const holds = b.camp === null ? null : CAMPS[b.camp].holds;
      if (holds) dot(b, 3, css(RES_COLOR[holds]));
    }
    c.globalAlpha = 1;
    c.font = '700 22px "Trebuchet MS", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    this.targets.forEach((t, i) => {
      dot(t, 15, '#b8323a', '#fff');
      c.fillStyle = '#fff';
      c.fillText(String(i + 1), at(t.x), at(t.z) + 1);
    });
    for (const u of s.units) {
      if (!isAlive(u) || u.kind === 'hero' || !this.sight.sees(u)) continue;
      if (isMonster(u) && u.team === 'neutral') dot(u, isBoss(u.kind) ? 9 : 3, isBoss(u.kind) ? '#e8853a' : '#9bd04a');
      else dot(u, u.kind === 'worker' ? 3 : 4, u.team === 'good' ? (u.kind === 'worker' ? '#bcd3ff' : '#5f9bff') : u.kind === 'worker' ? '#ffc4bd' : '#ff5a4c');
    }
    for (const p of s.players) {
      const h = heroOf(s, p.id);
      if (isAlive(h) && this.sight.sees(h)) dot(h, 9, css(TEAM_COLOR[p.team]), p.id === this.player ? '#fff' : '#000');
    }
    c.strokeStyle = '#fffc';
    c.lineWidth = 2;
    const tall = (zoom * 0.83 * size) / (HALF * 2);
    const wide = (zoom * 0.69 * (innerWidth / innerHeight) * size) / (HALF * 2);
    c.strokeRect(at(focus.x) - wide / 2, at(focus.z) - tall / 2, wide, tall);
    for (const m of s.meteors) if (this.sight.seesAt(m)) dot(m, 7, '#0000', '#ff3a2a');
    // Mark a keep that is in danger.
    for (const team of ['good', 'evil'] as const) {
      const k = keepOf(s, team);
      if (k && k.hp < maxHpOf(k) * 0.5 && s.tick % 20 < 10) dot(BASES[team], 18, '#0000', '#ffdf4a');
    }
  }
}

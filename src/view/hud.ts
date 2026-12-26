import './hud.css';
import {
  ARMY_MAX, BOSS_CAMP, BUFFS, BUILDABLE, BUILDINGS, CAPTURE, FORT_GOLD, HERO, HIRES, LEVEL_MAX, MERCS, RESOURCES, SOLDIERS, SUPPLIES, TICK_RATE, UPGRADES,
  UPGRADE_MAX, WORKER, isBoss, upgradeCost, xpToNext,
  type BuffKind, type BuildingKind, type Resource, type SoldierKind, type Stock, type UpgradeKind,
} from '../sim/balance';
import {
  armySize, buildingById, canRaid, claimOf, enemyOf, heroOf, isAlive, isMonster, keepOf, learnProblem, maxHpOf, unitById, workersOf, type Building, type Command, type GameState,
} from '../sim/game';
import { BASES, CAMPS, FORTS, FOUNTAINS, HALF, NODES, type Point, type Team } from '../sim/map';
import { isHidden } from '../sim/sight';
import { RULES, SLOTS, SPELL_RANKS, ULTIMATE_LEVELS, abilityFacts, wardenOf, type FxKind, type WardenId } from '../sim/wardens';
import { attackRange } from './aim';
import { saved } from '../sim/spells';
import { GEM_COLOR, RES_COLOR, TEAM_COLOR } from './models';
import type { TeamSight } from './sight';

const css = (hex: number) => '#' + hex.toString(16).padStart(6, '0');
const title = (s: string) => s[0].toUpperCase() + s.slice(1);
const minutes = (t: number) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
const clock = (s: GameState) => minutes(Math.floor(s.tick / TICK_RATE));
export const BUILD_KEYS = ['Z', 'X', 'C', 'V'];
export const TRAIN_KEYS = ['F', 'G', 'T', 'Y'];
const PLURAL: Partial<Record<SoldierKind, string>> = { footman: 'footmen', spearman: 'spearmen', archer: 'archers', wolfrider: 'wolf riders', axethrower: 'axe throwers', raider: 'raiders' };
/** What one order brings, such as "4 footmen". */
const plural = (u: SoldierKind) => `${SOLDIERS[u].squad} ${PLURAL[u] ?? SOLDIERS[u].name.toLowerCase()}`;
/** Camps a team's raiders can go for now, in the order their keys and numbers follow. */
export const raidTargets = (s: GameState, team: Team) => s.buildings.filter((b) => canRaid(b, team));
export const SPELL_KEYS = ['Q', 'W', 'E', 'R'];
export const UPGRADE_KEYS = ['4', '5', '6', '7'];
/** What to say about each lasting effect. The others say nothing. */
const FX_CHIPS: Partial<Record<FxKind, [string, number]>> = {
  stun: ['Stunned', 0xffe24a], root: ['Rooted', 0x6ad05a], silence: ['Silenced', 0xd08aff], slow: ['Slowed', 0x7ad0ff], weak: ['Exposed', 0x8a2ac0], burn: ['Burning', 0xff7a1a], doom: ['Storm above', 0xa8d8ff],
  hidden: ['Invisible', 0xa8b8ff], shield: ['Shield', 0x8ac8ff], immune: ['Unstoppable', 0xffe07a], tough: ['Tough', 0xd8c8a8], regen: ['Healing', 0x6aff8a],
  blight: ['Healing halved', 0x9adf3a], tie: ['Chained', 0xc07aff], plate: ['Armor', 0xc3c8cf], honed: ['Sharpened axe', 0xe0c090], ember: ['Smoldering', 0xff7a1a], gale: ['Shots blown away', 0xdccbff], rime: ['Freezing shield', 0xa0e4ff],
  rage: ['Stronger', 0xff4a2a], frenzy: ['Faster attacks', 0xff8a4a], speed: ['Swift', 0xffffff], leech: ['Life drain', 0xff3a5a],
};
const UPGRADE_KINDS = Object.keys(UPGRADES) as UpgradeKind[];

export interface HudActions {
  send(c: Command): void;
  look(p: Point): void;
  walk(p: Point): void;
  place(kind: BuildingKind): void;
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
        </div>
        <div id="main" class="panel">
          <section id="hero">
            <div class="row"><strong id="who"></strong><span id="doing"></span></div>
            <div class="life"><i></i><span></span></div>
            <div class="life mana"><i></i><span></span></div>
            <div class="row"><span id="crew" class="soft"></span><button id="train">Worker <kbd>B</kbd></button></div>
            <button id="auto" aria-pressed="false" title="When it is on, your warden attacks enemies who come close while standing still. Attacks you order yourself always go on"><span>Auto attack: off</span> <kbd>A</kbd></button>
            <button id="reach" aria-pressed="false" title="Keep a circle around your warden that shows how far you can attack"><span></span> <kbd>Alt</kbd></button>
            <div class="row"><span id="army" class="soft"></span></div>
            <div id="buffs"></div>
          </section>
          <section><h3>Build</h3><div class="grid">${BUILDABLE.map((k, i) => `
            <button data-build="${k}" title="${BUILDINGS[k].about}">
              <div class="row"><span>${BUILDINGS[k].name}</span><kbd>${BUILD_KEYS[i]}</kbd></div><div class="price"></div></button>`).join('')}
          </div></section>
          <section><h3>Upgrade your warden</h3><div class="grid">${UPGRADE_KINDS.map((k, i) => `
            <button data-upgrade="${k}" title="${UPGRADES[k].about}">
              <div class="row"><span class="label"></span><kbd>${UPGRADE_KEYS[i]}</kbd></div><div class="price"></div></button>`).join('')}
          </div></section>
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
          <dt>Mercenary camps</dt><dd>Beat the guards, then stand in the ring for ${CAPTURE.seconds} seconds to capture one. Select it to hire strong soldiers for gold. It has ${HIRES.charges} hires for your whole team, and all of them come back ${HIRES.seconds / 60} minutes after the first is used. The guards attack everyone who comes close</dd>
          <dt>Raider camps</dt><dd>Raiders only fight back. Capture theirs the same way, then select it to send a raiding party that turns an enemy camp neutral</dd>
          <dt>Resource camps</dt><dd>Beat the guards and capture one the same way, and your team gets ${SUPPLIES.food} food, ${SUPPLIES.wood} wood or ${SUPPLIES.gold} gold at once. It pays again only after someone breaks it and beats the new guards</dd>
          ${CAMPS.some((c) => c.kind === 'xp') ? '<dt>Experience camps</dt><dd>Purple on the minimap. Clear one, and every warden of your team close by gets extra experience. It fills up again later</dd>' : ''}
          <dt>Boss camp</dt><dd>A boss waits in the lake at the center of the map. Kill it and your team gets ${BOSS_CAMP.gems} gem${BOSS_CAMP.gems === 1 ? '' : 's'} and a buff. Every ${BOSS_CAMP.every / 60} minutes the next one arrives, unless a boss is still alive</dd>
          <dt>Resources</dt><dd>Small ones are quick to gather but run out for good. Large ones never run out, at half the speed</dd>
          <dt>Gold forts</dt><dd>Go in through a gate and break the guardhouse to take the fort. It pays ${FORT_GOLD.amount} gold every ${FORT_GOLD.seconds} seconds, and its archers fight for you</dd>
          <dt><kbd>4</kbd> to <kbd>7</kbd></dt><dd>Upgrade your warden</dd>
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
    for (const k of UPGRADE_KINDS) this.get(`[data-upgrade=${k}]`).addEventListener('click', () => act.send({ player: this.player, type: 'upgrade', kind: k }));
    for (const [i, k] of SLOTS.entries()) {
      // Raising is the only thing to do with a click, because a cast needs a direction.
      this.get(`[data-spell=${k}] .learn`).addEventListener('click', () => act.send({ player: this.player, type: 'learn', spell: k }));
      this.get(`[data-spell=${k}] .icon`).addEventListener('click', () => this.note(`Point where it should go and press ${SPELL_KEYS[i]} to use ${wardenOf(this.warden).abilities[k].name}`));
    }
    this.get('#train').addEventListener('click', () => act.send({ player: this.player, type: 'trainWorker' }));
    this.get('#auto').addEventListener('click', () => act.send({ player: this.player, type: 'auto', on: this.get('#auto').getAttribute('aria-pressed') !== 'true' }));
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
      e.querySelector<HTMLElement>('.icon')!.title = `${a.name}: ${a.about}.\n${abilityFacts(a)}`;
      e.querySelector<HTMLElement>('.learn')!.title = `Raise ${a.name} (Shift+${SPELL_KEYS[i]})`;
    }
    this.names = names;
    this.siteKey = '';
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

  update(s: GameState, focus: Point, zoom: number, selected: number | null, placing: BuildingKind | null, chosen: ReadonlySet<number>) {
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
    this.set('#army', `Army ${armySize(s, this.player)} / ${ARMY_MAX}`);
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
    for (const k of UPGRADE_KINDS) {
      const b = this.get<HTMLButtonElement>(`[data-upgrade=${k}]`);
      const level = p.upgrades[k];
      const full = level >= UPGRADE_MAX;
      const cost = upgradeCost(k, level);
      this.set(`[data-upgrade=${k}] .label`, `${UPGRADES[k].name} ${level} / ${UPGRADE_MAX}`);
      this.html(b.querySelector('.price')!, full ? '<span>Highest level</span>' : this.price(cost, stock));
      b.disabled = full;
      b.classList.toggle('poor', !full && RESOURCES.some((r) => stock[r] < cost[r]));
    }
    this.drawSite(s, selected === null ? undefined : buildingById(s, selected), stock);
    this.drawPicked(s, chosen);
    this.drawScore(s);
    this.drawMap(s, focus, zoom);
  }

  /** Health left, for abilities that are paid with it. */
  private life: number | null = null;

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
      e.classList.toggle('dry', rank > 0 && (p.mana < a.mana || (a.health ?? 0) >= (this.life ?? Infinity)));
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
    this.html(this.get('#score'), `<div class="clock">${clock(s)}</div>${team(mine)}${team(enemyOf(mine))}`);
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
    const key = [b.id, active, b.lane, b.repeat, b.team, ...this.targets.map((t) => t.id)].join();
    if (key !== this.siteKey) {
      this.siteKey = key;
      site.innerHTML = `
        <div class="row"><strong>${b.kind === 'supplies' ? `${title(CAMPS[b.camp!].holds!)} camp` : st.name}</strong><span class="soft state"></span></div>
        <div class="life"><i></i><span></span></div>
        <div class="soft what"></div>
        ${active ? `<div class="acts">
          ${trains.map((u, i) => `<div class="kind"><button data-train="${u}" title="${SOLDIERS[u].about}"><div class="row"><span>${plural(u)}</span><kbd>${TRAIN_KEYS[i]}</kbd></div><div class="price"></div></button>
            <button data-repeat="${u}" class="${b.repeat === u ? 'on' : ''}" title="Keep training these whenever you can afford it">Repeat</button></div>`).join('')}
          <button data-lane title="Where new units from here will march">Lane: ${b.lane}<br><kbd>L</kbd> to switch</button>
        </div>` : ''}
        ${hires ? `<div class="hires" title="Your whole team shares these. Every hire uses one">${'<i></i>'.repeat(HIRES.charges)}</div>
        <div class="acts">
          ${MERCS.map((u, i) => `<button data-hire="${u}" title="${SOLDIERS[u].about}"><div class="row"><span>${SOLDIERS[u].squad} ${PLURAL[u] ?? SOLDIERS[u].name.toLowerCase()}</span><kbd>${TRAIN_KEYS[i]}</kbd></div><div class="price"></div></button>`).join('')}
          <button data-lane title="Where hired soldiers will march">Lane: ${b.lane}<br><kbd>L</kbd> to switch</button>
        </div>` : ''}
        ${this.targets.length ? `<div class="acts">
          ${this.targets.map((t, i) => `<button data-raid="${t.id}" title="Send raiders here. The number is on the minimap">
            <div class="row"><span>Raid camp ${i + 1}</span>${TRAIN_KEYS[i] ? `<kbd>${TRAIN_KEYS[i]}</kbd>` : ''}</div><div class="price">${t.kind === 'raiders' ? 'Raiders' : t.kind === 'supplies' ? title(CAMPS[t.camp!].holds!) : 'Mercenaries'}, ${t.x + t.z < 0 ? 'top' : 'bottom'} side</div></button>`).join('')}
        </div>` : ''}`;
      for (const e of site.querySelectorAll<HTMLElement>('[data-hire]')) {
        e.addEventListener('click', () => this.act.send({ player: this.player, type: 'hire', building: b.id, unit: e.dataset.hire as SoldierKind }));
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
      site.querySelector('[data-lane]')?.addEventListener('click', () => this.switchLane(b));
    }
    for (const e of site.querySelectorAll<HTMLElement>('[data-train]')) {
      this.html(e.querySelector('.price')!, this.price(SOLDIERS[e.dataset.train as SoldierKind].cost, stock));
    }
    for (const e of site.querySelectorAll<HTMLElement>('[data-hire]')) {
      const { cost } = SOLDIERS[e.dataset.hire as SoldierKind];
      this.html(e.querySelector('.price')!, this.price(cost, stock));
      e.classList.toggle('poor', b.charges < 1 || stock.gold < cost.gold);
    }
    site.querySelectorAll('.hires i').forEach((e, i) => e.classList.toggle('left', i < b.charges));
    for (const e of site.querySelectorAll<HTMLElement>('[data-raid]')) e.classList.toggle('poor', b.cooldown > 0);
    const hp = Math.ceil(b.hp);
    this.get('#site .life i').style.transform = `scaleX(${hp / st.hp})`;
    this.set('#site .life span', `${hp} / ${st.hp}`);
    this.set('#site .state', b.built < 1 ? `Being built, ${Math.floor(b.built * 100)}%` : mine ? 'Yours' : b.team === 'neutral' ? 'Unclaimed' : `Belongs to ${owner}`);
    const queue = b.queue.length
      ? `Training ${plural(b.queue[0].unit).toLowerCase()}, ${Math.ceil(b.queue[0].left)}s${b.queue.length > 1 ? `, then ${b.queue.length - 1} more` : ''}`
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

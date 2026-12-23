import './hud.css';
import {
  ARMY_MAX, BUFFS, BUILDABLE, BUILDINGS, HERO, LEVEL_MAX, RESOURCES, SOLDIERS, SPELLS, SPELL_KINDS, SPELL_RANKS, TICK_RATE, UPGRADES,
  UPGRADE_MAX, WORKER, upgradeCost, xpToNext,
  type BuffKind, type BuildingKind, type Resource, type SoldierKind, type Stock, type UpgradeKind,
} from '../sim/balance';
import {
  armySize, buildingById, enemyOf, heroOf, isAlive, isMonster, keepOf, learnProblem, maxHpOf, workersOf, type Building, type Command, type GameState,
} from '../sim/game';
import { BASES, FOUNTAINS, HALF, NODES, type Point } from '../sim/map';
import { isHidden } from '../sim/sight';
import { RES_COLOR, TEAM_COLOR } from './models';
import type { TeamSight } from './sight';

const css = (hex: number) => '#' + hex.toString(16).padStart(6, '0');
const title = (s: string) => s[0].toUpperCase() + s.slice(1);
const clock = (s: GameState) => {
  const t = Math.floor(s.tick / TICK_RATE);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
export const BUILD_KEYS = ['Z', 'X', 'C', 'V'];
export const TRAIN_KEYS = ['F', 'G', 'T', 'Y'];
export const SPELL_KEYS = ['Q', 'W', 'E', 'R'];
export const UPGRADE_KEYS = ['4', '5', '6', '7'];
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

  private player = 0;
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
        </div>`).join('')}</div>
      </div>
      <div id="note" class="panel" role="status"></div>
      <div id="map" class="panel"><canvas width="448" height="448"></canvas></div>
      <div id="deck">
        <div id="site" class="panel" hidden></div>
        <div id="spells" class="panel">
          <div id="level"><strong></strong><div class="xp"><i></i></div><span class="soft"></span></div>
          ${SPELL_KINDS.map((k, i) => `<div class="spell" data-spell="${k}">
            <button class="icon" title="${SPELLS[k].name}: ${SPELLS[k].about}. Costs ${SPELLS[k].mana} mana"><kbd>${SPELL_KEYS[i]}</kbd><span>${SPELLS[k].name}</span>
              <span class="pips">${'<i></i>'.repeat(SPELL_RANKS)}</span><b class="wait"></b></button>
            <button class="learn" title="Raise ${SPELLS[k].name} (Shift+${SPELL_KEYS[i]})" hidden>+</button></div>`).join('')}
        </div>
        <div id="main" class="panel">
          <section id="hero">
            <div class="row"><strong>Your hero</strong><span id="doing"></span></div>
            <div class="life"><i></i><span></span></div>
            <div class="life mana"><i></i><span></span></div>
            <div class="row"><span id="crew" class="soft"></span><button id="train">Worker <kbd>B</kbd></button></div>
            <div class="row"><span id="army" class="soft"></span></div>
            <div id="buffs"></div>
          </section>
          <section><h3>Build</h3><div class="grid">${BUILDABLE.map((k, i) => `
            <button data-build="${k}" title="${BUILDINGS[k].about}">
              <div class="row"><span>${BUILDINGS[k].name}</span><kbd>${BUILD_KEYS[i]}</kbd></div><div class="price"></div></button>`).join('')}
          </div></section>
          <section><h3>Upgrade your hero</h3><div class="grid">${UPGRADE_KINDS.map((k, i) => `
            <button data-upgrade="${k}" title="${UPGRADES[k].about}">
              <div class="row"><span class="label"></span><kbd>${UPGRADE_KEYS[i]}</kbd></div><div class="price"></div></button>`).join('')}
          </div></section>
        </div>
      </div>
      <div id="help" class="panel shut">
        <h2>How to play</h2>
        <dl>
          <dt><kbd>Right-click</kbd></dt><dd>Walk, attack, or gather with your hero</dd>
          <dt><kbd>Left-click</kbd></dt><dd>Select one of your buildings</dd>
          <dt><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd></dt><dd>Move a worker to food, wood or gold</dd>
          <dt><kbd>Q</kbd> <kbd>W</kbd> <kbd>E</kbd> <kbd>R</kbd></dt><dd>Cast a spell towards the pointer. Hold <kbd>Shift</kbd> to raise it when you have a point</dd>
          <dt><kbd>B</kbd></dt><dd>Tap to train a worker. Hold to return to your fountain, which restores health and mana</dd>
          <dt><kbd>Z</kbd> to <kbd>V</kbd></dt><dd>Place a building on your half. Towers go in stone circles</dd>
          <dt><kbd>4</kbd> to <kbd>7</kbd></dt><dd>Upgrade your hero</dd>
          <dt>Counters</dt><dd>Footmen beat archers, archers beat spearmen, spearmen beat footmen. Cavalry beats all three, but heroes and towers beat cavalry</dd>
          <dt>Sight</dt><dd>You see what your team sees. The rest is gray. Heroes in tall bushes are hidden from enemies outside them, until they strike</dd>
          <dt><kbd>S</kbd></dt><dd>Stop</dd>
          <dt><kbd>Arrows</kbd></dt><dd>Look around. <kbd>Space</kbd> returns to your hero</dd>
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
    for (const k of SPELL_KINDS) {
      // Raising is the only thing to do with a click, because a cast needs a direction.
      this.get(`[data-spell=${k}] .learn`).addEventListener('click', () => act.send({ player: this.player, type: 'learn', spell: k }));
      this.get(`[data-spell=${k}] .icon`).addEventListener('click', () => this.note(`Point at the ground and press ${SPELL_KEYS[SPELL_KINDS.indexOf(k)]} to cast ${SPELLS[k].name}`));
    }
    this.get('#train').addEventListener('click', () => act.send({ player: this.player, type: 'trainWorker' }));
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

  play(player: number, names: string[] | null) {
    this.player = player;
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

  float(text: string, res: Resource, at: { x: number; y: number }) {
    if (at.x < 0 || at.y < 0 || at.x > innerWidth || at.y > innerHeight) return;
    const f = document.createElement('div');
    f.className = 'float';
    f.textContent = text;
    f.style.cssText = `left:${at.x}px;top:${at.y}px;color:${css(RES_COLOR[res])}`;
    f.addEventListener('animationend', () => f.remove());
    this.el.prepend(f);
  }

  private name(s: GameState, id: number) {
    if (id === this.player) return 'You';
    if (this.names) return this.names[id];
    return s.players[id].team === s.players[this.player].team ? 'Teammate' : `Opponent ${s.players.filter((p) => p.team === s.players[id].team && p.id <= id).length}`;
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

  update(s: GameState, focus: Point, zoom: number, selected: number | null, placing: BuildingKind | null) {
    const p = s.players[this.player];
    const stock = s.stock[p.team];
    const hero = heroOf(s, this.player);
    const crew = workersOf(s, this.player);
    for (const r of RESOURCES) {
      const hands = crew.filter((w) => w.job === r).length;
      this.set(`[data-res=${r}] .amount`, String(Math.floor(stock[r] + 1e-6)));
      this.set(`[data-res=${r}] .hands`, `${hands} worker${hands === 1 ? '' : 's'}`);
    }
    const hp = Math.max(0, Math.ceil(hero.hp));
    this.get('#hero .life i').style.transform = `scaleX(${hp / hero.maxHp})`;
    this.set('#hero .life span', `${hp} / ${hero.maxHp}`);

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
    const wait = p.training.length ? ` (${Math.ceil(p.training[0])}s)` : '';
    this.set('#crew', `Workers ${crew.length} / ${WORKER.max}${wait}`);
    this.set('#army', `Army ${armySize(s, this.player)} / ${ARMY_MAX}`);
    const train = this.get<HTMLButtonElement>('#train');
    train.disabled = crew.length + p.training.length >= WORKER.max;
    train.title = `Train a worker for ${WORKER.cost.food} food`;
    train.classList.toggle('poor', stock.food < WORKER.cost.food);
    this.html(this.get('#buffs'), (Object.keys(hero.buffs) as BuffKind[]).map((k) =>
      `<span title="${BUFFS[k].about}"><i class="dot" style="background:${css(BUFFS[k].color)}"></i>${BUFFS[k].name} ${Math.ceil(hero.buffs[k]!)}s</span>`).join(''));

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
    this.drawScore(s);
    this.drawMap(s, focus, zoom);
  }

  private drawSpells(p: GameState['players'][number]) {
    const full = p.level >= LEVEL_MAX;
    this.set('#level strong', `Level ${p.level}`);
    this.get('#level .xp i').style.transform = `scaleX(${full ? 1 : p.xp / xpToNext(p.level)})`;
    this.set('#level span', p.points ? `${p.points} spell point${p.points === 1 ? '' : 's'}` : full ? 'Highest level' : `${Math.floor(p.xp)} / ${xpToNext(p.level)} XP`);
    for (const k of SPELL_KINDS) {
      const e = this.get(`[data-spell=${k}]`);
      const wait = p.cooldowns[k];
      const rank = p.spells[k];
      e.classList.toggle('unknown', !rank);
      e.classList.toggle('waiting', wait > 0);
      e.classList.toggle('dry', rank > 0 && p.mana < SPELLS[k].mana);
      this.set(`[data-spell=${k}] .wait`, wait > 0 ? String(Math.ceil(wait)) : '');
      const locked = k === 'execute' && !rank && p.level < SPELLS.execute.needs[0];
      this.set(`[data-spell=${k}] .icon span`, locked ? `Level ${SPELLS.execute.needs[0]}` : SPELLS[k].name);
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
        ${s.players.filter((p) => p.team === t).map((p) => `<div class="who" title="Hero level, kills / deaths"><i class="dot" style="background:${css(TEAM_COLOR[t])}"></i>
          <span>${this.name(s, p.id)}</span><span class="soft">Lv ${p.level}, ${p.kills} / ${p.deaths}</span></div>`).join('')}`;
    };
    this.html(this.get('#score'), `<div class="clock">${clock(s)}</div>${team(mine)}${team(enemyOf(mine))}`);
  }

  /** The panel for the building you have selected. */
  private drawSite(s: GameState, b: Building | undefined, stock: Stock) {
    const site = this.get('#site');
    site.hidden = !b;
    if (!b) { this.siteKey = ''; return; }
    const st = BUILDINGS[b.kind];
    const mine = b.owner === this.player;
    const trains = st.trains as SoldierKind[];
    const owner = b.owner === null ? (b.team === s.players[this.player].team ? 'your team' : 'the enemy') : this.name(s, b.owner);
    const active = mine && b.built >= 1 && trains.length > 0;
    // Rebuild the buttons only when they change, so clicks are never lost between frames.
    const key = [b.id, active, b.lane, b.repeat].join();
    if (key !== this.siteKey) {
      this.siteKey = key;
      site.innerHTML = `
        <div class="row"><strong>${st.name}</strong><span class="soft state"></span></div>
        <div class="life"><i></i><span></span></div>
        <div class="soft what"></div>
        ${active ? `<div class="acts">
          ${trains.map((u, i) => `<div class="kind"><button data-train="${u}" title="${SOLDIERS[u].about}"><div class="row"><span>${SOLDIERS[u].name}</span><kbd>${TRAIN_KEYS[i]}</kbd></div><div class="price"></div></button>
            <button data-repeat="${u}" class="${b.repeat === u ? 'on' : ''}" title="Keep training these whenever you can afford it">Repeat</button></div>`).join('')}
          <button data-lane title="Where new units from here will march">Lane: ${b.lane}<br><kbd>L</kbd> to switch</button>
        </div>` : ''}`;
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
    const hp = Math.ceil(b.hp);
    this.get('#site .life i').style.transform = `scaleX(${hp / st.hp})`;
    this.set('#site .life span', `${hp} / ${st.hp}`);
    this.set('#site .state', b.built < 1 ? `Being built, ${Math.floor(b.built * 100)}%` : mine ? 'Yours' : `Belongs to ${owner}`);
    const queue = b.queue.length
      ? `Training ${SOLDIERS[b.queue[0].unit].name.toLowerCase()}, ${Math.ceil(b.queue[0].left)}s${b.queue.length > 1 ? `, then ${b.queue.length - 1} more` : ''}`
      : st.about;
    this.set('#site .what', queue);
  }

  switchLane(b: Building) {
    this.act.send({ player: this.player, type: 'setLane', building: b.id, lane: b.lane === 'top' ? 'bottom' : 'top' });
  }

  result(s: GameState): string {
    const won = s.winner === s.players[this.player].team;
    const total = (st: Stock) => Math.round(RESOURCES.reduce((n, r) => n + st[r], 0));
    return `<h1>${won ? 'Victory' : 'Defeat'}</h1>
      <p>${won ? 'The enemy keep has fallen' : 'Your keep has fallen'} after ${clock(s)}.</p>
      <table><tr><th></th><th>Kills</th><th>Deaths</th><th>Gathered</th><th>Spent</th></tr>
      ${s.players.map((p) => `<tr><td>${this.name(s, p.id)}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${total(p.gathered)}</td><td>${total(p.spent)}</td></tr>`).join('')}</table>`;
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
    NODES.forEach((n, i) => { if (this.sight.nodes[i] > 0) dot(n, n.rich ? 6 : n.res === 'wood' ? 2.5 : 4, css(RES_COLOR[n.res])); });
    for (const t of ['good', 'evil'] as const) dot(FOUNTAINS[t], 9, t === 'good' ? '#7fe6ff' : '#ff8aa4');
    c.drawImage(this.sight.shade, 0, 0, size, size);
    for (const b of this.sight.known.values()) {
      const half = b.kind === 'keep' ? 13 : b.kind === 'tower' || b.kind === 'wizard' ? 5 : 7;
      c.globalAlpha = b.built < 1 ? 0.5 : 1;
      c.fillStyle = css(TEAM_COLOR[b.team]);
      c.strokeStyle = b.owner === this.player ? '#fff' : '#000b';
      c.lineWidth = 2;
      c.fillRect(at(b.x) - half, at(b.z) - half, half * 2, half * 2);
      c.strokeRect(at(b.x) - half, at(b.z) - half, half * 2, half * 2);
    }
    c.globalAlpha = 1;
    for (const u of s.units) {
      if (!isAlive(u) || u.kind === 'hero' || !this.sight.sees(u)) continue;
      if (isMonster(u)) dot(u, u.kind === 'ogre' ? 9 : 3, u.kind === 'ogre' ? '#e8853a' : '#9bd04a');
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

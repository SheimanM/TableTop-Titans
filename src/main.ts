import './sim/today';
import { Group } from 'three';
import { BUFFS, BUILDABLE, BUILDINGS, DT, POTIONS, RESOURCES, draftMercs, type BuildingKind, type SoldierKind } from './sim/balance';
import { botCommands, type Skill } from './sim/bot';
import { buildingById, createGame, flakProblem, sidesOf, gatherProblem, heroOf, isAlive, isUnclaimed, kitProblem, placementProblem, reaches, step, unitById, type Command, type GameState, type TeamSize } from './sim/game';
import { CAMPS, HALF, NODES, dist, shopOf, type Point, type Team } from './sim/map';
import { joinRoom, openRoom, cleanCode, type Hosting } from './net/peer';
import { cleanChat, type ChatTo } from './net/check';
import { GuestRoom, HostRoom, type Loaded } from './net/room';
import { loadTroops } from './view/troops';
import { loadLand } from './view/land';
import { loadBuildings } from './view/painted-buildings';
import { castOf, looksOf, newcomers } from './view/cast';
import { Lane } from './view/lane';
import { Hud, raidTargets } from './view/hud';
import { BUILD_KEYS, ITEM_KEYS, JOB_KEYS, SPELL_KEYS, TRAIN_KEYS, actionFor, isHeld, type Action } from './view/keys';
import { Keybinds } from './view/keybinds';
import { arrangeHud, canArrange } from './view/arrange';
import { manaFor } from './sim/spells';
import { RULES, SLOTS, draft, wardenOf, type Slot, type WardenId } from './sim/wardens';
import { paintAhead } from './view/painter';
import { Loading } from './view/loading';
import { loadout } from './view/loadout';
import { Menu } from './view/menu';
import { RES_COLOR } from './view/models';
import { Rehearsal } from './view/rehearse';
import { SceneView, makeRenderer, type Pick } from './view/scene';
import { TeamSight } from './view/sight';
import { Terrain } from './view/terrain';
import { Aim, altTap, attackRange, type Pointer } from './view/aim';

/** Who runs the match: this page alone, this page for others, or someone else's page. */
type Session =
  | { kind: 'solo'; skill: Skill }
  | { kind: 'host'; room: HostRoom; door: Hosting }
  | { kind: 'guest'; room: GuestRoom; code: string; name: string };

const freshGame = (warden: WardenId | null = null, size: TeamSize = 2) => createGame(sidesOf(size), draft([warden, ...Array(size * 2 - 1).fill(null)]), draftMercs([loadout(), ...Array(size * 2 - 1).fill(null)]));
let state!: GameState;
let session: Session | null = null;
let ME = 0;
let TEAM: Team = 'good';
const queue: Command[] = [];
const send = (c: Command) => { queue.push(c); };

const canvas = document.getElementById('view') as HTMLCanvasElement;
/** The board and everything around it. The first match builds them, see board(), so the menu doesn't wait for them. */
let terrain!: Terrain;
/** The ground of it, which is being painted while the menu is open. */
let painted: ReturnType<typeof paintAhead> | null = null;
let paint: Awaited<ReturnType<typeof paintAhead>> = null;
let sight!: TeamSight;
let view = undefined as unknown as SceneView;
let hud!: Hud;
let aim!: Aim;
/** Opens and closes the tool that arranges the HUD, in a game on this computer. */
let arrange: (() => void) | null = null;
const panels = document.getElementById('hud')!;
panels.hidden = true;
let following = true;
let started = false;
/** A match that isn't on the screen yet, because this computer or someone else's is still getting ready. */
let loading: Loading | null = null;
/** Draws everyone in a match once, behind the loading screen. */
let rehearsal: Rehearsal | null = null;
/** Everyone who has been through that. */
const rehearsed = new Set<string>();
/** The battle behind the menu. */
let lane: Lane | null = null;
/** Automated checks step the game by hand instead of running it in real time. Only on this computer, so that no link can open the published game that way. */
const byHand = canArrange && location.hash === '#test';
let owed = 0; // seconds of play not yet run
let finished = false;
let selected: number | null = null;
let placing: BuildingKind | null = null;
/** The slot of the kit in hand, waiting for a tower. */
let using = false;
/** Your workers waiting for an order. The next right click is theirs, and after it your warden listens again. */
const crew = new Set<number>();

const lookAt = (p: Point) => {
  following = false;
  const edge = HALF - 8;
  view.focus.x = Math.max(-edge, Math.min(edge, p.x));
  view.focus.z = Math.max(-edge, Math.min(edge, p.z));
};
/** Send the chosen workers somewhere, then hand control back to the warden. */
const orderCrew = (p: Pick | ({ kind: 'ground' } & Point)) => {
  const workers = [...crew];
  if (p.kind === 'node') {
    const problem = gatherProblem(state, p.id);
    if (problem) return hud.note(problem);
    send({ player: ME, type: 'workersGather', workers, node: p.id });
    view.mark(NODES[p.id], RES_COLOR[NODES[p.id].res]);
  } else {
    const at = p.kind === 'ground' ? p : p.kind === 'shop' ? shopOf(TEAM) : view.position(p.id)!;
    send({ player: ME, type: 'sendWorkers', workers, x: at.x, z: at.z });
    view.mark(at, 0x8dff9a);
  }
  crew.clear();
};
const walkTo = (p: Point) => {
  send({ player: ME, type: 'move', x: p.x, z: p.z });
  view.mark(p, 0x8dff9a);
};
const place = (kind: BuildingKind | null) => {
  placing = placing === kind ? null : kind;
  if (placing) { crew.clear(); endBox(); aim.cancel(); using = false; }
  canvas.classList.toggle('placing', !!placing);
  if (!placing) view.showGhost(null);
};
/** A kit waits in hand for a click on a tower, and the same key puts it back. */
const holdKit = (on: boolean) => {
  if (placing) place(null);
  using = on && state.players[ME].kits > 0;
  canvas.classList.toggle('placing', using);
  if (using) { crew.clear(); endBox(); aim.cancel(); hud.note('Click one of your towers next to you'); }
};
/** Drink a potion, or take what is in the slot for consumables in hand. */
const useSlot = (slot: number) => {
  if (POTIONS[slot]) return send({ player: ME, type: 'drink', potion: slot });
  if (!state.players[ME].kits) hud.note('Nothing in this slot. The shop sells tower kits for gems');
  holdKit(!using);
};

/** Sends what this player wrote. Alone it only comes back to them. */
const say = (to: ChatTo, raw: string): string | null => {
  const text = cleanChat(raw);
  if (!text) return 'There is nothing in it to send';
  if (session && session.kind !== 'solo') return session.room.say(to, text) ? null : 'That was a lot at once. Wait a moment';
  hud.said({ from: ME, to, text });
  return null;
};

/** Builds the board and its panels, one after the other. Whatever is there already is left as it is. */
function* board() {
  lane?.free(); // the card has better things to do now
  if (!terrain) { terrain = new Terrain(paint); paint = painted = null; yield; }
  if (view) return;
  sight = new TeamSight();
  const made = new SceneView(canvas, terrain, sight, undefined, lane?.renderer);
  yield;
  aim = new Aim(made.board, (spell, at) => send({ player: ME, type: 'cast', spell, x: at.x, z: at.z }));
  hud = new Hud(terrain.picture, sight, { send, look: lookAt, walk: (p) => (crew.size ? orderCrew({ kind: 'ground', ...p }) : walkTo(p)), place, use: (slot) => useSlot(slot), keys: () => keybinds.open(), say, typing: () => letGo() });
  arrange = canArrange ? arrangeHud((open) => hud.toggleShop(open)) : null;
  view = made;
}

/** Puts a match on the board, and forgets the one before. */
function open(names: string[] | null) {
  queue.length = 0;
  selected = null;
  crew.clear();
  endBox();
  aim.cancel();
  place(null);
  holdKit(false);
  following = true;
  view.resize();
  sight.play(state, TEAM);
  view.play(ME, TEAM);
  hud.play(state, ME, names);
  view.sync(state);
}

/** Get a match ready behind the loading screen, and take control of one of its players. */
function begin(next: GameState, me: number, names: string[] | null) {
  state = next;
  ME = me;
  TEAM = state.players[ME].team;
  started = false;
  finished = false;
  owed = 0;
  if (byHand) {
    open(names);
    return enter();
  }
  const cast = castOf(state);
  loading = new Loading({
    async models(told) {
      await Promise.all([loadTroops(looksOf(cast), told), loadBuildings(), loadLand(), terrain ? null : (painted ??= paintAhead()).then((p) => { paint = p; })]);
    },
    board,
    rehearsal() {
      const fresh = newcomers(cast, rehearsed);
      if (!fresh) return null;
      // It borrows the colors of the ground, but the board itself stays where it is.
      if (rehearsal) rehearsal.again(fresh);
      else rehearsal = new Rehearsal(view.renderer, canvas, { group: new Group(), colorAt: (p) => terrain.colorAt(p) }, fresh);
      return rehearsal;
    },
    open() {
      for (const kind of [...cast.wardens, ...cast.soldiers, ...cast.monsters]) rehearsed.add(kind);
      panels.hidden = false;
      view.patient = true;
      open(names);
    },
    draw: () => draw(1, DT),
    view: () => view,
  });
  menu.loading(state, ME, names);
}

/** Everything is ready, so show the match and let it run. */
function enter() {
  loading = null;
  started = true;
  panels.hidden = false;
  canvas.classList.add('on');
  owed = 0;
  menu.hide();
}

/** How far everyone is. Alone, only this computer has anything to load. */
const progress = (mine: number): Loaded[] => {
  const others = session && session.kind !== 'solo' ? session.room.loading : null;
  return state.players.map((p) => (p.id === ME ? mine : others?.[p.id] ?? 'computer'));
};

/** Loads a little more, and begins once nobody has to be waited for. */
function load(dt: number) {
  loading!.work();
  const { share, problem } = loading!;
  if (problem) return leave(problem);
  if (session?.kind === 'host') session.room.wait(share, dt);
  if (session?.kind === 'guest') session.room.load(share);
  if (share === 1 && !(session && session.kind !== 'solo' && session.room.loading)) enter();
  else menu.loaded(progress(share), ME);
}

// ---------------------------------------------------------------- playing with friends

/** Lets a friend whose page reloads take their own seat again. */
const tokenFor = (code: string) => {
  // One for each room, so no host learns the one that keeps a seat in someone else's.
  const token = sessionStorage.getItem(`token ${code}`) ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');
  sessionStorage.setItem(`token ${code}`, token);
  return token;
};
/** Goes up when we leave, so late answers to old attempts are ignored. */
let attempt = 0;

function leave(problem = '') {
  attempt++;
  if (session?.kind === 'host') { session.room.close(); session.door.close(); }
  if (session?.kind === 'guest') session.room.close();
  session = null;
  loading = null;
  started = false;
  menu.home('', problem);
}

async function host(name: string) {
  const mine = ++attempt;
  menu.message('Opening a room', 'This takes a few seconds.');
  try {
    let room: HostRoom | null = null;
    const door = await openRoom((link) => room?.addLink(link));
    if (mine !== attempt) return door.close();
    room = new HostRoom(door.code, name);
    room.chooseMercs(loadout());
    room.onChat = (said) => { if (started) hud.said(said); };
    const open = room;
    session = { kind: 'host', room, door };
    room.onChange = () => {
      if (!open.lobby.playing) menu.room(open.lobby, open.mySeat, true, open.startProblem());
    };
    room.onChange();
  } catch (e) {
    if (mine === attempt) menu.home('', (e as Error).message);
  }
}

async function join(code: string, name: string, tries = 0) {
  const mine = ++attempt;
  loading = null;
  /** Goes down when the match they are coming back to is over. */
  let back = tries > 0;
  menu.message(tries ? 'Connection lost' : `Joining ${code}`, tries ? 'Trying to get you back into the match.' : 'This takes a few seconds.', tries ? 'Leave' : 'Cancel');
  try {
    const link = await joinRoom(code);
    if (mine !== attempt) return link.close();
    const room = new GuestRoom(link, name, tokenFor(code));
    room.chooseMercs(loadout());
    room.onChat = (said) => { if (started) hud.said(said); };
    session = { kind: 'guest', room, code, name };
    room.onChange = () => {
      if (!room.lobby!.playing) { started = back = false; loading = null; menu.room(room.lobby!, room.mySeat, false, null); }
    };
    room.onStart = () => begin(room.match!.state, room.match!.me, room.match!.names);
    room.onRefused = (why) => leave(why);
    room.onClose = () => {
      if (mine !== attempt) return;
      // The host may only have had a hiccup, so knock again before giving up.
      if ((started || loading || back) && !finished) void join(code, name, 1);
      else leave('The room was closed');
    };
  } catch (e) {
    if (mine !== attempt) return;
    if (tries && tries < 5) setTimeout(() => { if (mine === attempt) void join(code, name, tries + 1); }, 2000);
    else leave(tries ? 'The connection to the host was lost' : (e as Error).message);
  }
}

const keybinds = new Keybinds(() => letGo());
const menu = new Menu({
  keys: () => keybinds.open(),
  solo(skill, warden, size) { session = { kind: 'solo', skill }; begin(freshGame(warden, size), 0, null); },
  host: (name) => void host(name),
  join: (code, name) => void join(code, name),
  leave: () => leave(),
  seat(seat) { if (session && session.kind !== 'solo') session.room.takeSeat(seat); },
  warden(id) { if (session && session.kind !== 'solo') session.room.chooseWarden(id); },
  mercs(list) { if (session && session.kind !== 'solo') session.room.chooseMercs(list); },
  remove(seat) { if (session?.kind === 'host') session.room.remove(seat); },
  set(options) { if (session?.kind === 'host') session.room.set(options); },
  resize(size) { if (session?.kind === 'host') session.room.resize(size); },
  start() {
    if (session?.kind !== 'host') return;
    session.room.start();
    const m = session.room.match;
    if (m) begin(m.state, m.me, m.names);
  },
});
menu.home(cleanCode(/room=(\w+)/.exec(location.hash)?.[1] ?? ''));
addEventListener('pagehide', () => {
  if (session?.kind === 'host') session.door.close();
  if (session?.kind === 'guest') session.room.close();
});

setInterval(() => {
  // A computer that is loading can be too busy to answer for a while.
  if (session?.kind === 'host') session.room.sweep(Date.now(), session.room.loading ? 30_000 : undefined);
  if (session?.kind !== 'guest') return;
  session.room.ping();
  if ((started || loading) && !finished && Date.now() - session.room.heard > (loading ? 20_000 : 6000)) {
    session.room.close();
    session.room.heard = Date.now(); // gives this attempt as long before the next one
    void join(session.code, session.name, 1);
  }
}, 1000);

// ---------------------------------------------------------------- input

const mouse = { x: 0, y: 0, over: false };
/** What an ability would be aimed at right now. */
const pointer = (): Pointer | null => {
  const at = view.groundAt(mouse.x, mouse.y);
  // Yourself too, for what is meant for a friend.
  return at && { at, foe: view.unitAt(mouse.x, mouse.y)?.id ?? null, friend: view.unitAt(mouse.x, mouse.y, (_, theirs) => !theirs)?.id ?? null };
};
const press = (spell: Slot) => {
  const p = state.players[ME];
  const a = wardenOf(p.warden).abilities[spell];
  if (placing) place(null);
  if (using) holdKit(false);
  endBox();
  aim.press(spell, a, p.spells[spell] > 0 && p.cooldowns[spell] <= 0 && p.mana >= manaFor(p, a, p.spells[spell]) && isAlive(heroOf(state, ME)), state, ME, pointer());
};
/** Where the left button went down, while it is held. */
let drag: { x: number; y: number; pointer: number } | null = null;
/** Moving less than this many pixels is a click. */
const DRAG_MIN = 6;
function endBox() {
  drag = null;
  hud.box(null);
}
canvas.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.pointer) return;
  hud.box(Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_MIN ? null : { x0: drag.x, y0: drag.y, x1: e.clientX, y1: e.clientY });
});
canvas.addEventListener('pointerup', (e) => {
  if (e.button !== 0 || !drag || e.pointerId !== drag.pointer) return;
  const { x, y } = drag;
  endBox();
  selected = null;
  crew.clear();
  if (Math.hypot(e.clientX - x, e.clientY - y) >= DRAG_MIN) {
    for (const id of view.workersIn(state, x, y, e.clientX, e.clientY)) crew.add(id);
    return;
  }
  const worker = view.workerAt(state, e.clientX, e.clientY);
  if (worker !== null) return void crew.add(worker);
  const p = view.pick(e.clientX, e.clientY);
  const b = p?.kind === 'building' ? buildingById(state, p.id) : undefined;
  if (b && sight.sees(b)) selected = b.id;
  if (p?.kind === 'shop') hud.toggleShop(true);
});
canvas.addEventListener('pointercancel', endBox);
addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.over = true; });
canvas.addEventListener('pointerleave', () => { mouse.over = false; });
canvas.addEventListener('pointerdown', (e) => {
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  if (e.button === 0) {
    if (aim.click(state, ME, pointer())) return;
    if (placing) {
      const at = view.groundAt(e.clientX, e.clientY);
      if (!at) return;
      const problem = placementProblem(state, TEAM, placing, at);
      if (problem) return hud.note(problem);
      send({ player: ME, type: 'build', kind: placing, x: at.x, z: at.z });
      if (!e.shiftKey) place(null);
      return;
    }
    if (using) {
      const p = view.pick(e.clientX, e.clientY);
      if (p?.kind !== 'building') return;
      const problem = kitProblem(state, ME, buildingById(state, p.id));
      if (problem) return hud.note(problem);
      send({ player: ME, type: 'use', target: p.id });
      return holdKit(false);
    }
    drag = { x: e.clientX, y: e.clientY, pointer: e.pointerId };
    // Keep hearing about the pointer while it crosses the panels.
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (e.button !== 2 || aim.cancel()) return;
  if (placing) return place(null);
  if (using) return holdKit(false);
  const p = view.pick(e.clientX, e.clientY);
  if (!p) return;
  if (crew.size) return orderCrew(p);
  if (p.kind === 'ground') walkTo(p);
  else if (p.kind === 'shop') { walkTo(shopOf(TEAM)); hud.toggleShop(true); }
  else if (p.kind === 'node') {
    send({ player: ME, type: 'gather', node: p.id });
    view.mark(NODES[p.id], RES_COLOR[NODES[p.id].res]);
  } else {
    const at = view.position(p.id)!;
    const site = buildingById(state, p.id);
    // Something remembered in the fog may be gone by now, so go and look.
    if (p.kind === 'building' && (!site || site.team === TEAM || isUnclaimed(site))) return walkTo(at);
    const foe = unitById(state, p.id);
    const hero = heroOf(state, ME);
    if (foe && !reaches(state, hero, foe)) return hud.note(flakProblem(hero));
    send({ player: ME, type: 'attack', target: p.id });
    view.mark(at, 0xff5a4a);
  }
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  view.zoom = Math.max(28, Math.min(130, view.zoom * Math.exp(e.deltaY * 0.001)));
}, { passive: false });

/** Holding the worker key this long starts the trip home. A shorter tap trains a worker. */
const HOLD_MS = 400;
let homeward = 0;
/** The key that is being held for it. */
let homeKey = '';

/** A tap opens the scoreboard until the next one. Held longer than this, it closes when the key goes up. */
const PEEK_MS = 300;
/** When the key opened it, while it is still down. */
let peeking = 0;
let peekKey = '';

const held = new Set<string>();
/** What a key does, by what the player chose for it. */
const act = (action: Action, shift: boolean) => {
  const nth = (keys: readonly Action[]) => keys.indexOf(action);
  const spell = SLOTS[nth(SPELL_KEYS)];
  const build = BUILDABLE[nth(BUILD_KEYS)];
  const job = RESOURCES[nth(JOB_KEYS)];
  const slot = nth(ITEM_KEYS);
  const choice = nth(TRAIN_KEYS);
  const site = selected === null ? undefined : buildingById(state, selected);
  const me = state.players[ME];
  if (spell) {
    if (shift) send({ player: ME, type: 'learn', spell });
    else press(spell);
  }
  else if (build) place(build);
  else if (job) send({ player: ME, type: 'assignWorker', job });
  else if (slot >= 0) useSlot(slot);
  else if (action === 'shop') hud.toggleShop();
  else if (action === 'auto' && RULES.asksToAttack) send({ player: ME, type: 'auto', on: !me.auto });
  else if (action === 'hold') send({ player: ME, type: 'hold', on: !me.hold });
  else if (action === 'stop') send({ player: ME, type: 'stop' });
  else if (action === 'help') hud.toggleHelp();
  else if (action === 'chat') hud.openChat(shift ? 'all' : 'team');
  else if (action === 'range') attackRange.on = !attackRange.on;
  else if (action === 'follow') following = true;
  else if (site && action === 'lane' && (site.owner === ME || (site.kind === 'mercs' && site.team === TEAM))) hud.switchLane(site);
  else if (action === 'improve' && site?.owner === ME && site.kind === 'barracks') send({ player: ME, type: 'improve', building: site.id });
  else if (choice < 0 || !site) return;
  else if (site.team === TEAM && site.kind === 'mercs' && me.mercs[choice]) send({ player: ME, type: 'hire', building: site.id, unit: me.mercs[choice], ...(shift ? { now: true } : {}) });
  else if (site.team === TEAM && site.kind === 'raiders') {
    const target = raidTargets(state, TEAM)[choice];
    if (target) send({ player: ME, type: 'raid', building: site.id, target: target.id });
  }
  else if (site.owner === ME) {
    const unit = (BUILDINGS[site.kind].trains as SoldierKind[])[choice];
    if (unit) send({ player: ME, type: 'train', building: site.id, unit });
  }
};
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || !started) return;
  // By itself Alt would open the browser's menu.
  if (!e.repeat) altTap.down(e.key);
  if (e.key === 'Alt') { e.preventDefault(); return; }
  const { code } = e;
  const action = actionFor(code);
  if (e.altKey && !SPELL_KEYS.some((k) => k === action)) return;
  // On the result screen Tab goes from button to button as usual, and Enter presses them.
  if (finished && (code === 'Tab' || code === 'Enter' || action === 'scores' || action === 'chat')) return;
  if (action || code === 'Tab' || code === 'Space' || code.startsWith('Arrow')) e.preventDefault();
  held.add(code);
  if (e.repeat) return;
  if (action === 'scores') {
    hud.showScores(!hud.scoring);
    peeking = hud.scoring ? performance.now() : 0;
    peekKey = code;
  } else if (action === 'worker') {
    clearTimeout(homeward);
    homeKey = code;
    homeward = window.setTimeout(() => { homeward = 0; send({ player: ME, type: 'recall' }); }, HOLD_MS);
  }
  else if (action) act(action, e.shiftKey);
  else if (code === 'F2' && arrange) arrange();
  else if (code === 'Escape') { aim.cancel(); place(null); holdKit(false); hud.toggleShop(false); hud.showScores(false); endBox(); selected = null; crew.clear(); }
});
addEventListener('keyup', (e) => {
  held.delete(e.code);
  if (e.code === peekKey && peeking) { if (performance.now() - peeking > PEEK_MS) hud.showScores(false); peeking = 0; }
  if (e.key === 'Alt') e.preventDefault();
  if (altTap.up(e.key) && started && actionFor('Alt') === 'range') act('range', false);
  const action = actionFor(e.code);
  const spell = SLOTS[SPELL_KEYS.findIndex((k) => k === action)];
  if (spell && started) aim.release(spell, state, ME, pointer());
  if (e.code !== homeKey || !homeward) return;
  clearTimeout(homeward);
  homeward = 0;
  send({ player: ME, type: 'trainWorker' });
});
/** As if every key and button had been let go, without doing what letting go does. */
function letGo() {
  held.clear();
  if (!view) return;
  if (peeking) hud.showScores(false);
  peeking = 0;
  aim.cancel();
  altTap.clean = false;
  endBox();
  clearTimeout(homeward);
  homeward = 0;
}
addEventListener('blur', letGo);
addEventListener('resize', () => { if (started || loading) view?.resize(); else lane?.resize(); });

// ---------------------------------------------------------------- loop

/** The host's next step isn't here yet. Until it is everyone stays where they are, or they would jump back and walk the last step again. */
let waits = false;
function tick() {
  waits = false;
  if (session?.kind === 'host') {
    session.room.tick(queue.splice(0));
    afterStep();
  } else if (session?.kind === 'guest') {
    const { room } = session;
    room.send(queue.splice(0));
    waits = true;
    room.advance(() => { waits = false; state = room.match!.state; afterStep(); });
  } else {
    const skill = session?.skill ?? 'easy';
    const bots = state.players.filter((p) => p.id !== ME).flatMap((p) => botCommands(state, p.id, skill));
    step(state, [...queue.splice(0), ...bots]);
    afterStep();
  }
}

function afterStep() {
  view.sync(state);
  for (const e of state.events) {
    if (e.type === 'xp' && e.player === ME) hud.float(`+${e.amount} experience`, 'xp', view.toScreen(e, 9));
    if (e.type === 'gem' && e.team === TEAM) hud.float(`+${e.amount} gem${e.amount === 1 ? '' : 's'}`, 'gem', view.toScreen(e, 5));
    if (e.type === 'deliver' && e.team === TEAM && e.amount >= 1) hud.float(`+${Math.floor(e.amount)} ${e.res}`, e.res, view.toScreen(e, 3));
    if (e.type === 'refused' && e.player === ME) hud.note(e.reason);
    if (e.type === 'buff' && e.player === ME) hud.note(`${BUFFS[e.buff].name}: ${BUFFS[e.buff].about}`, true);
    if (e.type === 'level' && e.player === ME) hud.note(`Level ${e.level}. Choose a spell to raise`);
    if (e.type === 'bought' && e.player === ME) hud.note(e.item === 'kit' ? 'Bought a tower kit' : `Bought: ${e.item}`);
    if (e.type === 'sold' && e.player === ME) hud.note(`Sold: ${e.item}, for ${e.back} gold`);
    if (e.type === 'fitted' && state.players[e.player].team === TEAM) hud.note(e.player === ME ? 'The tower is stronger now' : 'A teammate made a tower stronger');
    if (e.type === 'recalled' && e.player === ME) following = true;
    if (e.type === 'built' && e.owner === ME) hud.note(`${BUILDINGS[e.kind].name} finished`);
    if (e.type === 'claimed' && e.kind !== 'wizard') {
      const what = e.kind === 'guardhouse' ? 'gold fort' : e.kind === 'supplies' ? `${CAMPS.find((c) => dist(c, e) < 1)!.holds} camp` : BUILDINGS[e.kind].name.toLowerCase();
      hud.note(e.team === TEAM ? `Your team took a ${what}` : e.team !== 'neutral' ? `The enemy took a ${what}` : e.from === TEAM ? `Your ${what} was broken and is neutral again` : `An enemy ${what} is neutral again`);
    } else if (e.type === 'claimed') hud.note(e.team === TEAM ? 'Your team claimed a halfway wizard tower' : e.team !== 'neutral' ? 'The enemy claimed a halfway wizard tower' : e.from === TEAM ? 'Your halfway wizard tower has fallen. It can be claimed again' : 'The enemy lost a halfway wizard tower. Go and claim it');
    if (e.type === 'death') {
      if (e.kind === 'hero') hud.note(e.owner === ME ? 'You have fallen' : e.team === TEAM ? state.players.filter((p) => p.team === TEAM).length > 2 ? 'A teammate has fallen' : 'Your teammate has fallen' : 'An enemy warden has fallen');
      else if (e.kind in BUILDINGS) hud.note(`${e.team === TEAM ? 'Your team lost a' : 'Enemy'} ${BUILDINGS[e.kind as BuildingKind].name.toLowerCase()}${e.team === TEAM ? '' : ' destroyed'}`);
    }
  }
  const chosen = selected === null ? undefined : buildingById(state, selected);
  if (!chosen || !sight.sees(chosen)) selected = null;
  if (using && !state.players[ME].kits) holdKit(false);
  for (const id of crew) { const w = unitById(state, id); if (!w || !isAlive(w)) crew.delete(id); }
  if (state.winner && !finished) {
    finished = true;
    crew.clear();
    endBox();
    aim.cancel();
    place(null);
    holdKit(false);
    hud.showScores(false);
    const html = hud.result(state);
    if (session?.kind === 'host') {
      const { room } = session;
      menu.result(html, 'Back to the room', () => { started = false; room.finish(); });
    } else if (session?.kind === 'guest') menu.result(html, null, () => {});
    else menu.result(html, 'Play again', () => leave());
  }
}

function draw(blend: number, dt: number) {
  const dx = Number(isHeld('right', held)) - Number(isHeld('left', held));
  const dz = Number(isHeld('down', held)) - Number(isHeld('up', held));
  if (dx || dz) lookAt({ x: view.focus.x + dx * dt * view.zoom, z: view.focus.z + dz * dt * view.zoom });
  const hero = view.position(heroOf(state, ME).id);
  if (following && hero) {
    const ease = 1 - Math.exp(-dt * 8);
    view.focus.x += (hero.x - view.focus.x) * ease;
    view.focus.z += (hero.z - view.focus.z) * ease;
  }
  view.aimCamera();
  if (placing) {
    const at = mouse.over ? view.groundAt(mouse.x, mouse.y) : null;
    view.showGhost(placing, at ?? undefined, !!at && !placementProblem(state, TEAM, placing, at));
  }
  aim.plays = started && !finished;
  aim.draw(state, ME, started && !finished ? pointer() : null, (id) => view.position(id));
  view.showSpots(state, placing);
  view.showFits(!using ? [] : state.buildings.filter((b) => !kitProblem(state, ME, b)));
  view.showHover(mouse.over && !placing ? view.pick(mouse.x, mouse.y) : null, state);
  view.showCrew(crew);
  view.render(state, blend, dt, selected);
  hud.update(state, view.focus, view.zoom, selected, placing, crew, using);
}

if (byHand) {
  await Promise.all([loadTroops(), loadBuildings(), loadLand()]);
  for (const _ of board());
  state = freshGame();
  TEAM = state.players[ME].team;
  open(null);
  panels.hidden = false;
  canvas.classList.add('on');
  Object.assign(window, { titans: { get state() { return state; }, view, tick, draw, send } });
  draw(1, 1);
} else {
  let last = performance.now();
  /** Run every tick that is due. Online matches may catch up more after a pause than a match alone. */
  const pump = () => {
    const now = performance.now();
    const online = session !== null && session.kind !== 'solo';
    const dt = Math.min(online ? 2 : 0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (loading) load(dt);
    if (started && !finished) owed += dt;
    while (owed >= DT && started && !finished) {
      owed -= DT;
      tick();
    }
  };
  /** Mistakes in a row. One is let go, because the next picture may well work, but a match that keeps failing is over. */
  let trouble = 0;
  let still = false;
  const safely = (go: () => void) => {
    try { go(); trouble = 0; } catch (e) {
      reportError(e);
      if (++trouble < 30) return;
      trouble = 0;
      // The battle behind the menu is only for show.
      if (!started && !loading) still = true;
      else leave('Something in this match went wrong, so it had to end');
    }
  };
  let drawn = performance.now();
  const frame = () => {
    requestAnimationFrame(frame);
    safely(picture);
  };
  const picture = () => {
    pump();
    const now = performance.now();
    const dt = Math.min(0.1, (now - drawn) / 1000);
    drawn = now;
    if (loading) return;
    if (!started) {
      panels.hidden = true;
      if (!still) lane?.draw(dt);
      return;
    }
    view.patient = false;
    draw(waits ? 1 : Math.min(1, owed / DT), dt);
  };
  requestAnimationFrame(frame);
  // The menu is on the screen before anything is asked of the graphics card.
  requestAnimationFrame(() => setTimeout(() => {
    painted ??= paintAhead();
    if (view) return;
    try { lane = new Lane(makeRenderer(canvas)); } catch { /* without a graphics card there is only the menu */ }
  }, 30));
  // Browsers stop drawing hidden tabs. A worker's timer keeps an online match going for everyone else.
  const metronome = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50)'], { type: 'text/javascript' })));
  metronome.onmessage = () => { if (document.hidden && (loading || (session && session.kind !== 'solo'))) safely(pump); };
}

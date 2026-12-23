import { BUFFS, BUILDABLE, BUILDINGS, DT, RESOURCES, SPELL_KINDS, UPGRADES, type BuildingKind, type SoldierKind, type UpgradeKind } from './sim/balance';
import { botCommands, type Skill } from './sim/bot';
import { buildingById, createGame, heroOf, placementProblem, step, type Command, type GameState } from './sim/game';
import { HALF, NODES, type Point } from './sim/map';
import { joinRoom, openRoom, cleanCode, type Hosting } from './net/peer';
import { GuestRoom, HostRoom } from './net/room';
import { BUILD_KEYS, Hud, SPELL_KEYS, TRAIN_KEYS, UPGRADE_KEYS } from './view/hud';
import { Menu } from './view/menu';
import { RES_COLOR } from './view/models';
import { SceneView } from './view/scene';
import { TeamSight } from './view/sight';
import { Terrain } from './view/terrain';

/** Who runs the match: this page alone, this page for others, or someone else's page. */
type Session =
  | { kind: 'solo'; skill: Skill }
  | { kind: 'host'; room: HostRoom; door: Hosting }
  | { kind: 'guest'; room: GuestRoom; code: string; name: string };

const freshGame = () => createGame(['good', 'good', 'evil', 'evil']);
let state: GameState = freshGame();
let session: Session | null = null;
let ME = 0;
let TEAM = state.players[ME].team;
const queue: Command[] = [];
const send = (c: Command) => { queue.push(c); };

const canvas = document.getElementById('view') as HTMLCanvasElement;
const terrain = new Terrain();
const sight = new TeamSight();
sight.play(state, TEAM);
const view = new SceneView(canvas, terrain, sight);
view.play(ME, TEAM);
let following = true;
let started = false;
let owed = 0; // seconds of play not yet run
let finished = false;
let selected: number | null = null;
let placing: BuildingKind | null = null;

const lookAt = (p: Point) => {
  following = false;
  const edge = HALF - 8;
  view.focus.x = Math.max(-edge, Math.min(edge, p.x));
  view.focus.z = Math.max(-edge, Math.min(edge, p.z));
};
const walkTo = (p: Point) => {
  send({ player: ME, type: 'move', x: p.x, z: p.z });
  view.mark(p, 0x8dff9a);
};
const place = (kind: BuildingKind | null) => {
  placing = placing === kind ? null : kind;
  canvas.classList.toggle('placing', !!placing);
  if (!placing) view.showGhost(null);
};
const hud = new Hud(terrain.picture, sight, { send, look: lookAt, walk: walkTo, place });

/** Show a match and take control of one of its players. */
function begin(next: GameState, me: number, names: string[] | null) {
  state = next;
  ME = me;
  TEAM = state.players[ME].team;
  queue.length = 0;
  selected = null;
  place(null);
  following = true;
  started = true;
  finished = false;
  owed = 0;
  sight.play(state, TEAM);
  view.play(ME, TEAM);
  hud.play(ME, names);
  view.sync(state);
  menu.hide();
}

// ---------------------------------------------------------------- playing with friends

/** Lets a friend whose page reloads take their own seat again. */
const token = sessionStorage.getItem('token') ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');
sessionStorage.setItem('token', token);
/** Goes up when we leave, so late answers to old attempts are ignored. */
let attempt = 0;

function leave(problem = '') {
  attempt++;
  if (session?.kind === 'host') { session.room.close(); session.door.close(); }
  if (session?.kind === 'guest') session.room.close();
  session = null;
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
  menu.message(tries ? 'Connection lost' : `Joining ${code}`, tries ? 'Trying to get you back into the match.' : 'This takes a few seconds.', tries ? 'Leave' : 'Cancel');
  try {
    const link = await joinRoom(code);
    if (mine !== attempt) return link.close();
    const room = new GuestRoom(link, name, token);
    session = { kind: 'guest', room, code, name };
    room.onChange = () => {
      if (!room.lobby!.playing) { started = false; menu.room(room.lobby!, room.mySeat, false, null); }
    };
    room.onStart = () => begin(room.match!.state, room.match!.me, room.match!.names);
    room.onRefused = (why) => leave(why);
    room.onClose = () => {
      if (mine !== attempt) return;
      // The host may only have had a hiccup, so knock again before giving up.
      if (started && !finished) void join(code, name, 1);
      else leave('The room was closed');
    };
  } catch (e) {
    if (mine !== attempt) return;
    if (tries && tries < 5) setTimeout(() => { if (mine === attempt) void join(code, name, tries + 1); }, 2000);
    else leave(tries ? 'The connection to the host was lost' : (e as Error).message);
  }
}

const menu = new Menu({
  solo(skill) { session = { kind: 'solo', skill }; begin(freshGame(), 0, null); },
  host: (name) => void host(name),
  join: (code, name) => void join(code, name),
  leave: () => leave(),
  seat(seat) { if (session && session.kind !== 'solo') session.room.takeSeat(seat); },
  remove(seat) { if (session?.kind === 'host') session.room.remove(seat); },
  set(options) { if (session?.kind === 'host') session.room.set(options); },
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
  if (session?.kind === 'host') session.room.sweep();
  if (session?.kind !== 'guest') return;
  session.room.ping();
  if (started && !finished && Date.now() - session.room.heard > 6000) session.room.close(), void join(session.code, session.name, 1);
}, 1000);

// ---------------------------------------------------------------- input

const mouse = { x: 0, y: 0, over: false };
addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.over = true; });
canvas.addEventListener('pointerleave', () => { mouse.over = false; });
canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 0) {
    if (placing) {
      const at = view.groundAt(e.clientX, e.clientY);
      if (!at) return;
      const problem = placementProblem(state, TEAM, placing, at);
      if (problem) return hud.note(problem);
      send({ player: ME, type: 'build', kind: placing, x: at.x, z: at.z });
      if (!e.shiftKey) place(null);
      return;
    }
    const p = view.pick(e.clientX, e.clientY);
    const b = p?.kind === 'building' ? buildingById(state, p.id) : undefined;
    selected = b && sight.sees(b) ? b.id : null;
    return;
  }
  if (e.button !== 2) return;
  if (placing) return place(null);
  const p = view.pick(e.clientX, e.clientY);
  if (!p) return;
  if (p.kind === 'ground') walkTo(p);
  else if (p.kind === 'node') {
    send({ player: ME, type: 'gather', node: p.id });
    view.mark(NODES[p.id], RES_COLOR[NODES[p.id].res]);
  } else {
    const at = view.position(p.id)!;
    const site = buildingById(state, p.id);
    // Something remembered in the fog may be gone by now, so go and look.
    if (p.kind === 'building' && (!site || site.team === TEAM)) return walkTo(at);
    send({ player: ME, type: 'attack', target: p.id });
    view.mark(at, 0xff5a4a);
  }
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  view.zoom = Math.max(28, Math.min(130, view.zoom * Math.exp(e.deltaY * 0.001)));
}, { passive: false });

/** Holding B this long starts the trip home. A shorter tap trains a worker. */
const HOLD_MS = 400;
let holdB = 0;

const held = new Set<string>();
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey || !started) return;
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  held.add(e.code);
  if (e.repeat) return;
  const key = e.code.replace(/^(Digit|Key)/, '');
  const job = RESOURCES[['1', '2', '3'].indexOf(key)];
  const build = BUILDABLE[BUILD_KEYS.indexOf(key)];
  const upgrade = (Object.keys(UPGRADES) as UpgradeKind[])[UPGRADE_KEYS.indexOf(key)];
  const spell = SPELL_KINDS[SPELL_KEYS.indexOf(key)];
  const site = selected === null ? undefined : buildingById(state, selected);
  if (job) send({ player: ME, type: 'assignWorker', job });
  else if (build) place(build);
  else if (upgrade) send({ player: ME, type: 'upgrade', kind: upgrade });
  else if (spell) {
    if (e.shiftKey) send({ player: ME, type: 'learn', spell });
    else {
      const at = view.groundAt(mouse.x, mouse.y);
      if (at) send({ player: ME, type: 'cast', spell, x: at.x, z: at.z });
    }
  } else if (key === 'B') {
    holdB = window.setTimeout(() => { holdB = 0; send({ player: ME, type: 'recall' }); }, HOLD_MS);
  }
  else if (key === 'S') send({ player: ME, type: 'stop' });
  else if (key === 'H') hud.toggleHelp();
  else if (key === 'Space') following = true;
  else if (key === 'Escape') { place(null); selected = null; }
  else if (site?.owner === ME && key === 'L') hud.switchLane(site);
  else if (site?.owner === ME && TRAIN_KEYS.includes(key)) {
    const unit = (BUILDINGS[site.kind].trains as SoldierKind[])[TRAIN_KEYS.indexOf(key)];
    if (unit) send({ player: ME, type: 'train', building: site.id, unit });
  }
});
addEventListener('keyup', (e) => {
  held.delete(e.code);
  if (e.code !== 'KeyB' || !holdB) return;
  clearTimeout(holdB);
  holdB = 0;
  send({ player: ME, type: 'trainWorker' });
});
addEventListener('blur', () => { held.clear(); clearTimeout(holdB); holdB = 0; });
addEventListener('resize', () => view.resize());

// ---------------------------------------------------------------- loop

function tick() {
  if (session?.kind === 'host') {
    session.room.tick(queue.splice(0));
    afterStep();
  } else if (session?.kind === 'guest') {
    const { room } = session;
    room.send(queue.splice(0));
    room.advance(() => { state = room.match!.state; afterStep(); });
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
    if (e.type === 'deliver' && e.team === TEAM && e.amount >= 1) hud.float(`+${Math.floor(e.amount)} ${e.res}`, e.res, view.toScreen(e, 3));
    if (e.type === 'refused' && e.player === ME) hud.note(e.reason);
    if (e.type === 'buff' && e.player === ME) hud.note(`${BUFFS[e.buff].name}: ${BUFFS[e.buff].about}`);
    if (e.type === 'level' && e.player === ME) hud.note(`Level ${e.level}. Choose a spell to raise`);
    if (e.type === 'recalled' && e.player === ME) following = true;
    if (e.type === 'built' && e.owner === ME) hud.note(`${BUILDINGS[e.kind].name} finished`);
    if (e.type === 'death') {
      if (e.kind === 'hero') hud.note(e.owner === ME ? 'Your hero has fallen' : e.team === TEAM ? 'Your teammate has fallen' : 'An enemy hero has fallen');
      else if (e.kind in BUILDINGS) hud.note(`${e.team === TEAM ? 'Your team lost a' : 'Enemy'} ${BUILDINGS[e.kind as BuildingKind].name.toLowerCase()}${e.team === TEAM ? '' : ' destroyed'}`);
    }
  }
  const chosen = selected === null ? undefined : buildingById(state, selected);
  if (!chosen || !sight.sees(chosen)) selected = null;
  if (state.winner && !finished) {
    finished = true;
    place(null);
    const html = hud.result(state);
    if (session?.kind === 'host') {
      const { room } = session;
      menu.result(html, 'Back to the room', () => { started = false; room.finish(); });
    } else if (session?.kind === 'guest') menu.result(html, null, () => {});
    else menu.result(html, 'Play again', () => leave());
  }
}

function draw(blend: number, dt: number) {
  const dx = Number(held.has('ArrowRight')) - Number(held.has('ArrowLeft'));
  const dz = Number(held.has('ArrowDown')) - Number(held.has('ArrowUp'));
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
  view.showSpots(state, placing === 'tower');
  view.showHover(mouse.over && !placing ? view.pick(mouse.x, mouse.y) : null, state);
  view.render(state, blend, dt, selected);
  hud.update(state, view.focus, view.zoom, selected, placing);
}

view.sync(state);
if (location.hash === '#test') {
  // Automated checks step the game by hand instead of running it in real time.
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
    if (started && !finished) owed += dt;
    while (owed >= DT && started && !finished) {
      owed -= DT;
      tick();
    }
  };
  let drawn = performance.now();
  const frame = () => {
    pump();
    const now = performance.now();
    draw(started ? Math.min(1, owed / DT) : 1, Math.min(0.1, (now - drawn) / 1000));
    drawn = now;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  // Browsers stop drawing hidden tabs. A worker's timer keeps an online match going for everyone else.
  const metronome = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50)'], { type: 'text/javascript' })));
  metronome.onmessage = () => { if (document.hidden && session && session.kind !== 'solo') pump(); };
}

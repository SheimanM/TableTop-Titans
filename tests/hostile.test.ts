// What a stranger with a changed copy of the game can send, and what must come of it: nothing.

import '../src/sim/today';
import { describe, expect, it, vi } from 'vitest';
import { cleanCommand, isGameState, isSameMatch, thin } from '../src/net/check';
import { GuestRoom, HostRoom, VERSION, type Link } from '../src/net/room';
import { botCommands } from '../src/sim/bot';
import { draftMercs } from '../src/sim/balance';
import { addUnit, createGame, sidesOf, step, workersOf, type Command, type GameState } from '../src/sim/game';
import { HALF } from '../src/sim/map';
import type { WardenId } from '../src/sim/wardens';

const link = (o: Partial<Link> = {}): Link & { sent: string[]; closed: boolean } => {
  const l = { sent: [] as string[], closed: false, send: (t: string) => { l.sent.push(t); }, close: () => { l.closed = true; }, onMessage: (_: string) => {}, onClose: () => {}, ...o };
  return l;
};
const hello = (token: string) => JSON.stringify({ t: 'hello', name: 'Eve', token: token.repeat(20), v: VERSION });
const say = (l: Link, m: unknown) => l.onMessage(JSON.stringify(m));
const WARDENS: WardenId[] = ['fenra', 'kiru', 'ellewyn', 'pim'];
const game = () => createGame(sidesOf(2), WARDENS, draftMercs([['drake', 'golem', 'sapper'], null, null, null]));
const copy = (s: GameState): GameState => JSON.parse(JSON.stringify({ ...s, events: [] }));

describe('a stranger', () => {
  it('cannot slow the match down with a flood of walks', () => {
    const s = game();
    for (const p of s.players) for (let i = 0; i < 5; i++) addUnit(s, 'worker', p.team, p.id, { x: workersOf(s, p.id)[0].x + i, z: workersOf(s, p.id)[0].z });
    const workers = workersOf(s, 0).map((w) => w.id);
    const flood: Command[] = Array.from({ length: 200 }, (_, i) => ({ player: 0, type: 'sendWorkers', workers, x: i % 2 ? HALF : -HALF, z: i % 3 ? HALF : -HALF }));
    const kept = thin([...flood, { player: 0, type: 'move', x: 1, z: 1 }, { player: 1, type: 'move', x: 3, z: 3 }, { player: 0, type: 'stop' }, { player: 0, type: 'move', x: 2, z: 2 }]);
    expect(kept).toEqual([flood[199], { player: 1, type: 'move', x: 3, z: 3 }, { player: 0, type: 'stop' }, { player: 0, type: 'move', x: 2, z: 2 }]);
    expect(thin(kept)).toEqual(kept);
  });
  it('gets only so many walks a second, and everything else still works', () => {
    // All of it in one moment. On a slow computer more time would pass, and more walks would rightly be let through.
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    const host = new HostRoom('ABCDEF', 'Ann');
    const eve = link();
    host.addLink(eve);
    eve.onMessage(hello('e'));
    host.start(); host.wait(1, 1000);
    const me = JSON.parse(eve.sent.find((t) => t.includes('"start"'))!).me as number;
    const ids = workersOf(host.match!.state, me).map((w) => w.id);
    let walks = 0;
    for (let i = 0; i < 100; i++) {
      say(eve, { t: 'cmd', list: [{ type: 'sendWorkers', workers: ids, x: i, z: 0 }] });
      host.tick([]);
      const tick = JSON.parse(eve.sent.filter((t) => t.includes('"tick"')).at(-1)!) as { c: Command[] };
      walks += tick.c.filter((c) => c.type === 'sendWorkers' && c.player === me).length;
    }
    expect(walks * ids.length).toBeLessThanOrEqual(70);
    expect(walks).toBeGreaterThan(10);
    clock.mockRestore();
    say(eve, { t: 'cmd', list: [{ type: 'hold', on: true }] });
    host.tick([]);
    expect(host.match!.state.players[me].hold).toBe(true);
  });
  it('cannot redraw the room over and over', () => {
    const host = new HostRoom('ABCDEF', 'Ann');
    const eve = link();
    host.addLink(eve);
    eve.onMessage(hello('e'));
    let changes = 0;
    host.onChange = () => { changes++; };
    for (let i = 0; i < 200; i++) say(eve, { t: 'warden', warden: i % 2 ? 'kiru' : 'pim' });
    expect(changes).toBeLessThanOrEqual(21);
  });
  it('has no say once the host sent them away', () => {
    const host = new HostRoom('ABCDEF', 'Ann');
    const [eve, bo] = [link(), link()];
    host.addLink(eve);
    eve.onMessage(hello('e'));
    host.remove(2);
    host.addLink(bo);
    bo.onMessage(hello('b'));
    host.start();
    const seat = host.loading!.indexOf(0, 1);
    say(eve, { t: 'load', share: 1 });
    expect(host.loading![seat]).toBe(0);
  });
  it('is dropped when they take nothing in', () => {
    const host = new HostRoom('ABCDEF', 'Ann');
    let waiting = 0;
    const eve = link({ backlog: () => waiting });
    host.addLink(eve);
    eve.onMessage(hello('e'));
    host.start(); host.wait(1, 1000);
    host.tick([]);
    expect(eve.closed).toBe(false);
    waiting = 5_000_000;
    host.tick([]);
    expect(eve.closed).toBe(true);
    host.tick([]);
  });
});

describe('a host', () => {
  const joined = () => {
    const l = link();
    const room = new GuestRoom(l, 'Bo', 'b'.repeat(20));
    let why = '';
    room.onRefused = (w) => { why = w; };
    return { l, room, why: () => why };
  };
  const start = (s: GameState) => ({ t: 'start', state: copy(s), me: 0, names: [], loading: null });

  it('cannot bring in anyone whose model was not loaded', () => {
    const s = game();
    expect(isGameState(copy(s))).toBe(true);
    addUnit(s, 'wolf', 'good', 0, { x: 0, z: 0 });
    addUnit(s, 'drake', 'good', 0, { x: 2, z: 0 });
    expect(isGameState(copy(s))).toBe(true);
    for (const [kind, player] of [['carnation', 0], ['drake', 1], ['wolf', 1]] as const) {
      const bad = copy(s);
      const p = bad.players[player];
      if (kind === 'drake') p.mercs = ['golem', 'sapper', 'bogwitch'];
      addUnit(bad, kind, p.team, player, { x: 4, z: 0 });
      bad.events = [];
      expect(isGameState(bad), kind).toBe(false);
    }
    const queued = copy(s);
    queued.players[1].mercs = ['golem', 'sapper', 'bogwitch'];
    queued.players[1].ready = [{ unit: 'drake', count: 1, from: 1, lane: 'top' }];
    expect(isGameState(queued)).toBe(false);
    // Out of order, nobody would be found, and every match has someone to find.
    const mixed = copy(s);
    mixed.units.reverse();
    expect(isGameState(mixed)).toBe(false);
    const keep = copy(s);
    keep.buildings[0].queue = [{ unit: 'drake', left: 1 }];
    expect(isGameState(keep)).toBe(false);
  });
  it('cannot swap wardens, mercenaries or sides in the middle of a match', () => {
    const { l, room } = joined();
    const s = game();
    say(l, start(s));
    expect(room.match).not.toBeNull();
    const other = createGame(sidesOf(2), ['morwen', 'kiru', 'ellewyn', 'pim'], s.players.map((p) => p.mercs));
    expect(isGameState(copy(other))).toBe(true);
    expect(isSameMatch(copy(other), s)).toBe(false);
    say(l, { t: 'state', state: copy(other) });
    room.advance(() => {});
    expect(room.match!.state.players[0].warden).toBe('fenra');
    step(s);
    say(l, { t: 'state', state: copy(s) });
    room.advance(() => {});
    expect(room.match!.state.tick).toBe(1);
  });
  it('is left behind after flooding a guest with text, or with new matches', () => {
    const a = joined();
    for (let i = 0; i < 5; i++) a.l.onMessage('x'.repeat(3_000_000));
    expect(a.why()).toMatch(/far too much/);
    expect(a.l.closed).toBe(true);
    const b = joined();
    let begun = 0;
    b.room.onStart = () => { begun++; };
    const s = start(game());
    for (let i = 0; i < 20; i++) say(b.l, s);
    expect(begun).toBe(8);
    expect(b.room.match).toBeNull();
    expect(b.why()).toMatch(/far too much/);
  });
  it('can still hand over ten minutes at once after a long sleep', () => {
    const { l, room, why } = joined();
    say(l, start(game()));
    for (let n = 1; n <= 5500; n++) say(l, { t: 'tick', n, c: Array.from({ length: 6 }, (_, i) => ({ player: i % 4, type: 'move', x: i, z: i })) });
    expect(why()).toBe('');
    expect(room.match).not.toBeNull();
  });
  it('cannot put commands in for players who are not there', () => {
    const s = game();
    const c = [-1, 4, 1e9].flatMap((player) => cleanCommand({ type: 'stop' }, player) ?? []);
    expect(() => step(s, c)).not.toThrow();
  });
});

it('honest matches pass every check, also with everyone brought along', () => {
  const s = createGame(sidesOf(4), ['fenra', 'kiru', 'ellewyn', 'pim', 'morwen', 'bram', 'zephon', 'isolde'], draftMercs(Array(8).fill(null)));
  for (const t of ['good', 'evil'] as const) Object.assign(s.stock[t], { food: 50000, wood: 50000, gold: 50000 });
  const first = copy(s);
  for (let i = 0; i < 12000 && !s.winner; i++) {
    const c = s.players.flatMap((p) => botCommands(s, p.id, 'normal'));
    step(s, c);
    if (i % 150 === 0) expect(isGameState(copy(s)) && isSameMatch(copy(s), first), `tick ${i}`).toBe(true);
  }
}, 120_000);

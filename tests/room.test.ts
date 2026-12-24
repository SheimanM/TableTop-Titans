import { describe, expect, it } from 'vitest';
import { cleanCommand, cleanName, isGameState } from '../src/net/check';
import { GuestRoom, HostRoom, VERSION, checksum, type Link } from '../src/net/room';
import { heroOf, isAlive } from '../src/sim/game';

/** Two joined links that deliver at once, like a perfect network. */
function wire(): [Link, Link] {
  const make = (): Link => ({ send: () => {}, close: () => {}, onMessage: () => {}, onClose: () => {} });
  const [a, b] = [make(), make()];
  a.send = (t) => b.onMessage(t);
  b.send = (t) => a.onMessage(t);
  a.close = () => b.onClose();
  b.close = () => a.onClose();
  return [a, b];
}
function join(host: HostRoom, name: string, token = `${name}-0123456789abcdef`) {
  const [h, g] = wire();
  host.addLink(h);
  return { guest: new GuestRoom(g, name, token), link: g };
}
const play = (host: HostRoom, guests: GuestRoom[], ticks: number) => {
  for (let i = 0; i < ticks; i++) {
    host.tick([]);
    for (const g of guests) g.advance(() => {});
  }
};

describe('room', () => {
  it('seats a friend on the other side and lets people change seats', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    const { guest } = join(host, 'Bo');
    expect(guest.mySeat).toBe(2);
    guest.takeSeat(0); // taken
    expect(guest.mySeat).toBe(2);
    guest.takeSeat(1);
    expect(guest.mySeat).toBe(1);
    expect(guest.lobby!.seats.map((s) => s?.name)).toEqual(['Ann', 'Bo', undefined, undefined]);
  });
  it('lets everyone choose a warden that nobody else has', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    const { guest } = join(host, 'Bo');
    host.chooseWarden('kiru');
    guest.chooseWarden('kiru');
    expect(guest.lobby!.seats[2]!.warden).toBeNull();
    guest.chooseWarden('morwen');
    guest.chooseWarden('nobody' as 'morwen');
    guest.takeSeat(3);
    expect(guest.lobby!.seats.map((s) => s?.warden)).toEqual(['kiru', undefined, undefined, null]);
    guest.chooseWarden('morwen');
    host.start();
    const picks = host.match!.state.players.map((p) => p.warden);
    expect([picks[0], picks[3]]).toEqual(['kiru', 'morwen']);
    expect(new Set(picks).size).toBe(4);
    expect(guest.match!.state.players.map((p) => p.warden)).toEqual(picks);
  });
  it('fills empty seats with computer players only when asked to', () => {
    const full = new HostRoom('ABCDE', 'Ann');
    join(full, 'Bo');
    full.start();
    expect(full.match!.names).toEqual(['Ann', 'Computer', 'Bo', 'Computer']);

    const empty = new HostRoom('ABCDE', 'Ann');
    const { guest } = join(empty, 'Bo');
    empty.set({ fill: false });
    empty.start();
    expect(empty.match!.names).toEqual(['Ann', 'Bo']);
    expect(guest.match!.me).toBe(1);
    expect(guest.match!.state.players.map((p) => p.team)).toEqual(['good', 'evil']);
    play(empty, [guest], 400);
    // Nobody gave an order, so nobody built anything.
    expect(empty.match!.state.buildings.every((b) => b.owner === null)).toBe(true);
  });
  it("won't start one-sided without computer players", () => {
    const host = new HostRoom('ABCDE', 'Ann');
    host.set({ fill: false });
    expect(host.startProblem()).not.toBeNull();
    host.start();
    expect(host.match).toBeNull();
  });
  it('turns away a fifth person and strangers during a match', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    for (const n of ['b', 'c', 'd']) join(host, n);
    let why = '';
    const [h, g] = wire();
    host.addLink(h);
    g.onMessage = (t) => { why = JSON.parse(t).why; };
    g.send(JSON.stringify({ t: 'hello', v: VERSION, name: 'e', token: 'e-0123456789abcdef' }));
    expect(why).toMatch(/full/);
  });
});

describe('online match', () => {
  it('keeps every copy the same while people and computer players act', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    const { guest } = join(host, 'Bo');
    host.set({ skill: 'normal' });
    host.start();
    guest.send([{ player: 0, type: 'move', x: 0, z: 40 }, { player: 0, type: 'learn', spell: 'e' }]);
    play(host, [guest], 3000);
    const [a, b] = [host.match!.state, guest.match!.state];
    // The guest's order moved the guest's own hero, whatever player it claimed to be.
    expect(b.players[2].spells.e).toBe(1);
    expect(a.players[0].spells.e).toBe(0);
    while (host.match!.state.tick > guest.match!.state.tick) { guest.heard = 0; guest.advance(() => {}); }
    expect(checksum(b)).toBe(checksum(a));
    expect(b.units.length).toBe(a.units.length);
  });
  it('repairs a copy that has drifted', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    const { guest } = join(host, 'Bo');
    host.start();
    play(host, [guest], 100);
    guest.match!.state.units[0].x += 3;
    play(host, [guest], 120);
    guest.heard = 0;
    while (host.match!.state.tick > guest.match!.state.tick) { guest.heard = 0; guest.advance(() => {}); }
    expect(checksum(guest.match!.state)).toBe(checksum(host.match!.state));
  });
  it('keeps the seat of someone who drops out, and gives it back', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    const { guest, link } = join(host, 'Bo');
    host.start();
    play(host, [guest], 200);
    link.close();
    expect(host.lobby.seats[2]).toEqual({ name: 'Bo', here: false, warden: null });
    play(host, [], 1200);
    // A computer player stood in for them.
    expect(host.match!.state.players[2].points).toBe(0);
    const back = join(host, 'Bo').guest;
    expect(back.match!.me).toBe(2);
    expect(back.match!.state.tick).toBe(host.match!.state.tick);
    expect(isAlive(heroOf(back.match!.state, 2))).toBe(true);
    const stranger = join(host, 'Cy').guest;
    expect(stranger.match).toBeNull();
  });
  it('returns everyone to the room for another match', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    const { guest } = join(host, 'Bo');
    host.start();
    host.finish();
    expect(guest.match).toBeNull();
    expect(guest.lobby!.playing).toBe(false);
    host.start();
    expect(guest.match).not.toBeNull();
  });
});

describe('messages from other browsers', () => {
  it('are checked before use', () => {
    expect(cleanCommand({ type: 'gather', node: 'length' }, 1)).toBeNull();
    expect(cleanCommand({ type: 'move', x: null, z: 3 }, 1)).toBeNull();
    expect(cleanCommand({ type: 'build', kind: 'keep', x: 1, z: 1 }, 1)).toBeNull();
    expect(cleanCommand({ type: '__proto__' }, 1)).toBeNull();
    for (const workers of [undefined, 'abc', [], [1.5], ['1'], [{}], Array(500).fill(1)]) {
      expect(cleanCommand({ type: 'sendWorkers', workers, x: 1, z: 1 }, 1)).toBeNull();
      expect(cleanCommand({ type: 'workersGather', workers, node: 0 }, 1)).toBeNull();
    }
    expect(cleanCommand({ type: 'sendWorkers', workers: [1], x: null, z: 1 }, 1)).toBeNull();
    expect(cleanCommand({ type: 'workersGather', workers: [1], node: 1e6 }, 1)).toBeNull();
    expect(cleanCommand({ player: 0, type: 'workersGather', workers: [4, 5], node: 2, extra: 1 }, 1)).toEqual({ player: 1, type: 'workersGather', workers: [4, 5], node: 2 });
    expect(cleanCommand({ player: 0, type: 'stop', extra: 1 }, 1)).toEqual({ player: 1, type: 'stop' });
    expect(cleanName('<img src=x onerror=alert(1)>')).not.toMatch(/[<>=]/);
  });
  it('come out of cleaning unchanged when they were clean', () => {
    const c = cleanCommand({ type: 'build', kind: 'tower', x: 1e300, z: -3.25, lane: 'top' }, 2)!;
    expect(cleanCommand(c, 2)).toEqual(c);
    expect(c).toMatchObject({ z: -3.25, lane: 'top' });
  });
  it('accept every state a real match passes through', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    host.set({ skill: 'normal' });
    host.start();
    // Leave the host's own hero to a computer player too, so everything gets used.
    host.lobby.seats[0]!.here = false;
    for (let i = 0; i < 12_000 && !host.match!.state.winner; i++) {
      host.tick([]);
      if (i % 97 === 0) expect(isGameState(JSON.parse(JSON.stringify({ ...host.match!.state, events: [] })))).toBe(true);
    }
  }, 60_000);
  it('refuse a state with anything out of place', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    host.start();
    play(host, [], 300);
    const base = JSON.stringify({ ...host.match!.state, events: [] });
    const spoil = (f: (s: any) => void) => { const s = JSON.parse(base); f(s); return isGameState(s); };
    expect(spoil(() => {})).toBe(true);
    expect(spoil((s) => { s.buildings[0].lane = '"><img src=x>'; })).toBe(false);
    expect(spoil((s) => { s.players[0].level = -1e9; })).toBe(false); // would level up for minutes
    expect(spoil((s) => { s.players[0].level = '<b>'; })).toBe(false);
    expect(spoil((s) => { s.players[0].heroId = 9999; })).toBe(false);
    expect(spoil((s) => { s.units[0].order = { kind: 'gather', node: 99999 }; })).toBe(false);
    expect(spoil((s) => { s.units[0].buffs = { constructor: 5 }; })).toBe(false);
    expect(spoil((s) => { s.units.find((u: any) => u.kind === 'goblin').respawn = 1; })).toBe(false);
    expect(spoil((s) => { s.units[1].id = s.units[0].id; })).toBe(false);
    expect(spoil((s) => { delete s.stock; })).toBe(false);
    expect(spoil((s) => { s.units = Array(1e5).fill(s.units[0]); })).toBe(false);
    for (const v of [null, 1, 'x', [], {}]) expect(isGameState(v)).toBe(false);
  });
  it('survive junk without stopping the match', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    const { link } = join(host, 'Bo');
    host.start();
    for (const junk of ['', '{', 'null', '[]', '{"t":"cmd"}', '{"t":"cmd","list":[null,{"type":"train"},5]}', '{"t":"seat","seat":"x"}']) link.send(junk);
    host.tick([]);
    expect(host.match!.state.tick).toBe(1);
  });
  it('cannot leave a broken seat behind', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    for (const hello of [{ name: { toString: 0 }, token: 'x'.repeat(20) }, { name: 'b', token: { toString: 0 } }, { name: 'b', token: '' }, { name: 'b' }]) {
      const [h, g] = wire();
      host.addLink(h);
      g.send(JSON.stringify({ t: 'hello', v: VERSION, ...hello }));
    }
    expect(host.lobby.seats.filter(Boolean).length).toBe(2); // Ann, and one nameless Player
    host.start();
    host.sweep(Date.now() + 60_000);
    expect(host.lobby.seats[2]).toEqual({ name: 'Player', here: false, warden: null });
  });
  it('cannot flood the host', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    const { link } = join(host, 'Bo');
    host.start();
    let sent = 0;
    const receive = link.onMessage;
    link.onMessage = (t) => { sent += t.length; receive(t); };
    for (let i = 0; i < 100; i++) link.send('{"t":"resync"}');
    host.tick([]);
    const one = JSON.stringify(host.match!.state).length;
    expect(sent).toBeLessThan(one * 1.5);
    // Twenty walks in one tick would each cost a path search. Only the last is kept.
    const seen: unknown[] = [];
    link.onMessage = (t) => { const m = JSON.parse(t); if (m.t === 'tick') seen.push(...m.c.filter((c: any) => c.player === 2)); };
    link.send(JSON.stringify({ t: 'cmd', list: Array.from({ length: 20 }, (_, i) => ({ type: 'move', x: i, z: 0 })) }));
    host.tick([]);
    expect(seen).toEqual([{ player: 2, type: 'move', x: 19, z: 0 }]);
    for (let i = 0; i < 1000; i++) link.send('{"t":"ping"}');
    expect(host.lobby.seats[2]!.here).toBe(false);
  });
  it('cannot hold more than a few silent connections open', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    let closed = 0;
    for (let i = 0; i < 50; i++) { const [h] = wire(); h.close = () => { closed++; }; host.addLink(h); }
    expect(closed).toBe(38);
    host.sweep(Date.now() + 11_000);
    expect(closed).toBe(50);
    expect(join(host, 'Bo').guest.mySeat).toBe(2);
  });
  it('from the host cannot stop a guest page', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    const [h, g] = wire();
    host.addLink(h);
    const guest = new GuestRoom(g, 'Bo', 'Bo-0123456789abcdef');
    host.start();
    const bad = [null, 5, [null, 5, { player: '__proto__', type: 'stop' }, { player: 99, type: 'stop' }, { player: 0, type: 'upgrade', kind: 'constructor' }]];
    bad.forEach((c) => h.send(JSON.stringify({ t: 'tick', n: guest.match!.state.tick + 1, c })));
    h.send(JSON.stringify({ t: 'state', state: { units: [] } }));
    h.send(JSON.stringify({ t: 'start', state: {}, me: 7, names: [] }));
    guest.heard = 0;
    guest.advance(() => {});
    expect(guest.match!.state.tick).toBe(1);
  });
});

describe('the host', () => {
  it('can send someone away for good', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    const [h, g] = wire();
    host.addLink(h);
    const guest = new GuestRoom(g, 'Bo', 'Bo-0123456789abcdef');
    let why = '';
    guest.onRefused = (w) => { why = w; };
    host.remove(2);
    expect(why).toMatch(/removed/);
    expect(host.lobby.seats[2]).toBeNull();
    expect(join(host, 'Bo').guest.mySeat).toBe(-1);
    host.remove(0); // not themselves
    expect(host.lobby.seats[0]).not.toBeNull();
  });
  it('lets someone back in right after an order was refused', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    const { link } = join(host, 'Bo');
    host.start();
    link.close();
    host.tick([{ player: 0, type: 'build', kind: 'tower', x: 0, z: 0 }]);
    expect(host.match!.state.events.some((e) => e.type === 'refused')).toBe(true);
    expect(join(host, 'Bo').guest.match).not.toBeNull();
  });
});

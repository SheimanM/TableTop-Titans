import { describe, expect, it } from 'vitest';
import { GuestRoom, HostRoom, checksum, cleanCommand, cleanName, plainWords, type Link } from '../src/net/room';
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
function join(host: HostRoom, name: string, token = name) {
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
    g.send(JSON.stringify({ t: 'hello', name: 'e', token: 'e' }));
    expect(why).toMatch(/full/);
  });
});

describe('online match', () => {
  it('keeps every copy the same while people and computer players act', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    const { guest } = join(host, 'Bo');
    host.set({ skill: 'normal' });
    host.start();
    guest.send([{ player: 0, type: 'move', x: 0, z: 40 }, { player: 0, type: 'learn', spell: 'dash' }]);
    play(host, [guest], 3000);
    const [a, b] = [host.match!.state, guest.match!.state];
    // The guest's order moved the guest's own hero, whatever player it claimed to be.
    expect(b.players[2].spells.dash).toBe(1);
    expect(a.players[0].spells.dash).toBe(0);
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
    expect(host.lobby.seats[2]).toEqual({ name: 'Bo', here: false });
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
    expect(cleanCommand({ player: 0, type: 'stop', extra: 1 }, 1)).toEqual({ player: 1, type: 'stop' });
    expect(cleanName('<img src=x onerror=alert(1)>')).not.toMatch(/[<>=]/);
    expect(plainWords({ buildings: [{ lane: '"><script>' }] })).toBe(false);
  });
  it('accept a real state', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    host.start();
    play(host, [], 1500);
    expect(plainWords(JSON.parse(JSON.stringify(host.match!.state)))).toBe(true);
  });
  it('survive junk without stopping the match', () => {
    const host = new HostRoom('ABCDE', 'Ann');
    const { link } = join(host, 'Bo');
    host.start();
    for (const junk of ['', '{', 'null', '[]', '{"t":"cmd"}', '{"t":"cmd","list":[null,{"type":"train"},5]}', '{"t":"seat","seat":"x"}']) link.send(junk);
    host.tick([]);
    expect(host.match!.state.tick).toBe(1);
  });
});

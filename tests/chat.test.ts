import { describe, expect, it } from 'vitest';
import { CHAT_LONGEST, cleanChat } from '../src/net/check';
import { GuestRoom, HostRoom, VERSION, type Link, type Said } from '../src/net/room';

const link = (): Link & { sent: string[] } => { const l = { sent: [] as string[], send: (t: string) => { l.sent.push(t); }, close: () => {}, onMessage: (_: string) => {}, onClose: () => {} }; return l; };
/** Ann hosts for Good. Bo and Di are Evil and Good, whoever sat down in that order. */
function match() {
  const host = new HostRoom('ABCDEF', 'Ann');
  const join = (name: string) => {
    const [h, g] = [link(), link()];
    h.send = (t) => { h.sent.push(t); g.onMessage(t); };
    g.send = (t) => h.onMessage(t);
    host.addLink(h);
    const room = new GuestRoom(g, name, name.padEnd(20, '0'));
    const read: Said[] = [];
    room.onChat = (s) => { read.push(s); };
    return { room, read, raw: (m: unknown) => h.onMessage(JSON.stringify(m)), from: (m: unknown) => g.onMessage(JSON.stringify(m)) };
  };
  const [a, b] = [join('Bo'), join('Di')];
  const read: Said[] = [];
  host.onChat = (s) => { read.push(s); };
  host.start(); host.wait(1, 1000);
  const team = (me: number) => host.match!.state.players[me].team;
  const [friend, foe] = team(a.room.match!.me) === team(host.match!.me) ? [a, b] : [b, a];
  return { host, read, friend, foe };
}

describe('the chat', () => {
  it('reaches the team or everyone, and says who wrote it', () => {
    const { host, read, friend, foe } = match();
    friend.room.say('team', 'push top?');
    host.say('all', 'good luck <3');
    foe.room.say('team', 'they are weak');
    const first = { from: friend.room.match!.me, to: 'team', text: 'push top?' };
    const second = { from: host.match!.me, to: 'all', text: 'good luck <3' };
    expect(read).toEqual([first, second]);
    expect(friend.read).toEqual([first, second]);
    expect(foe.read).toEqual([second, { from: foe.room.match!.me, to: 'team', text: 'they are weak' }]);
  });
  it('lets nobody write as someone else, or to a side they are not on', () => {
    const { host, read, foe } = match();
    foe.raw({ t: 'chat', from: host.match!.me, name: 'Ann', to: 'all', text: 'I give up' });
    for (const to of ['good', 'evil', 0, null, ['team'], '__proto__', undefined]) foe.raw({ t: 'chat', to, text: 'x' });
    expect(read).toEqual([{ from: foe.room.match!.me, to: 'all', text: 'I give up' }]);
  });
  it('stops a flood, and the match goes on', () => {
    const { host, read, friend } = match();
    for (let i = 0; i < 100; i++) friend.raw({ t: 'chat', to: 'all', text: `spam ${i}` });
    expect(read.length).toBeLessThanOrEqual(9);
    expect(Array.from({ length: 20 }, () => friend.room.say('all', 'x')).filter(Boolean).length).toBeLessThanOrEqual(5);
    host.tick([]);
    expect(host.match!.state.tick).toBe(1);
  });
  it('ignores nonsense from a host', () => {
    const { foe } = match();
    foe.read.length = 0;
    for (const m of [{ from: 99, to: 'all', text: 'x' }, { from: '__proto__', to: 'all', text: 'x' }, { from: 0, to: 'all', text: { toString: 'x' } }, { from: 0, to: 'all' }, { from: 1.5, to: 'all', text: 'x' }, { to: 'all', text: 'x' }]) foe.from({ t: 'chat', ...m });
    expect(foe.read).toEqual([]);
    for (let i = 0; i < 1000; i++) foe.from({ t: 'chat', from: 0, to: 'all', text: 'x' });
    expect(foe.read.length).toBeLessThanOrEqual(61);
  });
  it('is closed before a match and to those who never joined', () => {
    const host = new HostRoom('ABCDEF', 'Ann');
    let heard = 0;
    host.onChat = () => { heard++; };
    const [early, stranger] = [link(), link()];
    host.addLink(early); host.addLink(stranger);
    early.onMessage(JSON.stringify({ t: 'hello', name: 'E', token: 'e'.repeat(20), v: VERSION }));
    early.onMessage('{"t":"chat","to":"all","text":"x"}');
    host.say('all', 'x');
    host.start(); host.wait(1, 1000);
    stranger.onMessage('{"t":"chat","to":"all","text":"x"}');
    expect(heard).toBe(0);
  });
  it('keeps one line of plain text', () => {
    expect(cleanChat('  hi \n\n\t there\u0000 ')).toBe('hi there');
    expect(cleanChat('\u202eevil\u200b\ud800')).toBe('evil');
    expect(cleanChat(`a${'\u0301\u0302\u0303'.repeat(30)}`)!.length).toBeLessThanOrEqual(3);
    expect(cleanChat('é 日本 😀 <b>')).toBe('é 日本 😀 <b>');
    expect([...cleanChat('😀'.repeat(5000))!].length).toBe(CHAT_LONGEST);
    for (const x of [null, undefined, 7, {}, [], ['x'], '', '   ', '\u200b']) expect(cleanChat(x)).toBeNull();
  });
});

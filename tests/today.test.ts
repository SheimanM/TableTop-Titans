import '../src/sim/today';
import { expect, it } from 'vitest';
import { cleanCommand, isGameState } from '../src/net/check';
import { GuestRoom, HostRoom, checksum, type Link } from '../src/net/room';
import { botCommands } from '../src/sim/bot';
import { RULES } from '../src/sim/wardens';

/** Two joined links that deliver at once, like a perfect network. */
function wire(): [Link, Link] {
  const make = (): Link => ({ send: () => {}, close: () => {}, onMessage: () => {}, onClose: () => {} });
  const [a, b] = [make(), make()];
  a.send = (t) => b.onMessage(t);
  b.send = (t) => a.onMessage(t);
  return [a, b];
}

it('every page plays by the new rules', () => {
  expect(RULES.swings && RULES.standStill && RULES.asksToAttack && RULES.slowsHold).toBe(true);
});

it('friends stay the same through a match with the new abilities, and someone can come back in the middle', () => {
  const host = new HostRoom('ABCDEF', 'Host');
  host.resize(4);
  const guests = [1, 2, 3].map((n) => {
    const [h, g] = wire();
    host.addLink(h);
    return new GuestRoom(g, `Guest ${n}`, `today-guest-${n}-0123456789`);
  });
  host.start();
  host.wait(1, 1000);
  const same = () => guests.forEach((g) => {
    while (host.match!.state.tick > g.match!.state.tick) { g.heard = 0; g.advance(() => {}); }
    expect(checksum(g.match!.state)).toBe(checksum(host.match!.state));
  });
  for (let i = 1; i <= 1800 && !host.match!.state.winner; i++) {
    for (const g of guests) {
      const orders = botCommands(g.match!.state, g.match!.me, 'normal');
      for (const o of orders) expect(cleanCommand(JSON.parse(JSON.stringify(o)), g.match!.me)).toEqual(o);
      g.send(orders);
    }
    host.tick(botCommands(host.match!.state, host.match!.me, 'normal'));
    for (const g of guests) g.advance(() => {});
    if (i % 200 === 0) {
      same();
      expect(isGameState(JSON.parse(JSON.stringify({ ...host.match!.state, events: [] })))).toBe(true);
    }
  }
  const [h, g] = wire();
  host.addLink(h);
  guests[1] = new GuestRoom(g, 'Guest 2', 'today-guest-2-0123456789');
  expect(guests[1].match).toBeTruthy();
  for (let i = 0; i < 200; i++) { host.tick([]); for (const one of guests) one.advance(() => {}); }
  same();
}, 60_000);

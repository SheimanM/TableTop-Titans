import { expect, it } from 'vitest';
import { squeezer } from '../src/net/squeeze';

const pair = (most: number) => {
  const got: string[] = [];
  const sent: number[] = [];
  const to = squeezer(() => {}, (t) => got.push(t), most);
  const from = squeezer((d) => { sent.push(typeof d === 'string' ? d.length : d.byteLength); to.receive(d); }, () => {}, 0);
  return { from, to, got, sent };
};
const long = JSON.stringify(Array.from({ length: 3000 }, (_, i) => ({ id: i, x: i * 1.5, name: 'Größe' })));

it('sends short messages at once and as they are', () => {
  const { from, got } = pair(1e6);
  from.send('hi');
  expect(got).toEqual(['hi']);
});

it('squeezes long ones and keeps everything in turn', async () => {
  const { from, got, sent } = pair(1e6);
  for (const t of ['a', long, 'b', long, 'c']) from.send(t);
  await expect.poll(() => got.length).toBe(5);
  expect(got).toEqual(['a', long, 'b', long, 'c']);
  expect(sent[1]).toBeLessThan(long.length / 4);
  from.send('d');
  expect(got[5]).toBe('d');
});

it('lets nothing in that unpacks into too much, and goes on after that', async () => {
  const { from, got } = pair(20_000);
  from.send(long);
  from.send('still here');
  await expect.poll(() => got).toEqual(['still here']);
});

it('ignores squeezed messages where nobody has any to send, and rubbish', async () => {
  const { from, to, got } = pair(0);
  from.send(long);
  from.send('x');
  to.receive(new ArrayBuffer(9000));
  to.receive(null);
  await expect.poll(() => got.filter(Boolean)).toEqual(['x']);
  expect(got.length).toBe(4); // the rest arrives as nothing, but is counted
});

it('unpacks only a few at a time', async () => {
  const { from, to, got } = pair(1e6);
  let small: unknown;
  const maker = squeezer((d) => { small = d; }, () => {}, 0);
  maker.send(long);
  await expect.poll(() => small).toBeTruthy();
  for (let i = 0; i < 500; i++) to.receive(small);
  from.send('after');
  await expect.poll(() => got.at(-1)).toBe('after');
  expect(got.length).toBe(5);
  to.receive(small); // and there is room again
  await expect.poll(() => got.length).toBe(6);
});

import '../src/sim/today';
import { describe, expect, it } from 'vitest';
import { ASSIST_SECONDS, addUnit, blow, createGame, heroOf, step, type GameState, type Unit } from '../src/sim/game';
import { isGameState } from '../src/net/check';
import { paint } from '../src/view/words';

/** Two against two, far apart, with nothing else on the map. */
function match() {
  const s = createGame(['good', 'good', 'evil', 'evil'], ['edric', 'kiru', 'torrgar', 'bram']);
  s.units = s.units.filter((u) => u.kind === 'hero');
  s.camps.forEach((c) => { c.respawn = 900; });
  s.players.forEach((p, i) => Object.assign(heroOf(s, p.id), { x: i * 12 - 18, z: 60 }));
  return s;
}
const hurt = (s: GameState, by: Unit, t: Unit, n: number) => { blow(by, t, n); step(s); };
const counts = (s: GameState) => s.players.map((p) => `${p.kills}/${p.deaths}/${p.assists}`);

describe('the scoreboard', () => {
  it('gives an assist to a teammate who hurt the fallen shortly before', () => {
    const s = match();
    const [a, b, c] = [0, 1, 2].map((i) => heroOf(s, i));
    hurt(s, a, c, 10);
    hurt(s, b, c, 1e5);
    expect(counts(s)).toEqual(['0/0/1', '1/0/0', '0/1/0', '0/0/0']);
    expect(s.players[2].lately).toEqual([0, 0, 0, 0]);
    expect(isGameState(JSON.parse(JSON.stringify({ ...s, events: [] })))).toBe(true);
  });
  it('forgets who hurt them after a while', () => {
    const s = match();
    const [a, b, c] = [0, 1, 2].map((i) => heroOf(s, i));
    hurt(s, a, c, 10);
    for (let i = 0; i < ASSIST_SECONDS * 20 + 1; i++) step(s);
    hurt(s, b, c, 1e5);
    expect(counts(s)[0]).toBe('0/0/0');
  });
  it('gives an assist for healing or shielding whoever gets the kill', () => {
    const s = match();
    const [a, b, c] = [0, 1, 2].map((i) => heroOf(s, i));
    Object.assign(b, { x: a.x + 4, z: a.z });
    s.players[0].spells.e = 1;
    step(s, [{ player: 0, type: 'cast', spell: 'e', x: b.x, z: b.z }]);
    for (let i = 0; i < 30; i++) step(s);
    hurt(s, b, c, 1e5);
    expect(counts(s)[0]).toBe('0/0/1');
  });
  it('gives assists, and no kill, when something else ends a warden', () => {
    const s = match();
    const [a, , c] = [0, 1, 2].map((i) => heroOf(s, i));
    hurt(s, a, c, 10);
    hurt(s, addUnit(s, 'goblin', 'neutral', null, { x: 80, z: 60 }), c, 1e5);
    expect(counts(s)).toEqual(['0/0/1', '0/0/0', '0/1/0', '0/0/0']);
  });
  it('counts soldiers, mercenaries and workers a warden or its creature finishes off', () => {
    const s = match();
    const a = heroOf(s, 0);
    const foe = (kind: 'footman' | 'mauler' | 'worker', team: 'good' | 'evil' | 'neutral' = 'evil') => addUnit(s, kind, team, team === 'evil' ? 2 : null, { x: 0, z: 60 });
    hurt(s, a, foe('footman'), 1e5);
    hurt(s, a, foe('mauler'), 1e5);
    hurt(s, a, foe('worker'), 1e5);
    expect([s.players[0].soldiers, s.players[0].workers]).toEqual([2, 1]);
    hurt(s, addUnit(s, 'wolf', 'good', 0, { x: 0, z: 60 }), foe('footman'), 1e5);
    expect(s.players[0].soldiers).toBe(3);
    // Neither what their soldiers do, nor the guards of a camp.
    hurt(s, addUnit(s, 'archer', 'good', 0, { x: 0, z: 60 }), foe('footman'), 1e5);
    const guard = foe('mauler', 'neutral');
    guard.camp = 0;
    hurt(s, a, guard, 1e5);
    expect([s.players[0].soldiers, s.players[0].workers]).toEqual([3, 1]);
  });
});

describe('the colors of the stats', () => {
  const marks = (text: string) => [...paint(text).matchAll(/<span class="is-(\w+)">([^<]*)<\/span>/g)].map((m) => `${m[1]}: ${m[2]}`);
  it.each([
    ['+10 AD, +25 AP, +20 armor, +15 MR, +10% walking speed, +6% attack speed, +150 health', ['physical: +10 AD', 'magical: +25 AP', 'armor: +20 armor', 'resist: +15 MR', 'speed: +10% walking speed', 'haste: +6% attack speed']],
    ['Physical damage 60 / 100 (+45% bonus AD +20% AP, now +8.5), slows by 25% and stops. 45 mana, 7 / 6.5 s wait', ['physical: Physical damage 60 / 100', 'physical: +45% bonus AD', 'magical: +20% AP', 'speed: slows by 25%', 'cooldown: 7 / 6.5 s wait']],
    ['8 / 13 (+7% AP, now +1.4) more each second', ['magical: 8 / 13', 'magical: +7% AP']],
    ['Heals 70 / 105 (+80% bonus AD, now +8)', ['physical: +80% bonus AD']],
    ['You take 20% less physical damage and 15% less magical damage', ['armor: 20% less physical damage', 'resist: 15% less magical damage']],
    ['Abilities cool down 10% sooner. Attack 15% faster', ['cooldown: cool down 10% sooner', 'haste: Attack 15% faster']],
    ['Only the warden map trap', []],
  ])('%s', (text, want) => expect(marks(text)).toEqual(want));
  it('keep text from becoming HTML', () => expect(paint('<b>"AD"</b>')).toBe('&#60;b&#62;&#34;<span class="is-physical">AD</span>&#34;&#60;/b&#62;'));
});

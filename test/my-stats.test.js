import test from 'node:test';
import assert from 'node:assert/strict';
import { addGame, countyStats, guessStats, readStats, streaks } from '../js/my-stats.js';
import { addDays, dayOf } from '../js/scoring.js';

const round = (church, km, points) => ({ church, km, points });
const game = (id, over = {}) => ({ id, level: 'easy', rounds: [round('aa', 5, 4500), round('bb', 20, 3300), round('cc', null, 0), round('dd', 10, 4000), round('ee', 100, 600)], ...over });
const row = (from, n) => Array.from({ length: n }, (_, i) => addDays(from, i));

test('a finished game is counted once', () => {
  let stats = readStats(null);
  assert.equal(addGame(stats, game('g1')), true);
  assert.equal(addGame(stats, game('g1')), false);
  // The same after a reload.
  stats = readStats(JSON.parse(JSON.stringify(stats)));
  assert.equal(addGame(stats, game('g1')), false);
  assert.equal(addGame(stats, game('g2', { rounds: [round('aa', 1, 4900)] })), true);
  assert.deepEqual(stats.levels, { easy: { n: 2, sum: 17300, best: 12400 } });
  assert.equal(addGame(stats, game('g3', { level: 'daily', day: '2026-12-26' })), true);
  assert.equal(stats.levels.daily.n, 1);
  assert.deepEqual(stats.days, ['2026-12-26']);
});

test('a round without a pin is left out of the distances', () => {
  const stats = readStats(null);
  assert.deepEqual(guessStats(stats), { n: 0, average: null, near: 0, best: null });
  addGame(stats, game('g1'));
  assert.deepEqual(guessStats(stats), { n: 4, average: 135 / 4, near: 2, best: { church: 'aa', km: 5 } });
  assert.equal(stats.churches.cc, undefined);
});

test('counties need three guesses', () => {
  const stats = readStats(null);
  const county = (id) => ({ aa: 'kaunas', bb: 'kaunas', dd: 'utena', ee: 'utena' })[id];
  addGame(stats, game('g1'));
  assert.deepEqual(countyStats(stats, county), { best: null, worst: null });
  addGame(stats, game('g2', { rounds: [round('aa', 1, 5000), round('unknown', 1, 5000)] }));
  assert.equal(countyStats(stats, county).best.county, 'kaunas');
  assert.equal(countyStats(stats, county).worst, null);
  addGame(stats, game('g3', { rounds: [round('dd', 200, 100)] }));
  const { best, worst } = countyStats(stats, county);
  assert.equal(best.county, 'kaunas'); assert.equal(worst.county, 'utena');
  assert.equal(Math.round(worst.average), Math.round((4000 + 600 + 100) / 3));
});

test('streaks: today, yesterday and missed days', () => {
  assert.deepEqual(streaks([], '2026-12-26'), { current: 0, longest: 0, playedToday: false });
  const days = row('2026-12-23', 4); // 23 to 26
  assert.deepEqual(streaks(days, '2026-12-26'), { current: 4, longest: 4, playedToday: true });
  assert.deepEqual(streaks(days, '2026-12-27'), { current: 4, longest: 4, playedToday: false }); // still alive
  assert.deepEqual(streaks(days, '2026-12-28'), { current: 0, longest: 4, playedToday: false }); // missed the 27th
  assert.deepEqual(streaks([...days, '2026-12-28'], '2026-12-28'), { current: 1, longest: 4, playedToday: true });
  assert.equal(streaks(['2026-12-25', '2026-12-23', '2026-12-24'], '2026-12-25').current, 3, 'in any order');
});

test('streaks: ends of months and years, leap days and clock changes', () => {
  for (const [from, n] of [['2026-12-28', 10], ['2027-02-25', 8], ['2028-02-26', 7], ['2027-03-25', 7], ['2026-10-22', 7], ['2027-10-28', 6]]) {
    const days = row(from, n);
    assert.equal(new Set(days).size, n);
    assert.deepEqual(streaks(days, days.at(-1)), { current: n, longest: n, playedToday: true }, from);
  }
  assert.ok(row('2028-02-26', 7).includes('2028-02-29'));
});

test('the day changes at midnight in Lithuania, in summer and winter and when the clocks change', () => {
  const at = (utc) => dayOf(new Date(utc));
  assert.equal(at('2026-12-26T21:59:59Z'), '2026-12-26'); assert.equal(at('2026-12-26T22:00:00Z'), '2026-12-27');
  assert.equal(at('2027-07-01T20:59:59Z'), '2027-07-01'); assert.equal(at('2027-07-01T21:00:00Z'), '2027-07-02');
  // Spring: 28 March 2027 has 23 hours. Autumn: 31 October 2027 has 25.
  assert.equal(at('2027-03-27T22:00:00Z'), '2027-03-28'); assert.equal(at('2027-03-28T20:59:59Z'), '2027-03-28'); assert.equal(at('2027-03-28T21:00:00Z'), '2027-03-29');
  assert.equal(at('2027-10-30T21:00:00Z'), '2027-10-31'); assert.equal(at('2027-10-31T21:59:59Z'), '2027-10-31'); assert.equal(at('2027-10-31T22:00:00Z'), '2027-11-01');
  // Played every evening at 23:30 through both changes: no day is lost or counted twice.
  for (const [start, hours] of [['2027-03-26T21:30:00Z', [0, 24, 47, 71]], ['2027-10-29T20:30:00Z', [0, 24, 49, 73]]]) {
    const days = hours.map((h) => dayOf(new Date(Date.parse(start) + h * 3_600_000)));
    assert.equal(streaks(days, days.at(-1)).current, 4, days.join());
  }
});

test('damaged data is left out and never throws', () => {
  const empty = { levels: {}, churches: {}, days: [], ids: [] };
  for (const raw of [null, undefined, 5, 'x', [], [1], true, { levels: 5, churches: [], days: {}, ids: 'x' }, { levels: { easy: null, wrong: { n: 1, sum: 1, best: 1 }, hard: { n: -1, sum: 5, best: 1 }, daily: { n: 1, sum: 99999, best: 5 } }, churches: { aa: 7, '__proto__x': { n: 1 }, bb: { n: 1, points: 'x', km: 1, best: 1 } }, days: ['2026-13-45', 5, null, 'today'], ids: [5] }])
    assert.deepEqual(readStats(raw), empty);
  const good = { levels: { easy: { n: 1, sum: 5, best: 5 }, hard: 'x' }, churches: { aa: { n: 1, points: 5, km: 3, best: 3, near: 9 } }, days: ['2026-12-26', '2026-12-26', 'x'], ids: ['g1', 4] };
  assert.deepEqual(readStats(good), { levels: { easy: good.levels.easy }, churches: { aa: { ...good.churches.aa, near: 1 } }, days: ['2026-12-26'], ids: ['g1'] });
});

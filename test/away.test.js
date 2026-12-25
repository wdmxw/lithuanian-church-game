import test from 'node:test';
import assert from 'node:assert/strict';
import { awayTimes, comeBack, leave, MAX_AWAY } from '../js/away.js';

test('each absence during a round is noted', () => {
  const r = { startedAt: 1000, done: false, away: [] };
  assert.equal(leave(r, 5000), true);
  assert.equal(leave(r, 6000), false); // still away, for example after a reload
  assert.equal(comeBack(r, 17000), true);
  assert.equal(comeBack(r, 18000), false);
  leave(r, 20000); comeBack(r, 22999); // too short
  leave(r, 30000); comeBack(r, 33000);
  assert.deepEqual(r, { startedAt: 1000, done: false, away: [12000, 3000] });
});

test('nothing is noted outside a round', () => {
  for (const r of [undefined, { startedAt: null, done: false }, { startedAt: 1, done: true, away: [] }, { startedAt: 1, done: false }]) {
    assert.equal(leave(r, 5000), false); assert.equal(comeBack(r, 50000), false);
  }
});

test('what is sent', () => {
  assert.deepEqual(awayTimes([{ away: [4000] }, { away: [] }, {}]), { rounds: [[4000], [], null], more: 0 });
  const long = awayTimes(Array(5).fill({ away: Array(20).fill(3000) }));
  assert.equal(long.rounds.flat().length, MAX_AWAY); assert.equal(long.more, 70);
});

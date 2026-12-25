import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FOUND_KM, addFound, filterFound, inRound, plain, progress, readFound } from '../js/collection.js';
import { LEVELS } from '../js/scoring.js';

const read = (path) => JSON.parse(fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const { churches } = read('data/churches.json');
const info = read('data/church-info.json');

test('a church is found within 10 km and stays found', () => {
  const found = {};
  assert.equal(FOUND_KM, 10);
  assert.equal(addFound(found, 'aa', null, '2026-12-26'), false, 'no pin');
  assert.equal(addFound(found, 'aa', 10.001, '2026-12-26'), false);
  assert.deepEqual(found, {});
  assert.equal(addFound(found, 'aa', 10, '2026-12-26'), true);
  assert.equal(addFound(found, 'aa', 3, '2026-12-27'), true, 'a better guess');
  assert.deepEqual(found, { aa: { date: '2026-12-26', km: 3 } }, 'the first day and the best distance');
  assert.equal(addFound(found, 'aa', 5, '2026-12-28'), false);
  assert.equal(addFound(found, 'aa', 300, '2026-12-28'), false);
  assert.deepEqual(readFound(JSON.parse(JSON.stringify(found))), found);
});

test('progress counts every church and tells only the number of the missing ones', () => {
  const none = progress(churches, {});
  assert.equal(none.all, churches.length); assert.equal(none.found.length, 0);
  assert.equal(Object.values(none.left).reduce((a, b) => a + b), churches.length);
  assert.deepEqual(Object.keys(none.left), Object.keys(LEVELS));
  const easy = churches.find((c) => c.level === 'easy');
  const one = progress(churches, { [easy.id]: { date: '2026-12-26', km: 1 }, removed1: { date: '2026-12-26', km: 1 } });
  assert.deepEqual(one.found, [easy]); assert.equal(one.left.easy, none.left.easy - 1); assert.equal(one.left.hard, none.left.hard);
  assert.ok(Object.values(one.left).every(Number.isInteger));
});

test('searching and filtering', () => {
  assert.equal(plain('Šv. Onos'), 'sv onos'); assert.equal(plain('St. Anne’s,  Vilnius'), 'st annes vilnius');
  const names = (filter) => filterFound(churches, info, filter).map((c) => c.id);
  assert.equal(names({}).length, churches.length);
  assert.deepEqual(names({ text: 'sv onos vilnius' }), names({ text: 'St. Anne Vilnius' }));
  assert.equal(names({ text: 'Stelmuže' }).length, 1);
  assert.deepEqual(names({ text: 'nothing like this' }), []);
  const vilnius = names({ county: 'vilnius' });
  assert.ok(vilnius.length > 20 && vilnius.length < churches.length);
  const both = names({ county: 'vilnius', style: 'baroque' });
  assert.ok(both.length > 0 && both.every((id) => vilnius.includes(id) && info.churches[id].styles.includes('baroque')));
  assert.equal(filterFound(churches, { churches: {}, municipalities: {}, counties: {}, styles: {} }).length, churches.length, 'without the file');
});

test('the collection is closed only in the middle of a round', () => {
  const now = 1_000_000;
  const game = (limit, ...rounds) => ({ limit, rounds });
  const done = { done: true, startedAt: 5 }, next = { done: false, startedAt: null }, live = { done: false, startedAt: now - 20_000 };
  assert.equal(inRound(null), false); assert.equal(inRound({}), false); assert.equal(inRound({ rounds: [null] }), false);
  assert.equal(inRound(game(0, done, next), now), false); assert.equal(inRound(game(0, done, done), now), false);
  assert.equal(inRound(game(0, done, live), now), true); assert.equal(inRound(game(30, live, next), now), true);
  assert.equal(inRound(game(10, live, next), now), false, 'the time ran out');
});

test('damaged data is left out and never throws', () => {
  for (const raw of [null, undefined, 7, 'x', [], [{ date: '2026-12-26', km: 1 }], { aa: null, bb: { date: 'x', km: 1 }, cc: { date: '2026-12-26', km: -1 }, dd: { date: '2026-12-26', km: 50 }, ee: { date: '2026-12-26' }, 'A B': { date: '2026-12-26', km: 1 } }]) assert.deepEqual(readFound(raw), {});
  assert.deepEqual(readFound({ aa: { date: '2026-12-26', km: 1, more: 1 }, bb: 5 }), { aa: { date: '2026-12-26', km: 1 } });
});

test('every church has a small photo for its card, and there are no others', () => {
  const files = churches.map((c) => c.photos[0].file.replace(/\.\w+$/, '.webp')).sort();
  assert.deepEqual(fs.readdirSync(new URL('../photos-small/', import.meta.url)).sort(), files);
});

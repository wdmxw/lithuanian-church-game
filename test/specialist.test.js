import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DAILY, SPECIALIST, addDays, buildEntry, chooseByTier, dailyChurches, distanceKm, isOnLevel, nextStep, points, scoreGuess, seeded, tierOf } from '../js/scoring.js';
import { inRound } from '../js/collection.js';

const read = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}.json`, import.meta.url))).churches;
const churches = read('churches');
const own = read('specialist');
const all = [...churches, ...own];
/** Plays by the rules. km: how far north of the church each guess is, null = no pin. */
function play(km, random = seeded('game')) {
  let step = { tier: SPECIALIST.tier, limit: SPECIALIST.limit };
  const rounds = [], steps = [];
  for (const d of km) {
    const c = chooseByTier(all, step.tier, rounds.map((r) => r.church), [], random);
    const guess = d === null ? null : [+(c.lat + d / 111.195).toFixed(5), c.lng];
    rounds.push({ church: c.id, guess, ms: step.limit * 1000 });
    steps.push(`${step.tier}/${step.limit}`);
    step = nextStep(step, scoreGuess(guess, c, 'specialist').points);
  }
  return { raw: { id: 'abcdef0123456789', name: 'Ona', level: 'specialist', limit: 25, rounds }, steps: steps.join(' ') };
}

test('150 new churches, each with its own 360° view, and none of them elsewhere', () => {
  assert.equal(own.length, 150);
  const ids = new Set(churches.map((c) => c.id)), panos = new Set(churches.map((c) => c.pano.id));
  for (const c of own) {
    assert.ok(/^[a-z0-9]{8}$/.test(c.id) && !ids.has(c.id), c.name); ids.add(c.id);
    assert.ok(c.level === 'specialist' && c.tier >= 2 && c.tier <= 5 && !c.photos, c.name);
    assert.ok(c.lat > 53.88 && c.lat < 56.46 && c.lng > 20.9 && c.lng < 26.9, `${c.name} is outside Lithuania`);
    assert.ok(c.name && c.town && /^https:\/\/lt\.wikipedia\.org\//.test(c.wiki), c.name);
    const { id, lat, lng, h, t, z = 0.4 } = c.pano;
    assert.ok(/^[\w-]{22}$/.test(id) && !panos.has(id), `${c.name}: 360° id`); panos.add(id);
    assert.ok(distanceKm([lat, lng], [c.lat, c.lng]) < 0.15, `${c.name}: the 360° view is too far away`);
    assert.ok(h >= 0 && h <= 360 && t >= -90 && t <= 90 && z >= 0.4 && z <= 3, c.name);
    assert.ok(churches.every((o) => distanceKm([o.lat, o.lng], [c.lat, c.lng]) > 0.05), `${c.name} is in the game already`);
  }
  for (const tier of [2, 3, 4, 5]) assert.ok(own.filter((c) => c.tier === tier).length >= 25, `tier ${tier}`);
  assert.equal(all.filter((c) => isOnLevel(c, 'specialist')).length, 150 + churches.filter((c) => c.level === 'hard').length);
  for (const level of ['easy', 'medium', 'hard']) assert.ok(own.every((c) => !isOnLevel(c, level)));
});

test('the points fall steeply after 100 m', () => {
  assert.deepEqual([0, 0.05, 0.075, 0.1, 0.5, 1, 2, 5, 10, 25].map((km) => points(km, 'specialist')), [5000, 5000, 4938, 4877, 4412, 3894, 3033, 1433, 410, 10]);
  for (let km = 0; km < 30; km += 0.01) assert.ok(points(km, 'specialist') >= points(km + 0.01, 'specialist'));
  assert.equal(points(1, 'hard'), points(1));
});

test('good guesses make it harder and faster, bad ones easier and slower', () => {
  assert.equal(play([0, 0, 0, 0, 0]).steps, '2/25 3/21 4/17 5/13 5/10');
  assert.equal(play([null, null, null, 0, 0]).steps, '2/25 1/25 1/25 1/25 2/21');
  assert.equal(play([5, 5, 0, 20, 5]).steps, '2/25 2/25 2/25 3/21 2/25');
  assert.deepEqual([3000, 2999, 1000, 999].map((p) => nextStep({ tier: 3, limit: 17 }, p)), [{ tier: 4, limit: 13 }, { tier: 3, limit: 17 }, { tier: 3, limit: 17 }, { tier: 2, limit: 21 }]);
});

test('seen churches come back as late as possible', () => {
  const seen = [];
  const tier5 = all.filter((c) => tierOf(c) === 5 && isOnLevel(c, 'specialist')).length;
  for (let i = 0; i < tier5; i++) seen.push(chooseByTier(all, 5, [], seen).id);
  assert.equal(new Set(seen).size, tier5);
  assert.equal(chooseByTier(all, 5, [], seen).id, seen[0]);
  assert.equal(chooseByTier(all, 5, [seen[0]], seen).id, seen[1]);
});

test('only games that followed the rules are accepted', () => {
  assert.equal(buildEntry(play([0, 0, 0, 0, 0]).raw, all).score, 25000);
  for (let i = 0; i < 200; i++) { const r = seeded(`km ${i}`); buildEntry(play(Array.from({ length: 5 }, () => (r() < 0.2 ? null : r() ** 3 * 20)), r).raw, all); }
  // Around each limit, where one point decides the next tier.
  for (let i = 0; i < 400; i++) { const r = seeded(`edge ${i}`); buildEntry(play([2.04, 2.04, 5.9, 5.9, 5.9].map((km) => km + (r() - 0.5) * 0.02), r).raw, all); }
  const bad = (change, message) => { const { raw } = play([0, 0, 0, 0, 0]); change(raw); assert.throws(() => buildEntry(raw, all), message); };
  bad((r) => { r.rounds[4].ms = 10_001; }, /Invalid round time/); // the fifth round had 10 seconds
  bad((r) => { r.rounds.reverse(); }, /not the right churches/);
  bad((r) => { r.rounds[1].guess = null; }, /not the right churches/); // the next one would have been easier
  bad((r) => { r.limit = 0; }, /Unknown time limit/);
  bad((r) => { r.level = 'hard'; r.limit = 30; }, /does not belong to this level/);
  bad((r) => { r.rounds[0].church = churches.find((c) => c.level === 'easy').id; }, /does not belong to this level/);
});

test('the daily challenge does not notice the new churches', () => {
  for (let i = 0; i < 400; i++) { const day = addDays(DAILY.from, i); assert.deepEqual(dailyChurches(all, day).map((c) => c.id), dailyChurches(churches, day).map((c) => c.id)); }
});

test('each round has its own time', () => {
  const game = { limit: 25, rounds: [{ done: true, startedAt: 1, limit: 25 }, { done: false, startedAt: 1000, limit: 10 }] };
  assert.equal(inRound(game, 10_999), true);
  assert.equal(inRound(game, 11_000), false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DAILY, HARD_MAX, HARD_MIN, HINT_KM, LEVELS, MAX_ENTRIES, MAX_POINTS, addDays, addEntry, buildEntry, chooseChurches, dailyChurches, dayOf, distanceKm, hintCircle, isOnLevel, nameTaken, newResults, points, scoreGuess, seeded } from '../js/scoring.js';
import { panoLink, panoSrc } from '../js/pano.js';
import { githubRepo } from '../js/config.js';
import { parseIssue } from '../scripts/process-scores.mjs';
import { createServer } from '../server.mjs';

const { churches } = JSON.parse(fs.readFileSync(new URL('../data/churches.json', import.meta.url)));
const onLevel = (level) => churches.filter((c) => c.level === level);
const result = (over = {}) => ({
  id: 'abcdef0123456789', name: 'Ona', level: 'easy', limit: 0,
  rounds: onLevel('easy').slice(0, 5).map((c) => ({ church: c.id, guess: [c.lat, c.lng], ms: 1000 })), ...over,
});

test('distance and points', () => {
  const km = distanceKm([54.6872, 25.2797], [54.8985, 23.9036]); // Vilnius to Kaunas
  assert.ok(km > 88 && km < 95, String(km));
  assert.equal(points(0), MAX_POINTS);
  assert.equal(points(0.1), MAX_POINTS);
  assert.equal(points(46.6), Math.round(5000 / Math.E));
  assert.ok(points(10) > points(11));
  assert.equal(points(5000), 0);
  assert.equal(scoreGuess(null, churches[0]).points, 0);
});

test('church data is complete', () => {
  const ids = new Set();
  const files = new Set();
  const panoIds = new Set();
  for (const c of churches) {
    assert.ok(c.id && !ids.has(c.id), c.name); ids.add(c.id);
    assert.ok(c.lat > 53.88 && c.lat < 56.46 && c.lng > 20.9 && c.lng < 26.9, `${c.name} is outside Lithuania`);
    assert.ok(c.name && c.town && /^https:\/\//.test(c.wiki), c.name);
    assert.ok(c.photos.length >= 1, c.name);
    const { id, lat, lng, h, t, z = 0.4 } = c.pano ?? {};
    assert.ok(typeof id === 'string' && /^[\w.-]{20,}$/.test(id) && !panoIds.has(id), `${c.name}: 360° id`); panoIds.add(id);
    assert.ok(distanceKm([lat, lng], [c.lat, c.lng]) < 0.15, `${c.name}: the 360° view is too far away`);
    assert.ok(h >= 0 && h <= 360 && t >= -90 && t <= 90 && z >= 0.4 && z <= 3, `${c.name}: 360° direction`);
    for (const p of c.photos) {
      assert.ok(!files.has(p.file)); files.add(p.file);
      assert.ok(fs.statSync(new URL(`../photos/${p.file}`, import.meta.url)).size > 20_000, p.file);
      assert.ok(p.author && p.licence && /^https:\/\/commons\.wikimedia\.org\//.test(p.page), p.file);
    }
  }
  for (const level of Object.keys(LEVELS)) {
    const list = onLevel(level);
    assert.ok(list.length >= 25 && new Set(list.map((c) => c.town)).size >= 10, level);
  }
  assert.ok(churches.every((c) => Object.hasOwn(LEVELS, c.level)));
  assert.deepEqual(fs.readdirSync(new URL('../photos/', import.meta.url)).filter((f) => !files.has(f)), []);
});

test('360° addresses', () => {
  const pano = { id: 'AbC-123_x.', lat: 54.5, lng: 24.25, h: 90, t: 7 };
  assert.equal(panoSrc(pano), 'https://www.google.com/maps/embed?pb=!4v1!6m8!1m7!1sAbC-123_x.!2m2!1d54.5!2d24.25!3f90!4f7!5f0.4');
  assert.ok(panoSrc({ ...pano, z: 2 }).endsWith('!4f7!5f2'));
  assert.match(panoLink(pano), /^https:\/\/www\.google\.com\/maps\/.*pano=AbC-123_x\.$/);
});

test('the hint circle always holds the church, but not in its middle', () => {
  let near = 0;
  for (const c of churches) for (let i = 0; i < 50; i++) {
    const circle = hintCircle(c);
    const km = distanceKm([circle.lat, circle.lng], [c.lat, c.lng]);
    assert.ok(circle.km === HINT_KM && km < HINT_KM * 0.9, `${c.name}: ${km}`);
    near += km < 5;
  }
  assert.ok(near / (churches.length * 50) < 0.05);
});

test('games have five churches, spread out and not repeated', () => {
  const make = (n, town) => Array.from({ length: n }, (_, i) => ({ id: town + i, town, level: 'easy' }));
  assert.equal(new Set(chooseChurches(make(9, 'Vilnius'), 'easy')).size, 5); // one town only
  const pool = [...make(20, 'Vilnius'), ...make(3, 'Kaunas'), ...make(1, 'Nida'), ...make(1, 'Trakai')];
  for (let i = 0; i < 200; i++) {
    const g = chooseChurches(pool, 'easy');
    assert.equal(new Set(g).size, 5);
    assert.ok(g.filter((c) => c.town === 'Vilnius').length <= 2);
  }
  const many = Array.from({ length: 30 }, (_, i) => ({ id: `c${i}`, town: `t${i}`, level: 'easy' }));
  const recent = many.slice(0, 20).map((c) => c.id);
  for (let i = 0; i < 100; i++) assert.ok(chooseChurches(many, 'easy', recent).every((c) => !recent.includes(c.id)));
});

test('a hard game has one to four hard churches', () => {
  const hardIn = (g) => g.filter((c) => c.level === 'hard').length;
  const check = (g) => {
    assert.equal(new Set(g).size, 5);
    assert.ok(hardIn(g) >= HARD_MIN && hardIn(g) <= HARD_MAX, String(hardIn(g)));
  };
  const seen = new Set();
  const places = new Set();
  for (let i = 0; i < 3000; i++) {
    const g = chooseChurches(churches, 'hard');
    check(g); seen.add(hardIn(g));
    if (hardIn(g) === 1) places.add(g.findIndex((c) => c.level === 'hard'));
  }
  assert.deepEqual([...seen].sort(), [1, 2, 3, 4]);
  assert.equal(places.size, 5); // a single hard church can come in any round
  // Also when all the hard churches, or all the others, were played recently.
  const ids = (hard) => churches.filter((c) => (c.level === 'hard') === hard).map((c) => c.id);
  for (let i = 0; i < 100; i++) {
    const few = chooseChurches(churches, 'hard', ids(true)); check(few); assert.equal(hardIn(few), HARD_MIN);
    const most = chooseChurches(churches, 'hard', ids(false)); check(most); assert.equal(hardIn(most), HARD_MAX);
    for (const level of ['easy', 'medium']) assert.ok(chooseChurches(churches, level).every((c) => isOnLevel(c, level)));
  }
});

test('results are re-scored and a sent total is ignored', () => {
  const e = buildEntry(result({ score: 999999, name: '  Ona\u0000  \u202eB ' }), churches);
  assert.equal(e.score, 25000);
  assert.equal(e.name, 'Ona B');
  assert.equal(e.timeMs, 5000);
  const far = result(); far.rounds[0].guess = null;
  assert.equal(buildEntry(far, churches).score, 20000);
});

test('bad results are refused', () => {
  const bad = (over, re) => assert.throws(() => buildEntry(result(over), churches), re);
  bad({ name: '' }, /Name/); bad({ name: 'x'.repeat(21) }, /Name/);
  for (const level of [undefined, 'constructor', ['easy']]) bad({ level }, /Unknown level/);
  // Each level takes its own churches and the easier ones, never harder ones.
  const from = (own, level) => ({ level, rounds: onLevel(own).slice(0, 5).map((c) => ({ church: c.id, guess: null, ms: 1 })) });
  const levels = Object.keys(LEVELS);
  levels.forEach((own, i) => levels.forEach((level, j) => {
    if (i <= j) assert.equal(buildEntry(result(from(own, level)), churches).level, level); else bad(from(own, level), /this level/);
  }));
  assert.deepEqual(levels.map((l) => churches.filter((c) => isOnLevel(c, l)).length), [onLevel('easy').length, churches.length - onLevel('hard').length, churches.length]);
  bad({ limit: 7 }, /limit/); bad({ id: '../x' }, /id/);
  bad({ rounds: result().rounds.slice(1) }, /5 rounds/);
  bad({ rounds: Array(5).fill(result().rounds[0]) }, /twice/);
  bad({ rounds: result().rounds.map((r) => ({ ...r, guess: ['1', 2] })) }, /guess/);
  bad({ rounds: result().rounds.map((r) => ({ ...r, ms: -1 })) }, /time/);
  bad({ limit: 10, rounds: result().rounds.map((r) => ({ ...r, ms: 11000 })) }, /time/);
  for (const v of [null, [], 'x', 3]) assert.throws(() => buildEntry(v, churches));
});

test('leaderboard order, duplicates and size on each level', () => {
  const board = { entries: [] };
  const mk = (i, score, timeMs, level = 'easy') => ({ id: `id${i}`, score, timeMs, level, date: '2026-01-01' });
  addEntry(board, mk(0, 1, 9, 'hard'));
  addEntry(board, mk(1, 100, 9)); addEntry(board, mk(2, 200, 9)); addEntry(board, mk(3, 200, 5));
  assert.equal(addEntry(board, mk(3, 900, 1)), false);
  assert.deepEqual(board.entries.map((e) => e.id), ['id3', 'id2', 'id1', 'id0']);
  for (let i = 10; i < MAX_ENTRIES + 50; i++) addEntry(board, mk(i, 50, i));
  assert.equal(board.entries.length, MAX_ENTRIES + 1);
  assert.equal(board.entries.at(-1).id, 'id0'); // a full easy leaderboard does not push out a hard result
});

test('GitHub issue text', () => {
  const body = `Hello\r\n\r\n\`\`\`json\r\n${JSON.stringify(result())}\r\n\`\`\`\r\n`;
  assert.equal(parseIssue(body, churches).score, 25000);
  for (const b of [null, '', 'hi', '```json\n{oops\n```', 'x'.repeat(30000)]) assert.throws(() => parseIssue(b, churches));
});

test('repository is worked out from the address', () => {
  const at = (hostname, pathname) => githubRepo({ hostname, pathname });
  assert.equal(at('ona.github.io', '/churches/'), 'ona/churches');
  assert.equal(at('ona.github.io', '/churches/index.html'), 'ona/churches');
  assert.equal(at('ona.github.io', '/'), 'ona/ona.github.io');
  assert.equal(at('localhost', '/'), null);
});

test('local server saves results and protects files', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'church-'));
  const boardFile = path.join(dir, 'leaderboard.json');
  fs.writeFileSync(boardFile, '{"entries":[]}');
  const server = createServer({ boardFile });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); server.closeAllConnections(); fs.rmSync(dir, { recursive: true }); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = (body, type = 'application/json') => fetch(`${url}/api/scores`, { method: 'POST', headers: { 'Content-Type': type }, body });

  assert.equal((await fetch(url)).status, 200);
  assert.equal((await fetch(`${url}/data/churches.json`)).status, 200);
  for (const p of ['/..%2f..%2fpackage.json', '/%2e%2e%5cx', '/.gitignore', '/.github/workflows/leaderboard.yml', '/nope']) {
    assert.equal((await fetch(url + p)).status, 404, p);
  }
  const many = await Promise.all(Array.from({ length: 12 }, (_, i) => post(JSON.stringify(result({ id: `player${String(i).padStart(8, '0')}` })))));
  assert.ok(many.every((r) => r.status === 200));
  assert.equal(JSON.parse(fs.readFileSync(boardFile)).entries.length, 12);
  assert.equal((await post('{}')).status, 400);
  assert.equal((await post('nonsense')).status, 400);
  assert.equal((await post(JSON.stringify(result()), 'text/plain')).status, 415);
  assert.equal(JSON.parse(fs.readFileSync(boardFile)).entries.length, 12);
});

test('the daily challenge follows its rules every day', () => {
  let hard = 0, first = 0;
  const last = new Map();
  const seen = new Set();
  const days = 1500;
  for (let i = 0; i < days; i++) {
    const day = addDays(DAILY.from, i);
    const g = dailyChurches(churches, day);
    assert.equal(new Set(g).size, 5, day);
    const famous = g.filter((c) => c.famous);
    assert.equal(famous.length, 1, day); assert.ok(g.indexOf(famous[0]) < 2, day);
    const count = (level) => g.filter((c) => c.level === level && !c.famous).length;
    assert.ok(count('medium') >= 2 && count('hard') <= 1, day);
    const towns = {}; for (const c of g) assert.ok((towns[c.town] = (towns[c.town] ?? 0) + 1) <= 2, day);
    for (const c of g) { assert.ok(!last.has(c) || i - last.get(c) >= 4, `${day}: ${c.name} again`); last.set(c, i); seen.add(c); }
    hard += count('hard'); first += g[0] === famous[0];
  }
  assert.ok(Math.abs(hard / days - 1 / 3) < 0.04, String(hard / days));
  assert.ok(Math.abs(first / days - 0.5) < 0.05);
  assert.equal(seen.size, churches.length);
  // The same for everyone: whichever day is asked for first, and whatever order the list is in.
  const day = addDays(DAILY.from, 40);
  assert.deepEqual(dailyChurches([...churches].reverse(), day).map((c) => c.id), dailyChurches(churches, day).map((c) => c.id));
  for (const bad of ['2020-01-01', '2027-13-45', 'x', undefined]) assert.equal(dailyChurches(churches, bad), null);
  // The hint circle too.
  assert.deepEqual(hintCircle(churches[0], seeded('a')), hintCircle(churches[0], seeded('a')));
});

test('daily results: right churches, right day, one per name', () => {
  // Midnight in Lithuania is 22:00 UTC in winter.
  assert.equal(dayOf(new Date('2026-12-24T21:59:00Z')), '2026-12-24');
  assert.equal(dayOf(new Date('2026-12-24T22:00:00Z')), '2026-12-25');
  const now = new Date('2026-12-28T12:00:00Z');
  const make = (day, over = {}) => ({ id: 'dailydaily001', name: 'Ona', level: 'daily', day, limit: 60, rounds: dailyChurches(churches, day).map((c) => ({ church: c.id, guess: [c.lat, c.lng], ms: 1000 })), ...over });
  const e = buildEntry(make('2026-12-28'), churches, now);
  assert.equal(e.score, 25000); assert.equal(e.day, '2026-12-28');
  assert.equal(buildEntry(make('2026-12-27'), churches, now).day, '2026-12-27');
  const bad = (raw, re) => assert.throws(() => buildEntry(raw, churches, now), re);
  bad(make('2026-12-26'), /over/); bad(make('2026-12-29'), /over/); bad({ ...make('2026-12-28'), day: undefined }, /over/);
  bad(make('2026-12-28', { limit: 0 }), /time limit/);
  bad(make('2026-12-28', { rounds: make('2026-12-27').rounds }), /not the churches/);
  bad(make('2026-12-28', { rounds: make('2026-12-28').rounds.reverse() }), /not the churches/);
  const board = { entries: [] };
  const add = (id, name, day) => addEntry(board, buildEntry(make(day, { id, name }), churches, new Date(Date.parse(day) + 36e5 * 10)));
  assert.ok(add('dailydaily001', 'Ona', '2026-12-28'));
  assert.ok(!add('dailydaily002', ' oNA ', '2026-12-28'));
  assert.ok(nameTaken(board.entries, { ...e, id: 'dailydaily003' }) && !nameTaken(board.entries, e));
  assert.ok(add('dailydaily004', 'Jonas', '2026-12-28'));
  assert.ok(add('dailydaily005', 'Ona', '2026-12-29'));
  // Normal games can use the same name again, and only the last two weeks of days are kept.
  assert.ok(addEntry(board, buildEntry(result({ id: 'normalgame001', name: 'Ona' }), churches)) && addEntry(board, buildEntry(result({ id: 'normalgame002', name: 'Ona' }), churches)));
  assert.ok(add('dailydaily006', 'Ona', '2027-01-11'));
  assert.deepEqual(board.entries.filter((x) => x.day).map((x) => x.day).sort(), ['2026-12-29', '2027-01-11']);
  assert.equal(board.entries.length, 4);
});

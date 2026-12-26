import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { compare, decode, encode, hash, readChallenges, shortName } from '../js/challenge.js';
import { TIME_LIMITS, chooseChurches, scoreGuess, seeded } from '../js/scoring.js';

const { churches } = JSON.parse(fs.readFileSync(new URL('../data/churches.json', import.meta.url), 'utf8'));
const info = JSON.parse(fs.readFileSync(new URL('../data/church-info.json', import.meta.url), 'utf8'));
const random = seeded('tests');
const makeGame = (level = 'easy', limit = 0) => ({
  level, limit, seed: Math.floor(random() * 2 ** 32),
  rounds: chooseChurches(churches, level, [], random).map((c, i) => ({ church: c.id, guess: i === 3 ? null : [c.lat + random() - 0.5, c.lng + random() * 2 - 1], ms: Math.floor(random() * (limit || 300) * 1000) })),
});
// The bytes inside a code, to change them the way a player with some time could.
const open = (code) => Array.from(Buffer.from(code, 'base64url'));
const unlock = (all) => { const key = Buffer.from(all.slice(1, 5)).readUInt32BE(); const r = seeded(`link ${key}`); return all.slice(5).map((b) => b ^ Math.floor(r() * 256)); };
const lock = (bytes, version = 1) => { const key = hash([1, ...bytes]); const r = seeded(`link ${key}`); const head = Buffer.alloc(4); head.writeUInt32BE(key); return Buffer.from([version, ...head, ...bytes.map((b) => b ^ Math.floor(r() * 256))]).toString('base64url'); };

test('a challenge link gives the same game back', () => {
  for (const level of ['easy', 'medium', 'hard']) for (const limit of TIME_LIMITS) {
    const game = makeGame(level, limit);
    const c = decode(encode(game, 'Ąžuolas 🌳'), churches);
    assert.deepEqual([c.level, c.limit, c.seed, c.challenger.name, c.friend], [level, limit, game.seed, 'Ąžuolas 🌳', undefined]);
    assert.deepEqual(c.churches.map((x) => x.id), game.rounds.map((r) => r.church), 'the same churches in the same order');
    c.challenger.rounds.forEach((r, i) => {
      const old = game.rounds[i];
      assert.equal(r.ms, old.ms);
      assert.equal(scoreGuess(r.guess, c.churches[i]).points, scoreGuess(old.guess, c.churches[i]).points, 'the same points');
    });
  }
  assert.equal(decode(encode(makeGame()), churches).challenger.name, '');
  assert.throws(() => encode({ ...makeGame('hard', 30), level: 'specialist' }, 'Ona'));
});

test('the reply holds both results', () => {
  const game = makeGame('hard', 60), friend = makeGame('hard', 60);
  const c = decode(encode(game, 'Jonas', { rounds: friend.rounds, name: 'Ona' }), churches);
  assert.equal(c.challenger.name, 'Jonas'); assert.equal(c.friend.name, 'Ona');
  assert.deepEqual(c.friend.rounds.map((r) => r.ms), friend.rounds.map((r) => r.ms));
  assert.deepEqual(c.friend.rounds.map((r) => r.guess === null), friend.rounds.map((r) => r.guess === null));
});

test('the link is short and gives nothing away', () => {
  for (let i = 0; i < 50; i++) {
    const game = makeGame('medium'), code = encode(game, 'Jonas'), long = encode(game, '🌳'.repeat(30), { rounds: game.rounds, name: 'Ž'.repeat(30) });
    assert.ok(code.length < 160 && long.length < 450, `${code.length} ${long.length}`);
    assert.match(code, /^[\w-]+$/);
    const inside = Buffer.from(code, 'base64url').toString('latin1') + code;
    assert.ok(!inside.includes('Jonas'));
    for (const r of game.rounds) {
      assert.ok(!inside.includes(r.church) && !Buffer.from(code, 'base64url').toString('hex').includes(r.church));
      assert.ok(!inside.includes(info.churches[r.church].name.en.slice(0, 9)));
    }
  }
  assert.equal(new Set(churches.map((c) => hash(c.id))).size, churches.length, 'a different number for each church');
});

test('damaged links are refused', () => {
  const code = encode(makeGame('easy', 60), 'Jonas');
  for (const bad of [undefined, null, 5, '', 'x', 'a b', '%%%', '<img>', '__proto__', code.slice(0, -1), code.slice(0, 40), code.slice(3), `${code}AAAA`, code.toLowerCase(), 'A'.repeat(5000), 'AQAAAAA']) assert.deepEqual(decode(bad, churches), { error: 'broken' }, String(bad).slice(0, 20));
  // Any one letter changed.
  for (let i = 0; i < code.length - 1; i++) assert.equal(decode(code.slice(0, i) + (code[i] === 'A' ? 'B' : 'A') + code.slice(i + 1), churches).error, 'broken', String(i));
  for (let i = 0; i < 300; i++) assert.ok(decode(Buffer.from(Array.from({ length: 1 + Math.floor(random() * 200) }, () => Math.floor(random() * 256))).toString('base64url'), churches).error);
});

test('links changed by hand are checked, even with a right check number', () => {
  const game = makeGame('easy', 60);
  const bytes = unlock(open(encode(game, 'Jonas')));
  assert.equal(lock(bytes), encode(game, 'Jonas'));
  const change = (...pairs) => { const copy = [...bytes]; for (const [at, ...values] of pairs) copy.splice(at, values.length, ...values); return decode(lock(copy), churches).error; };
  assert.equal(change([0, 0]), undefined);
  for (const [why, ...pairs] of [
    ['kind', [0, 2]], ['reply without a result', [0, 1]], ['level', [1, 3]], ['level', [1, 255]], ['time limit', [2, 9]],
    ['the same church twice', [11, ...bytes.slice(7, 11)]],
    ['latitude', [27, 0x7f, 0, 0, 0]], ['longitude', [31, 0x80, 0, 0, 0]], ['half a pin', [27, 0x7f, 255, 255, 255]],
    ['more time than allowed', [35, 0, 1, 0, 0]], ['name is not text', [88, 255]], ['name is too long for the link', [87, 200]],
  ]) assert.equal(change(...pairs), 'broken', why);
  assert.equal(decode(lock([...bytes, 1]), churches).error, 'broken', 'something after the end');
  assert.equal(decode(lock(bytes, 2), churches).error, 'broken', 'another version');
  // An easy game with a hard church is not a game this level can have.
  const hard = hash(churches.find((c) => c.level === 'hard').id); const b = Buffer.alloc(4); b.writeUInt32BE(hard);
  assert.equal(change([7, ...b]), 'gone');
});

test('a removed church makes the challenge unavailable', () => {
  const game = makeGame();
  assert.deepEqual(decode(encode(game), churches.filter((c) => c.id !== game.rounds[2].church)), { error: 'gone' });
});

test('names are short and plain', () => {
  assert.equal(shortName(' A\n\u202E b\u0000 '), 'A b');
  assert.equal([...shortName('🌳'.repeat(50))].length, 20);
  const name = '<b>x</b>"&';
  assert.equal(decode(encode(makeGame(), name), churches).challenger.name, name, 'shown as text, never as HTML');
  const bytes = unlock(open(encode(makeGame(), '')));
  const long = [...bytes.slice(0, -1), 200, ...Buffer.from('a'.repeat(200))];
  assert.equal(decode(lock(long), churches).challenger.name.length, 20);
});

test('who won: points, then time', () => {
  const five = churches.slice(0, 5);
  const at = (km, ms) => ({ rounds: five.map((c) => ({ guess: km === null ? null : [c.lat + km / 111.2, c.lng], ms })) });
  const winner = (a, b) => compare({ churches: five, challenger: a, friend: b }).winner;
  assert.equal(winner(at(1, 9000), at(5, 1000)), 'challenger'); assert.equal(winner(at(50, 1000), at(5, 9000)), 'friend');
  assert.equal(winner(at(0, 1000), at(0, 2000)), 'challenger'); assert.equal(winner(at(0, 3000), at(0, 2000)), 'friend');
  assert.equal(winner(at(0, 1000), at(0, 1000)), null); assert.equal(winner(at(null, 1000), at(400, 5000)), 'friend');
  const c = compare({ churches: five, challenger: at(0, 1000), friend: at(null, 2000) });
  assert.deepEqual([c.challenger.points, c.friend.points, c.challenger.ms, c.friend.rounds[0].km], [25000, 0, 5000, null]);
});

test('saved challenges: damaged ones are left out', () => {
  const source = makeGame('easy', 60), code = encode(source, 'Jonas');
  const good = { id: 'x', code, level: 'easy', limit: 60, seed: source.seed, index: 1, hint: null, rounds: source.rounds.map((r) => ({ church: r.church, guess: null, startedAt: null, ms: 0, done: false })) };
  assert.deepEqual(readChallenges(JSON.parse(JSON.stringify([good])), churches), [good]);
  for (const raw of [null, 5, 'x', {}, [null, 5, 'x', {}], [{ ...good, code: 'zz' }], [{ ...good, level: 'hard' }], [{ ...good, index: 9 }], [{ ...good, rounds: [] }], [{ ...good, rounds: good.rounds.map(() => null) }], [{ ...good, hint: {} }], [{ ...good, rounds: good.rounds.map((r) => ({ ...r, guess: ['a', 1] })) }], [{ ...good, rounds: [...good.rounds].reverse() }]]) assert.deepEqual(readChallenges(raw, churches), []);
});

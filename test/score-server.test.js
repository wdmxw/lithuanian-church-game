// Runs the real score server and the real Google script, with stand-ins for Cloudflare's and Google's services.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { CONFIG } from '../js/config.js';
import { errorText, setLang } from '../js/i18n.js';
import { BAN_DAYS, KEEP_DAYS, network, scoreServer } from '../scripts/score-server/worker.js';
import { describeDevice } from '../scripts/score-server/device.js';
import { deviceDetails } from '../js/device.js';
import { buildEntry, tierOf } from '../js/scoring.js';
import { googleScript } from './google-script.js';

const { churches } = JSON.parse(fs.readFileSync(new URL('../data/churches.json', import.meta.url)));
const everything = [...churches, ...JSON.parse(fs.readFileSync(new URL('../data/specialist.json', import.meta.url))).churches];
const schema = fs.readFileSync(new URL('../scripts/score-server/schema.sql', import.meta.url), 'utf8');
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1';
// Stand-ins for the secret rules: the real ones are not in the repository.
const rules = {
  blocksNetwork: (request) => request.headers.get('x-network') === 'vpn',
  check: ({ game, entry, recent, net }) => ({ why: [!game && 'not run', entry.name === 'Robot' && 'robot'].filter(Boolean), block: entry.name === 'Robot' && recent.filter((s) => s.net === net && s.state === 'rejected').length >= 2 ? DAY : 0 }),
};
const worker = scoreServer(rules);
const BROWSER = { Origin: 'https://game.example', 'Accept-Language': 'lt' };
const DAY = 86_400_000;

/** Cloudflare's database, on Node's own SQLite. */
function database() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema); db.exec(schema);
  const prepare = (sql, values = []) => ({
    bind: (...v) => prepare(sql, v),
    first: async () => db.prepare(sql).get(...values) ?? null,
    run: async () => db.prepare(sql).run(...values),
    all: async () => ({ results: db.prepare(sql).all(...values) }),
  });
  return { db, prepare, batch: (list) => Promise.all(list.map((s) => s.all())) };
}

function setup(t) {
  const google = googleScript(undefined, 'inbox-secret');
  const sent = [];
  const used = new Set();
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    if (url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') { // an answer "use:game:number" works once
      const { secret, response } = JSON.parse(body); assert.equal(secret, 'robot-secret');
      const [action, cdata] = response.split(':'), success = !used.has(response) && action !== 'fake'; used.add(response);
      return new Response(JSON.stringify(success ? { success, action, cdata } : { success }));
    }
    assert.equal(url, CONFIG.uploadUrl);
    sent.push(body);
    return new Response(JSON.stringify(google.post(body)));
  });
  const env = { DB: database(), INBOX_KEY: 'inbox-secret', ADMIN_KEY: 'owner-secret', ROBOT_KEY: 'robot-secret' };
  let answers = 0;
  const passed = (use, id) => `${use}:${id}:${answers++}`;
  const { prepare } = env.DB;
  const call = async (path, options) => { const r = await worker.fetch(new Request(`https://scores.example${path}`, options), env); return { status: r.status, headers: r.headers, body: await r.json() }; };
  const send = async (raw, ip = '203.0.113.7', device = PHONE, more = BROWSER) => (await call('/', { method: 'POST', body: typeof raw === 'string' ? raw : JSON.stringify({ robot: passed('upload', raw.id), ...raw }), headers: { 'CF-Connecting-IP': ip, 'User-Agent': device, ...more } })).body;
  /** Uploads a result as if the server had run that game. */
  const upload = async (raw, ...from) => {
    if (raw.id && env.DB.prepare === prepare) prepare('INSERT OR IGNORE INTO games (id, time, data) VALUES (?, ?, ?)').bind(raw.id, Date.now(), JSON.stringify({ level: raw.level, limit: raw.limit, rounds: raw.rounds.map((r) => ({ ...r, start: 1 })) })).run();
    return send(raw, ...from);
  };
  const admin = async (body, key = 'owner-secret') => call('/admin/list', { method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined, headers: { Authorization: `Bearer ${key}` } });
  const protest = async (text, ip = '203.0.113.7') => (await call('/protest', { method: 'POST', body: JSON.stringify({ text }), headers: { 'CF-Connecting-IP': ip } })).body;
  const move = async (what, body) => (await call(`/game/${what}`, { method: 'POST', body: JSON.stringify(body) })).body;
  return { google, sent, env, call, send, upload, admin, protest, move, passed };
}
const game = (id, name, ms = 9000) => ({ id: id.padEnd(12, '0'), name, level: 'easy', limit: 0, rounds: churches.filter((c) => c.level === 'easy').slice(0, 5).map((c) => ({ church: c.id, guess: [c.lat, c.lng], ms })) });

test('a result is passed on, and only the owner sees who sent it', async (t) => {
  const { google, sent, call, upload, admin } = setup(t);
  assert.deepEqual(await upload(game('ona1', 'Ona')), { ok: true });
  assert.deepEqual(await upload(game('ona1', 'Ona')), { ok: true }); // pressed again after a lost answer
  const { body } = await admin();
  assert.equal(body.scores.length, 1);
  const [s] = body.scores;
  assert.deepEqual([s.name, s.ip, s.device, s.points, s.ms, s.fastest, s.flagged], ['Ona', '203.0.113.7', PHONE, 25000, 45000, 9000, 0]);
  // Nothing private reaches the public inbox.
  const inbox = google.get();
  assert.deepEqual(inbox.results.map((r) => r.raw), [game('ona1', 'Ona')]);
  for (const text of [JSON.stringify(inbox), ...sent]) assert.ok(!/203\.0\.113|iPhone/.test(text));
  assert.ok(!JSON.stringify(inbox).includes('inbox-secret'));
  // The game's page may read the answer, other sites' pages may not read the list.
  assert.equal((await call('/', { method: 'POST', body: 'x' })).headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal((await admin()).headers.get('Access-Control-Allow-Origin'), null);
  for (const key of ['', 'wrong', 'owner-secret2']) assert.equal((await admin(null, key)).status, 401);
  assert.equal((await admin({ action: 'ban', id: s.id }, 'wrong')).status, 401);
  assert.equal((await call('/other')).status, 404);
});

test('the device is shown to the owner and never passed on', async (t) => {
  const { google, sent, upload, admin } = setup(t);
  const android = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
  const device = { model: 'SM-S921B', version: '16.0.0', browser: '143.0.7499.52' };
  assert.deepEqual(await upload({ ...game('ona1', 'Ona'), device }, undefined, android), { ok: true });
  for (const [i, odd] of [null, 'x', 5, [], { model: { a: 1 } }, { model: 'x'.repeat(200) }].entries()) assert.deepEqual(await upload({ ...game(`odd${i}`, 'Odd'), device: odd }), { ok: true });
  const { scores } = (await admin()).body;
  assert.deepEqual(scores.find((s) => s.name === 'Ona').about, { model: 'SM-S921B', system: 'Android 16', browser: 'Chrome 143.0.7499.52', odd: false });
  assert.ok(![...sent, JSON.stringify(google.get())].some((text) => /device|SM-S921B/.test(text)));
});

test('the owner sees the time of each guess and each absence', async (t) => {
  const { google, sent, upload, admin } = setup(t);
  const away = { rounds: [[12000], [], [25000, 8000], [26000], null], more: 0 };
  assert.deepEqual(await upload({ ...game('ona1', 'Ona'), away }), { ok: true });
  await upload(game('old1', 'Old')); // the game before this was added
  await upload({ ...game('many1', 'Many'), away: { rounds: Array(5).fill(Array(20).fill(4000)), more: 70 } });
  for (const [i, odd] of [null, 'x', { rounds: 'x' }, { rounds: [[1]] }, { rounds: [['<b>', -5, 1.5, 1e12, null], {}, 3, [], []], more: 'x' }].entries()) assert.deepEqual(await upload({ ...game(`odd${i}`, `Odd${i}`), away: odd }), { ok: true });
  const rounds = Object.fromEntries((await admin()).body.scores.map((s) => [s.name, s.rounds]));
  assert.deepEqual(rounds.Ona, { ms: Array(5).fill(9000), away: away.rounds, more: 0 });
  assert.deepEqual(rounds.Old, { ms: Array(5).fill(9000), away: Array(5).fill(null), more: 0 });
  assert.equal(rounds.Many.away.flat().length, 30); assert.equal(rounds.Many.more, 70);
  assert.deepEqual(rounds.Odd4.away, [[], null, null, [], []]);
  assert.ok(![...sent, JSON.stringify(google.get())].some((text) => /away|25000/.test(text)));
});

test('what devices say about themselves', () => {
  const read = (ua, details) => { const { model, system, browser } = describeDevice(ua, details); return [model, system, browser].join(' | '); };
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ';
  const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
  for (const [ua, expected, details] of [
    [iphone + 'Mobile/24B156 [FBAN/FBIOS;FBAV/591.0.0.42.107;FBDV/iPhone14,7;FBSN/iOS;FBSV/27.2.1]', 'iPhone 14 | iOS 27.2.1 | Facebook app 591.0.0.42.107'],
    [iphone + 'Mobile/24B156 [FBAN/MessengerForiOS;FBAV/500.1;FBDV/iPhone99,1;FBSV/27.2]', 'iPhone (99,1) | iOS 27.2 | Messenger 500.1'],
    [iphone + 'Mobile/24B156 Instagram 400.0.0.1 (iPhone16,1; iOS 27_2_1; lt_LT)', 'iPhone 15 Pro | iOS 27.2.1 | Instagram app 400.0.0.1'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.1 Mobile/15E148 Safari/604.1', 'iPhone | iOS 27.1 | Safari 27.1'],
    [iphone + 'Mobile/24B156', 'iPhone | iOS 27.2.1 | Another app'],
    ['Mozilla/5.0 (Linux; Android 15; SM-A546B Build/AP3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.1.2 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/590.0;]', 'SM-A546B | Android 15 | Facebook app 590'],
    ['Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36', 'Android, model not given | Android | Chrome 143'],
    ['Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0', 'Android, model not given | Android 15 | Firefox 146'],
    [windows, 'Windows computer | Windows 10 or 11 | Chrome 143'],
    [windows, 'Windows computer | Windows 11 | Chrome 143.0.7499.52', { model: '', version: '19.0.0', browser: '143.0.7499.52' }],
    [windows + ' Edg/143.0.0.0', 'Windows computer | Windows 10 | Edge 143.0.3650.1', { version: '10.0.0', browser: '143.0.3650.1' }],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15', 'Mac | macOS | Safari 26.1'],
    ['python-requests/2.32', 'Not a normal browser |  | python-requests/2.32'], ['', 'Not a normal browser |  | nothing sent'],
  ]) assert.equal(read(ua, details), expected, ua);
});

test('the game asks the browser for its model and version', async () => {
  const browser = { getHighEntropyValues: async () => ({ model: 'Pixel 9', platformVersion: '16.0.0', fullVersionList: [{ brand: 'Not=A?Brand', version: '8' }, { brand: 'Chromium', version: '143.0.1' }, { brand: 'Google Chrome', version: '143.0.2' }] }) };
  assert.deepEqual(await deviceDetails(browser), { model: 'Pixel 9', version: '16.0.0', browser: '143.0.2' });
  assert.equal(await deviceDetails(undefined), undefined); // Safari and Firefox
  assert.equal(await deviceDetails({ getHighEntropyValues: () => Promise.reject(new Error('no')) }), undefined);
});

test('without its key the list stays closed', async (t) => {
  const { env, admin } = setup(t);
  delete env.ADMIN_KEY;
  assert.equal((await admin(null, 'undefined')).status, 401);
});

test('flags and bans', async (t) => {
  const { google, upload, admin } = setup(t);
  await upload(game('cheat1', 'BeatThis'), '198.51.100.9');
  await upload(game('ona1', 'Ona'));
  const id = 'cheat1000000';
  let { body } = await admin({ action: 'flag', id });
  assert.deepEqual(body.scores.filter((s) => s.flagged).map((s) => s.name), ['BeatThis']);
  assert.ok((await admin({ action: 'unflag', id })).body.scores.every((s) => !s.flagged));
  ({ body } = await admin({ action: 'ban', id }));
  assert.deepEqual(body.bans.map((b) => [b.name, b.net]), [['BeatThis', '198.51.100.9']]);
  // Another name does not help. Others are not affected.
  assert.deepEqual(await upload(game('cheat2', 'Somebody'), '198.51.100.9'), { error: 'Uploads from your connection are blocked.', blocked: 'new' });
  assert.deepEqual(await upload(game('ona2', 'Ona')), { ok: true });
  assert.equal(google.get().results.length, 3);
  await admin({ action: 'unban', net: '198.51.100.9' });
  assert.deepEqual(await upload(game('cheat2', 'Somebody'), '198.51.100.9'), { ok: true });
  for (const bad of [{ action: 'ban', id: 'unknown' }, { action: 'x' }, []]) assert.ok((await admin(bad)).body.error);
});

test('a banned player can protest once, and the owner decides', async (t) => {
  const { env, call, upload, admin, protest } = setup(t);
  const again = async () => (await upload(game('ona2', 'Ona'))).blocked;
  await upload(game('ona1', 'Ona')); await upload(game('jonas1', 'Jonas'), '198.51.100.9');
  assert.match((await protest('Hello')).error, /not blocked/); // nobody else can write
  await admin({ action: 'ban', id: 'ona100000000' });
  assert.equal(await again(), 'new');
  for (const bad of ['', '  \n ', 'x'.repeat(501), undefined]) assert.match((await protest(bad)).error, /500/);
  assert.match((await call('/protest', { method: 'POST', body: 'x' })).body.error, /could not be sent/);
  assert.deepEqual(await protest(' Sorry <b>!</b>\r\n\n\n\nOna\u0000\u202e '), { ok: true });
  assert.deepEqual(await protest('A second one'), { ok: true });
  let { bans } = (await admin()).body;
  assert.deepEqual(bans.map((b) => [b.name, b.text, b.kept]), [['Ona', 'Sorry <b>!</b>\n\nOna', 0]]);
  assert.equal(await again(), 'sent');
  // Pressing Ban again does not lose the message.
  await admin({ action: 'ban', id: 'ona100000000' });
  ({ bans } = (await admin({ action: 'keep', net: bans[0].net })).body);
  assert.equal(bans[0].kept, 1);
  assert.equal(await again(), 'kept');
  // Unbanned, the message goes too, and a new ban starts afresh.
  assert.deepEqual((await admin({ action: 'unban', net: bans[0].net })).body.bans, []);
  assert.equal(env.DB.db.prepare('SELECT count(*) AS n FROM protests').get().n, 0);
  assert.equal(await again(), undefined);
  assert.equal((await admin({ action: 'ban', id: 'ona100000000' })).body.bans[0].text, null);
  // When the ban is over, the message is deleted with it.
  await protest('Sorry'); env.DB.db.prepare('UPDATE bans SET until = 1').run();
  assert.deepEqual((await admin({ action: 'ban', id: 'ona100000000' })).body.bans.map((b) => [b.name, b.text]), [['Ona', null]]);
  await protest('Sorry'); env.DB.db.prepare('UPDATE bans SET until = 1').run();
  await worker.scheduled({}, env);
  assert.equal(env.DB.db.prepare('SELECT count(*) AS n FROM protests').get().n, 0);
});

test('a ban covers a whole IPv6 home', () => {
  assert.equal(network('203.0.113.7'), '203.0.113.7');
  assert.equal(network('2a02:4780:1:2:aaaa::1'), network('2A02:4780:0001:2:bbbb:1:2:3'));
  assert.notEqual(network('2a02:4780:1:2::1'), network('2a02:4780:1:3::1'));
  assert.equal(network('2a02::1'), '2a02:0:0:0::/64');
});

test('nobody can go around the score server', () => {
  const raw = game('x1', 'Ona');
  assert.deepEqual(googleScript().post(JSON.stringify(raw)), { ok: true }); // without a score server
  const google = googleScript(undefined, 'inbox-secret');
  for (const key of [undefined, '', null, 'wrong']) assert.match(google.post(JSON.stringify({ ...raw, id: 'x20000000000', key })).error, /Reload/);
  assert.deepEqual(google.post(JSON.stringify({ count: 'start', level: 'easy' })), { ok: true });
  assert.deepEqual(google.post(JSON.stringify({ ...raw, key: 'inbox-secret' })), { ok: true });
  assert.deepEqual(google.get().results.map((r) => r.raw), [raw]);
  assert.match(fs.readFileSync(new URL('../scripts/upload-inbox.gs', import.meta.url), 'utf8'), /^var KEY_HASH = '([a-f0-9]{64})?';$/m);
});

test('bad and broken uploads', async (t) => {
  const { google, env, upload, admin } = setup(t);
  for (const bad of ['', 'x', 'null', '[]', '{"id":"../../etc","rounds":[]}', JSON.stringify({ id: 'a'.repeat(12), rounds: ['x'.repeat(2000)] })]) assert.ok((await upload(bad)).error, bad);
  assert.equal((await admin()).body.scores.length, 0);
  // One that the leaderboard will refuse is still listed.
  assert.match((await upload({ ...game('odd', '<b>x</b>'), level: 'extreme' })).error, /Unknown level/);
  assert.deepEqual((await admin()).body.scores.map((s) => [s.name, s.points]), [['<b>x</b>', null]]);
  // Nothing is passed on that could not be written down.
  env.DB.prepare = () => { throw new Error('down'); };
  t.mock.method(console, 'error', () => {});
  assert.deepEqual(await upload(game('ona1', 'Ona')), { error: 'The result could not be saved. Press Upload again.' });
  assert.equal(google.get().results.length, 0);
});

const REFUSED = { error: 'This score could not be confirmed, so it is not on the leaderboard.', refused: true };

test('fake scores are refused by themselves', async (t) => {
  const { google, env, send, upload, admin } = setup(t);
  assert.deepEqual(await send(game('old1', 'Old')), REFUSED); // not run by the server
  assert.deepEqual(await upload(game('robot1', 'Robot')), REFUSED);
  assert.deepEqual(await upload(game('robot1', 'Ona')), REFUSED); // again, with another name
  assert.deepEqual(await upload(game('ona1', 'Ona')), { ok: true });
  assert.deepEqual(google.get().results.map((r) => r.raw.name), ['Ona']);
  // The owner sees why, the player does not.
  const { scores, bans } = (await admin()).body;
  assert.deepEqual(Object.fromEntries(scores.map((s) => [s.name, [s.state, s.why]])), { Old: ['rejected', ['not run']], Robot: ['rejected', ['robot']], Ona: [null, null] });
  assert.deepEqual(bans, []);
  // More of them: that connection is blocked for a day.
  assert.deepEqual(await upload(game('robot2', 'Robot')), REFUSED);
  assert.equal((await upload(game('ona2', 'Ona'))).blocked, 'new');
  assert.deepEqual(await upload(game('jonas1', 'Jonas'), '198.51.100.9'), { ok: true });
  const [ban] = (await admin()).body.bans;
  assert.ok(Math.abs(ban.until - Date.now() - DAY) < 5000);
  // A score that was deleted from the leaderboard can't be sent again.
  assert.equal(JSON.parse(env.DB.db.prepare("SELECT data FROM games WHERE id = 'jonas1000000'").get().data).sent, true);
  google.clear?.();
  const before = google.get().results.length;
  assert.deepEqual(await send(game('jonas1', 'Other'), '198.51.100.9'), { ok: true });
  assert.equal(google.get().results.length, before);
});

test('no VPN, and only browsers that passed the robot check', async (t) => {
  const { google, env, send, upload, admin, move, passed } = setup(t);
  const raw = game('ona1', 'Ona');
  assert.deepEqual(await upload(raw, undefined, PHONE, { 'x-network': 'vpn' }), { error: 'Turn off your VPN and press Upload again.' });
  assert.match((await upload({ ...raw, robot: undefined })).error, /Reload/); // a page from before
  const other = passed('upload', 'other0000000'), once = passed('upload', raw.id);
  for (const robot of ['', null, 5, 'x'.repeat(2049), 'fake:x', passed('play', raw.id), other]) assert.match((await upload({ ...raw, robot })).error, /robot check did not work/, String(robot));
  assert.equal(google.get().results.length, 0); assert.equal((await admin()).body.scores.length, 0);
  assert.deepEqual(await upload({ ...raw, robot: once }), { ok: true });
  assert.match((await upload({ ...game('ona2', 'Ona'), robot: once })).error, /robot check/);
  // The one during the game.
  const id = 'checked00000'; await move('new', { id, level: 'easy', limit: 0 });
  const kept = () => JSON.parse(env.DB.db.prepare('SELECT data FROM games WHERE id = ?').get(id).data).robot;
  assert.ok((await move('check', { id, robot: passed('upload', id) })).error); assert.equal(kept(), undefined);
  assert.deepEqual(await move('check', { id, robot: passed('play', id) }), { ok: true }); assert.equal(kept(), true);
  assert.ok((await move('check', { id: 'unknown00000', robot: passed('play', 'unknown00000') })).error);
});

test('the server runs a game', async (t) => {
  const { google, env, call, send, move } = setup(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-27T10:00:00Z') });
  const id = 'abcdef012345';
  const byId = new Map(everything.map((c) => [c.id, c]));
  for (const [level, limit] of [['easy', 0], ['medium', 60], ['hard', 0], ['specialist', 25], ['daily', 60]]) {
    const gid = level.padEnd(12, 'x'), day = level === 'daily' ? '2026-12-27' : undefined;
    let { next } = await move('new', { id: gid, level, limit, day, recent: [] });
    assert.deepEqual((await move('new', { id: gid, level, limit, day, recent: [] })).next, next); // asked again
    assert.match((await move('guess', { id: gid, round: 0, guess: null })).error, /round/); // not started
    let sum = 0;
    for (let round = 0; round < 5; round++) {
      const c = byId.get(next.church);
      assert.match((await move('start', { id: gid, round: round + 1 })).error, /round/); // no looking ahead
      await move('start', { id: gid, round });
      t.mock.timers.tick(4000); await move('start', { id: gid, round }); t.mock.timers.tick(3000 + round);
      const answers = await Promise.all([1, 2, 3].map(() => move('guess', { id: gid, round, guess: [c.lat, c.lng], zoom: 12.5 })));
      assert.deepEqual(answers[1], answers[0]); assert.deepEqual(answers[2], answers[0]); // sent more than once
      assert.equal(answers[0].ms, 7000 + round);
      t.mock.timers.tick(60_000);
      assert.deepEqual(await move('guess', { id: gid, round, guess: [55, 24] }), answers[0]); // no second try
      sum += 7000 + round; next = answers[0].next;
    }
    assert.equal(next, undefined);
    // Only the name counts of what is sent at the end.
    const wrong = game('x', 'x').rounds;
    assert.deepEqual(await send({ id: gid, name: 'Ona', level: 'easy', limit: 0, rounds: wrong }), { ok: true }, level);
    const { raw } = google.get().results.at(-1);
    assert.deepEqual([raw.level, raw.day, raw.rounds.reduce((s, r) => s + r.ms, 0)], [level, day, sum]);
    assert.equal(buildEntry(raw, everything, new Date()).score, 25000);
    if (level === 'specialist') assert.deepEqual(raw.rounds.map((r) => tierOf(byId.get(r.church))), [2, 3, 4, 5, 5]);
  }
  // An unfinished game does not count as run by the server.
  await move('new', { id, level: 'easy', limit: 0 }); await move('start', { id, round: 0 });
  assert.deepEqual(await send({ ...game('x', 'Half'), id }), REFUSED);
  // Much longer than the limit.
  await move('new', { id: 'late00000000', level: 'easy', limit: 10 });
  for (let round = 0; round < 5; round++) { await move('start', { id: 'late00000000', round }); t.mock.timers.tick(round ? 10_200 : 16_000); assert.equal((await move('guess', { id: 'late00000000', round, guess: null })).ms, 10_000); }
  const late = JSON.parse(env.DB.db.prepare("SELECT data FROM games WHERE id = 'late00000000'").get().data);
  assert.deepEqual(late.rounds.map((r) => r.took), [16_000, 10_200, 10_200, 10_200, 10_200]); // for the rules
  // Nonsense.
  for (const bad of [null, {}, { id }, { id: 'n00000000000', level: 'extreme', limit: 0 }, { id: 'n00000000000', level: 'easy', limit: 7 }, { id: 'n00000000000', level: 'daily', limit: 60, day: '2026-12-20' }, { id: 'n00000000000', level: 'toString', limit: 0 }]) assert.ok((await move('new', bad)).error, JSON.stringify(bad));
  for (const guess of [undefined, 'x', [1], [NaN, 2], [91, 0], {}]) assert.ok((await move('guess', { id, round: 0, guess })).error);
  assert.ok((await move('start', { id: 'unknown00000', round: 0 })).error);
  for (const round of [undefined, -1, 'length', '__proto__', 9]) assert.ok((await move('start', { id, round })).error, String(round));
  assert.equal((await call('/game/other', { method: 'POST', body: '{}' })).status, 404);
  // Nothing about the person is kept with a game.
  assert.ok(!/203\.0\.113|iPhone|Ona/.test(JSON.stringify(env.DB.db.prepare('SELECT * FROM games').all())));
});

test('a Specialist view that does not load is replaced by the server', async (t) => {
  const { move } = setup(t);
  const id = 'swap00000000';
  const { next } = await move('new', { id, level: 'specialist', limit: 25, recent: [] });
  const other = (await move('swap', { id, round: 0, church: next.church })).next;
  assert.notEqual(other.church, next.church); assert.deepEqual([other.tier, other.limit], [2, 25]);
  assert.deepEqual((await move('swap', { id, round: 0, church: next.church })).next, other); // asked again
  await move('start', { id, round: 0 });
  assert.ok((await move('swap', { id, round: 0, church: other.church })).error); // seen already
  // Churches seen lately do not come back.
  const tier2 = everything.filter((c) => c.tier === 2).map((c) => c.id);
  assert.equal((await move('new', { id: 'seen00000000', level: 'specialist', limit: 25, recent: tier2.slice(1) })).next.church, tier2[0]);
});

test('old scores and bans are deleted, as the Privacy page says', async (t) => {
  const { env, upload, admin } = setup(t);
  await upload(game('old', 'Old')); await upload(game('new', 'New'), '198.51.100.9');
  await admin({ action: 'ban', id: 'old000000000' });
  const { db } = env.DB;
  db.prepare("UPDATE scores SET time = time - ? WHERE name = 'Old'").run(KEEP_DAYS * DAY);
  assert.deepEqual((await admin()).body.scores.map((s) => s.name), ['New']);
  await worker.scheduled({}, env);
  assert.equal(db.prepare('SELECT count(*) AS n FROM scores').get().n, 1);
  db.prepare('UPDATE games SET time = time - ?').run(KEEP_DAYS * DAY); await worker.scheduled({}, env);
  assert.equal(db.prepare('SELECT count(*) AS n FROM games').get().n, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM bans').get().n, 1);
  db.prepare('UPDATE bans SET until = until - ?').run(BAN_DAYS * DAY);
  assert.deepEqual(await upload(game('back', 'Back')), { ok: true });
  await worker.scheduled({}, env);
  assert.equal(db.prepare('SELECT count(*) AS n FROM bans').get().n, 0);
  assert.match(fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8'), new RegExp(`deleted after ${KEEP_DAYS} days.*up to ${BAN_DAYS / 30} month\\.`));
});

test('the answers of the score server are translated', () => {
  const code = fs.readFileSync(new URL('../scripts/score-server/worker.js', import.meta.url), 'utf8').split('const findBan')[0].split('async function receive')[1];
  const answers = [...code.matchAll(/(?:error: |\|\| )'([A-Z][^']+)'/g)].map((m) => m[1]);
  assert.ok(answers.length >= 11);
  setLang('lt');
  for (const message of answers) assert.notEqual(errorText(message), message, message);
  setLang('en');
});

test('the secret rules are not in the repository', () => {
  const folder = new URL('../scripts/score-server/', import.meta.url);
  assert.deepEqual(fs.readdirSync(folder).filter((f) => /rule|main/.test(f)), []);
  assert.match(fs.readFileSync(new URL('wrangler.toml', folder), 'utf8'), /^main = "\.\.\/\.\.\/\.\.\//m);
});

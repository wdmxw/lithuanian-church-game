// Runs the real score server and the real Google script, with stand-ins for Cloudflare's and Google's services.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { CONFIG } from '../js/config.js';
import { errorText, setLang } from '../js/i18n.js';
import worker, { BAN_DAYS, KEEP_DAYS, network } from '../scripts/score-server/worker.js';
import { googleScript } from './google-script.js';

const { churches } = JSON.parse(fs.readFileSync(new URL('../data/churches.json', import.meta.url)));
const schema = fs.readFileSync(new URL('../scripts/score-server/schema.sql', import.meta.url), 'utf8');
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1';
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
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    assert.equal(url, CONFIG.uploadUrl);
    sent.push(body);
    return new Response(JSON.stringify(google.post(body)));
  });
  const env = { DB: database(), INBOX_KEY: 'inbox-secret', ADMIN_KEY: 'owner-secret' };
  const call = async (path, options) => { const r = await worker.fetch(new Request(`https://scores.example${path}`, options), env); return { status: r.status, headers: r.headers, body: await r.json() }; };
  const upload = async (raw, ip = '203.0.113.7', device = PHONE) => (await call('/', { method: 'POST', body: typeof raw === 'string' ? raw : JSON.stringify(raw), headers: { 'CF-Connecting-IP': ip, 'User-Agent': device } })).body;
  const admin = async (body, key = 'owner-secret') => call('/admin/list', { method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined, headers: { Authorization: `Bearer ${key}` } });
  const protest = async (text, ip = '203.0.113.7') => (await call('/protest', { method: 'POST', body: JSON.stringify({ text }), headers: { 'CF-Connecting-IP': ip } })).body;
  return { google, sent, env, call, upload, admin, protest };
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

test('without its key the list stays closed', async (t) => {
  const { env, admin } = setup(t);
  delete env.ADMIN_KEY;
  assert.equal((await admin(null, 'undefined')).status, 401);
});

test('flags and bans', async (t) => {
  const { google, upload, admin } = setup(t);
  await upload(game('cheat1', 'BeatThis', 5), '198.51.100.9', 'curl/8.0');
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
  await upload({ ...game('odd', '<b>x</b>'), level: 'extreme' });
  assert.deepEqual((await admin()).body.scores.map((s) => [s.name, s.points]), [['<b>x</b>', null]]);
  // Nothing is passed on that could not be written down.
  env.DB.prepare = () => { throw new Error('down'); };
  t.mock.method(console, 'error', () => {});
  assert.deepEqual(await upload(game('ona1', 'Ona')), { error: 'The result could not be saved. Press Upload again.' });
  assert.equal(google.get().results.length, 1);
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
  assert.equal(db.prepare('SELECT count(*) AS n FROM bans').get().n, 1);
  db.prepare('UPDATE bans SET until = until - ?').run(BAN_DAYS * DAY);
  assert.deepEqual(await upload(game('back', 'Back')), { ok: true });
  await worker.scheduled({}, env);
  assert.equal(db.prepare('SELECT count(*) AS n FROM bans').get().n, 0);
  assert.match(fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8'), new RegExp(`deleted after ${KEEP_DAYS} days.*up to ${BAN_DAYS / 30} months`));
});

test('the answers of the score server are translated', () => {
  const code = fs.readFileSync(new URL('../scripts/score-server/worker.js', import.meta.url), 'utf8').split('const findBan')[0].split('async function receive')[1];
  const answers = [...code.matchAll(/(?:error: |\|\| )'([A-Z][^']+)'/g)].map((m) => m[1]);
  assert.ok(answers.length >= 8);
  setLang('lt');
  for (const message of answers) assert.notEqual(errorText(message), message, message);
  setLang('en');
});

// Runs the real GitHub script against a temporary repository and a fake GitHub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import vm from 'node:vm';
import { CONFIG } from '../js/config.js';

/** Runs the Google script here, with stand-ins for Google's services. */
function inbox(clock = { now: Date.now() }) {
  const props = new Map();
  const store = { getProperties: () => Object.fromEntries(props), getProperty: (k) => props.get(k) ?? null, setProperties: (o) => Object.entries(o).forEach(([k, v]) => props.set(k, v)), deleteProperty: (k) => props.delete(k) };
  const context = vm.createContext({
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [clock.now])); } static now() { return clock.now; } },
    Utilities: { formatDate: (d, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d) },
    PropertiesService: { getScriptProperties: () => store },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (text) => ({ setMimeType: () => text }) },
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'scripts/upload-inbox.gs'), 'utf8'), context);
  return { props, post: (contents) => JSON.parse(context.doPost({ postData: { contents } })), get: (parameter = {}) => JSON.parse(context.doGet({ parameter })) };
}

const root = fileURLToPath(new URL('..', import.meta.url));
const { churches } = JSON.parse(fs.readFileSync(path.join(root, 'data/churches.json')));

test('uploads travel from the game to the leaderboard file', async (t) => {
  // The game, as a player's browser runs it, and the inbox it sends to.
  globalThis.location = { hostname: 'ona.github.io', pathname: '/churches/' };
  const { addNewest, sendOnline, uploadMethod } = await import('../js/store.js');
  const box = inbox();
  const google = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    if (req.method === 'POST') assert.match(req.headers['content-type'], /^text\/plain/); // no CORS preflight
    res.end(JSON.stringify(req.method === 'POST' ? box.post(body) : box.get()));
  });
  await new Promise((r) => google.listen(0, '127.0.0.1', r));
  CONFIG.uploadUrl = `http://127.0.0.1:${google.address().port}/exec`;
  assert.equal(await uploadMethod(), 'online');
  const make = (id, name, level) => ({ id, name, level, limit: 30, rounds: churches.filter((c) => c.level === level).slice(0, 5).map((c, i) => ({ church: c.id, guess: i ? [c.lat, c.lng] : null, ms: 9000 })) });
  const open = (raw) => ({ title: `[score] ${raw.name}`, body: `Hello\n\n\`\`\`json\n${JSON.stringify(raw)}\n\`\`\`\n` });
  await sendOnline(make('bbbbbbbbbbbb1', 'Šarūnė', 'medium'));
  await sendOnline(make('bbbbbbbbbbbb1', 'Šarūnė', 'medium')); // pressed again after a lost answer
  box.post(JSON.stringify({ ...make('bbbbbbbbbbbb2', 'Cheat', 'hard'), level: 'easy' }));
  await assert.rejects(sendOnline({ id: 'x' }), /not readable/);
  // Other players see it before the action has run.
  const live = await addNewest({ entries: [] }, churches);
  assert.deepEqual(live.entries.map((e) => [e.name, e.score]), [['Šarūnė', 20000]]);
  const issue = (number, fields) => ({ number, state: 'open', created_at: '2026-12-22T10:00:00Z', ...fields });
  const issues = [
    issue(1, open(make('aaaaaaaaaaaa1', 'Žąsis `$(rm -rf)`', 'easy'))),
    issue(2, open(make('aaaaaaaaaaaa2', 'Jonas', 'hard'))),
    issue(3, { title: '[score] cheat', body: '```json\n{"score":25000}\n```' }),
    issue(4, { title: 'A normal question', body: 'Hello' }),
  ];
  const comments = {};
  const api = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    const [, n, sub] = req.url.match(/issues(?:\/(\d+))?(\/comments)?/) || [];
    const found = issues.find((i) => i.number === Number(n));
    if (req.method === 'POST' && sub) comments[n] = JSON.parse(body).body;
    if (req.method === 'PATCH') Object.assign(found, JSON.parse(body));
    res.end(JSON.stringify(n ? found : issues.filter((i) => i.state === 'open')));
  });
  await new Promise((r) => api.listen(0, '127.0.0.1', r));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'church-git-'));
  t.after(() => { api.close(); google.close(); google.closeAllConnections(); fs.rmSync(tmp, { recursive: true, force: true }); });
  const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const seed = path.join(tmp, 'seed'), work = path.join(tmp, 'work'), remote = path.join(tmp, 'remote.git');
  for (const d of ['js', 'scripts', 'data']) fs.mkdirSync(path.join(seed, d), { recursive: true });
  for (const f of ['package.json', 'js/scoring.js', 'js/config.js', 'scripts/process-scores.mjs', 'data/churches.json']) fs.copyFileSync(path.join(root, f), path.join(seed, f));
  fs.writeFileSync(path.join(seed, 'data/leaderboard.json'), '{"entries":[]}\n');
  const id = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
  git(seed, 'init', '-b', 'main'); git(seed, 'add', '.'); git(seed, ...id, 'commit', '-m', 'seed');
  git(tmp, 'clone', '--bare', seed, remote); git(tmp, 'clone', remote, work);
  git(work, 'config', 'user.name', 't'); git(work, 'config', 'user.email', 't@example.com');
  // Someone else pushes after our checkout, so the first push is refused.
  git(seed, 'remote', 'add', 'origin', remote);
  fs.writeFileSync(path.join(seed, 'new.txt'), 'x'); git(seed, 'add', '.'); git(seed, ...id, 'commit', '-m', 'other'); git(seed, 'push', 'origin', 'main');

  const env = { ...process.env, GITHUB_REPOSITORY: 'ona/churches', GITHUB_TOKEN: 'fake', ISSUE_NUMBER: '1', GITHUB_API_URL: `http://127.0.0.1:${api.address().port}`, UPLOAD_URL: CONFIG.uploadUrl };
  const run = () => promisify(execFile)(process.execPath, ['scripts/process-scores.mjs'], { cwd: work, env });
  await run();

  const board = JSON.parse(git(remote, 'show', 'main:data/leaderboard.json'));
  assert.deepEqual(board.entries.map((e) => [e.name, e.score, e.level]).sort(), [['Jonas', 20000, 'hard'], ['Šarūnė', 20000, 'medium'], ['Žąsis `$(rm -rf)`', 20000, 'easy']].sort());
  assert.equal(git(remote, 'show', 'main:new.txt'), 'x');
  assert.deepEqual(issues.map((i) => [i.state, i.state_reason]), [['closed', 'completed'], ['closed', 'completed'], ['closed', 'not_planned'], ['open', undefined]]);
  assert.match(comments[1], /20,000 points.*number 1 on Easy/); assert.match(comments[2], /number 1 on Hard/); assert.match(comments[3], /not added/); assert.equal(comments[4], undefined);
  const before = git(remote, 'rev-parse', 'main'); await run();
  assert.equal(git(remote, 'rev-parse', 'main'), before);
  assert.equal((await addNewest(board, churches)).entries.length, 3); // shown once, not twice
  // A score the owner deletes from the file stays deleted, and later uploads still arrive.
  await sendOnline(make('bbbbbbbbbbbb3', 'Vėliau', 'hard'));
  const cleaned = { ...board, entries: [] };
  assert.deepEqual((await addNewest(cleaned, churches)).entries.map((e) => e.name), ['Vėliau']);
  // If the inbox is down, the action carries on.
  await promisify(execFile)(process.execPath, ['scripts/process-scores.mjs'], { cwd: work, env: { ...env, UPLOAD_URL: 'http://127.0.0.1:9/' } });
});

test('the upload inbox stays small and keeps the newest results', () => {
  const box = inbox();
  const raw = (i) => JSON.stringify({ id: `player${String(i).padStart(8, '0')}`, name: 'A', rounds: [] });
  for (let i = 0; i < 230; i++) assert.deepEqual(box.post(raw(i)), { ok: true });
  const { results } = box.get();
  assert.equal(results.length, 200);
  assert.equal(results.at(-1).raw.id, 'player00000229');
  assert.ok(results.every((r, i) => !i || r.time > results[i - 1].time));
  for (const bad of ['', 'x', 'null', '[]', '{"id":"../../etc","rounds":[]}', JSON.stringify({ id: 'a'.repeat(12), rounds: ['x'.repeat(2000)] })]) assert.ok(box.post(bad).error, bad);
  // Old ones go when a new one comes.
  box.props.set('r1', raw(999)); box.post(raw(500));
  assert.ok(!box.props.has('r1'));
});

test('games and players are counted, without names or player numbers in the stats', () => {
  const clock = { now: Date.parse('2026-12-23T12:00:00Z') };
  const box = inbox(clock);
  const send = (count, level, player) => box.post(JSON.stringify({ count, level, player }));
  const stats = () => box.get({ stats: '1' });
  assert.equal(stats().players.count, 0);
  const ona = 'a'.repeat(24), jonas = 'b'.repeat(24);
  for (const args of [['start', 'easy'], ['finish', 'easy'], ['start', 'hard', ona], ['finish', 'hard', ona], ['start', 'easy', ona], ['finish', 'medium', jonas]]) assert.deepEqual(send(...args), { ok: true });
  clock.now += 86_400_000;
  send('start', 'easy', ona);
  let s = stats();
  assert.deepEqual(s.total, { start: { easy: 3, hard: 1 }, finish: { easy: 1, hard: 1, medium: 1 } });
  assert.deepEqual(Object.keys(s.days), ['2026-12-23', '2026-12-24']);
  assert.deepEqual(s.players, { count: 2, today: 1, cameBack: 1, started: 4, finished: 2, most: 3, groups: { 1: 1, '2-4': 1, '5-9': 0, '10+': 0 } });
  assert.ok(!JSON.stringify(s).includes(ona));
  assert.deepEqual(box.get().results, []); // counts are not results
  for (const bad of [['start', 'extreme'], ['win', 'easy'], ['start', 'easy', 'Ona'], ['start', 'easy', null], ['start', 'Daily'], ['forget'], ['start', '__proto__']]) assert.ok(send(...bad).error, String(bad));
  // Changing one's mind deletes the player, not the totals.
  assert.deepEqual(send('forget', undefined, ona), { ok: true });
  assert.equal(stats().players.count, 1);
  assert.equal(stats().total.start.easy, 3);
  // Uploads still work next to the counts, and old counts are cleared.
  assert.deepEqual(box.post(JSON.stringify({ id: 'player000001', name: 'A', rounds: [] })), { ok: true });
  assert.deepEqual(send('finish', 'daily'), { ok: true });
  assert.equal(stats().total.finish.daily, 1);
  clock.now += 400 * 86_400_000;
  send('start', 'easy');
  s = stats();
  assert.equal(s.players.count, 0); assert.equal(Object.keys(s.days).length, 1); assert.equal(s.total.start.easy, 4);
  assert.equal(box.get().results.length, 1);
});

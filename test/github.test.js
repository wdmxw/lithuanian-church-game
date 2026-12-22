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
import { buildEntry } from '../js/scoring.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const { churches } = JSON.parse(fs.readFileSync(path.join(root, 'data/churches.json')));

test('uploads travel from the game to the leaderboard file', async (t) => {
  // The page a player's browser would open.
  globalThis.location = { hostname: 'ona.github.io', pathname: '/churches/' };
  const { issueUrl } = await import('../js/store.js');
  const make = (id, name, level) => ({ id, name, level, limit: 30, rounds: churches.filter((c) => c.level === level).slice(0, 5).map((c, i) => ({ church: c.id, guess: i ? [c.lat, c.lng] : null, ms: 9000 })) });
  const open = (raw) => {
    const url = new URL(issueUrl(raw, buildEntry(raw, churches)));
    assert.equal(url.origin + url.pathname, 'https://github.com/ona/churches/issues/new');
    assert.ok(url.href.length < 4000, `link too long: ${url.href.length}`);
    return { title: url.searchParams.get('title'), body: url.searchParams.get('body') };
  };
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
  t.after(() => { api.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
  const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const seed = path.join(tmp, 'seed'), work = path.join(tmp, 'work'), remote = path.join(tmp, 'remote.git');
  for (const d of ['js', 'scripts', 'data']) fs.mkdirSync(path.join(seed, d), { recursive: true });
  for (const f of ['package.json', 'js/scoring.js', 'scripts/process-scores.mjs', 'data/churches.json']) fs.copyFileSync(path.join(root, f), path.join(seed, f));
  fs.writeFileSync(path.join(seed, 'data/leaderboard.json'), '{"entries":[]}\n');
  const id = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
  git(seed, 'init', '-b', 'main'); git(seed, 'add', '.'); git(seed, ...id, 'commit', '-m', 'seed');
  git(tmp, 'clone', '--bare', seed, remote); git(tmp, 'clone', remote, work);
  git(work, 'config', 'user.name', 't'); git(work, 'config', 'user.email', 't@example.com');
  // Someone else pushes after our checkout, so the first push is refused.
  git(seed, 'remote', 'add', 'origin', remote);
  fs.writeFileSync(path.join(seed, 'new.txt'), 'x'); git(seed, 'add', '.'); git(seed, ...id, 'commit', '-m', 'other'); git(seed, 'push', 'origin', 'main');

  const env = { ...process.env, GITHUB_REPOSITORY: 'ona/churches', GITHUB_TOKEN: 'fake', ISSUE_NUMBER: '1', GITHUB_API_URL: `http://127.0.0.1:${api.address().port}` };
  const run = () => promisify(execFile)(process.execPath, ['scripts/process-scores.mjs'], { cwd: work, env });
  await run();

  const board = JSON.parse(git(remote, 'show', 'main:data/leaderboard.json'));
  assert.deepEqual(board.entries.map((e) => [e.name, e.score, e.level]).sort(), [['Jonas', 20000, 'hard'], ['Žąsis `$(rm -rf)`', 20000, 'easy']].sort());
  assert.equal(git(remote, 'show', 'main:new.txt'), 'x');
  assert.deepEqual(issues.map((i) => [i.state, i.state_reason]), [['closed', 'completed'], ['closed', 'completed'], ['closed', 'not_planned'], ['open', undefined]]);
  assert.match(comments[1], /20,000 points.*number 1 on Easy/); assert.match(comments[2], /number 1 on Hard/); assert.match(comments[3], /not added/); assert.equal(comments[4], undefined);
  const before = git(remote, 'rev-parse', 'main'); await run();
  assert.equal(git(remote, 'rev-parse', 'main'), before);
});

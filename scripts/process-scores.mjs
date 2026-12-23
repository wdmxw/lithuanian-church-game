// Run by .github/workflows/leaderboard.yml. Reads new results from the upload inbox
// (scripts/upload-inbox.gs), checks each one, writes data/leaderboard.json and pushes.
// Results in "[score]" issues, the older way to upload, are added too.
// All of it comes from strangers: it is only ever parsed as JSON.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { CONFIG } from '../js/config.js';
import { addEntry, buildEntry, levelName, newResults, sameBoard } from '../js/scoring.js';

export const PREFIX = '[score]';
const BOARD = 'data/leaderboard.json';

export function parseIssue(body, churches, date) {
  const text = String(body ?? '');
  if (text.length > 20_000) throw new Error('Result is too large.');
  const block = text.match(/```json\s*([\s\S]*?)```/);
  let raw;
  try { raw = JSON.parse(block[1]); } catch { throw new Error('No readable result in this issue.'); }
  return buildEntry(raw, churches, date);
}

async function readInbox(url) {
  for (let attempt = 1; url; attempt++) {
    try { return (await (await fetch(url, { signal: AbortSignal.timeout(30_000) })).json()).results; } catch (e) {
      if (attempt < 3) continue;
      console.log(`::warning::The upload inbox could not be read: ${e.message}. The next run tries again.`);
      break;
    }
  }
  return [];
}

async function main() {
  const { GITHUB_REPOSITORY: repo, GITHUB_TOKEN: token, ISSUE_NUMBER: number, GITHUB_API_URL: base = 'https://api.github.com', UPLOAD_URL: inboxUrl = CONFIG.uploadUrl } = process.env;
  const api = async (path, method = 'GET', body) => {
    const res = await fetch(`${base}/repos/${repo}/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`GitHub ${method} ${path}: ${res.status}`);
    return res.json();
  };
  const git = (...args) => execFileSync('git', args, { stdio: 'inherit' });

  // All open results, so none is lost when several arrive at once.
  const issues = new Map();
  if (/^\d+$/.test(number || '')) { const i = await api(`issues/${number}`); issues.set(i.number, i); }
  for (let page = 1; page <= 10; page++) {
    const list = await api(`issues?state=open&sort=created&direction=asc&per_page=100&page=${page}`);
    list.forEach((i) => issues.set(i.number, i));
    if (list.length < 100) break;
  }
  const pending = [...issues.values()].filter((i) => i.state === 'open' && !i.pull_request && i.title.startsWith(PREFIX));
  const inbox = await readInbox(inboxUrl);
  if (!pending.length && !inbox.length) return console.log('No results waiting.');

  const churches = JSON.parse(fs.readFileSync('data/churches.json', 'utf8')).churches;
  let replies;
  for (let attempt = 1; ; attempt++) {
    const board = JSON.parse(fs.readFileSync(BOARD, 'utf8'));
    let changed = false;
    for (const entry of newResults(inbox, board, churches)) changed = addEntry(board, entry) || changed;
    replies = pending.map((issue) => {
      try {
        const entry = parseIssue(issue.body, churches, new Date(issue.created_at));
        changed = addEntry(board, entry) || changed;
        const place = board.entries.filter((e) => sameBoard(e, entry)).findIndex((e) => e.id === entry.id) + 1;
        return { issue, ok: true, text: place
          ? `Saved: **${entry.score.toLocaleString('en-US')} points**, currently number ${place} on ${levelName(entry.level)}. It shows in the game within about 5 minutes.`
          : 'The result is valid, but the leaderboard is full and this score is below the last place.' };
      } catch (e) {
        return { issue, ok: false, text: `This result was not added: ${e.message}` };
      }
    });
    if (!changed) break;
    // Results up to here are handled, so a score deleted from the file later does not come back.
    board.lastUpload = inbox.reduce((t, r) => Math.max(t, r.time), board.lastUpload ?? 0);
    fs.writeFileSync(BOARD, JSON.stringify(board, null, 2) + '\n');
    git('add', BOARD);
    git('commit', '-m', 'Update leaderboard');
    try { git('push'); break; } catch (e) {
      if (attempt >= 5) throw e;
      git('fetch', 'origin');
      git('reset', '--hard', '@{upstream}'); // take the newer file and redo our additions
    }
  }
  for (const { issue, ok, text } of replies) {
    await api(`issues/${issue.number}/comments`, 'POST', { body: text });
    await api(`issues/${issue.number}`, 'PATCH', { state: 'closed', state_reason: ok ? 'completed' : 'not_planned' });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

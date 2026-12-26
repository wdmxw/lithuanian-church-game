// Run by .github/workflows/leaderboard.yml. Reads new results from the upload inbox
// (scripts/upload-inbox.gs), checks each one, writes data/leaderboard.json and pushes.
// All of it comes from strangers: it is only ever parsed as JSON.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { CONFIG } from '../js/config.js';
import { addEntry, newResults } from '../js/scoring.js';

const BOARD = 'data/leaderboard.json';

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
  const { UPLOAD_URL: inboxUrl = CONFIG.uploadUrl } = process.env;
  const git = (...args) => execFileSync('git', args, { stdio: 'inherit' });

  const inbox = await readInbox(inboxUrl);
  if (!inbox.length) return console.log('No results waiting.');

  const churches = ['churches', 'specialist'].flatMap((f) => JSON.parse(fs.readFileSync(`data/${f}.json`, 'utf8')).churches);
  for (let attempt = 1; ; attempt++) {
    const board = JSON.parse(fs.readFileSync(BOARD, 'utf8'));
    let changed = false;
    for (const entry of newResults(inbox, board, churches)) changed = addEntry(board, entry) || changed;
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
}

await main();

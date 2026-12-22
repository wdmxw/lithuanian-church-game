// Leaderboard reading and uploading, plus things kept in this browser.
import { githubRepo } from './config.js';
import { rank } from './scoring.js';

const KEY = 'kur-baznycia:';
export const local = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(KEY + key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(KEY + key, JSON.stringify(value)); } catch { /* private mode: play without saving */ } },
  remove(key) { try { localStorage.removeItem(KEY + key); } catch { /* same */ } },
};

const repo = githubRepo();
let backend;
/** How results are uploaded here: 'github', 'server' (npm start) or 'none'. */
export function uploadMethod() {
  return (backend ??= repo ? Promise.resolve('github')
    : fetch('api/status', { cache: 'no-store' }).then((r) => r.json()).then((j) => (j.app === 'kur-baznycia' ? 'server' : 'none')).catch(() => 'none'));
}

export async function loadLeaderboard() {
  const read = async (url) => {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error(`Leaderboard: ${r.status}`);
    return (await r.json()).entries;
  };
  let entries;
  // Read straight from the repository: newer than the published site.
  if (repo) entries = await read(`https://raw.githubusercontent.com/${repo}/HEAD/data/leaderboard.json`).catch(() => null);
  entries ??= await read('data/leaderboard.json');

  // This player's uploads that have not reached the shared file yet.
  const known = new Set(entries.map((e) => e.id));
  const waiting = local.get('uploads', []).filter((e) => !known.has(e.id) && Date.now() - Date.parse(e.date) < 86_400_000);
  local.set('uploads', waiting);
  return [...entries, ...waiting.map((e) => ({ ...e, waiting: true }))].sort(rank);
}

export function rememberUpload(entry) {
  local.set('uploads', [...local.get('uploads', []).filter((e) => e.id !== entry.id), entry].slice(-20));
}

export function issueUrl(raw, entry) {
  const body = `Press the green button below to add this result to the leaderboard. Please don't edit the text.\n\n\`\`\`json\n${JSON.stringify(raw)}\n\`\`\`\n`;
  return `https://github.com/${repo}/issues/new?${new URLSearchParams({ title: `[score] ${entry.name}: ${entry.score} (${entry.level})`, body })}`;
}

export async function postToServer(raw) {
  const r = await fetch('api/scores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(raw) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'The result could not be saved.');
  return j.entry;
}

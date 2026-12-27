// Leaderboard reading and uploading, plus things kept in this browser.
import { CONFIG, githubRepo } from './config.js';
import { deviceDetails } from './device.js';
import { addEntry, newResults, rank } from './scoring.js';

const KEY = 'kur-baznycia:';
export const local = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(KEY + key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(KEY + key, JSON.stringify(value)); } catch { /* private mode: play without saving */ } },
  remove(key) { try { localStorage.removeItem(KEY + key); } catch { /* same */ } },
};

const repo = githubRepo();
let backend;
/** Where results are uploaded: 'online', 'server' (npm start) or 'none'. */
export function uploadMethod() {
  return (backend ??= repo ? Promise.resolve(CONFIG.uploadUrl ? 'online' : 'none')
    : fetch('api/status', { cache: 'no-store' }).then((r) => r.json()).then((j) => (j.app === 'kur-baznycia' ? 'server' : 'none')).catch(() => 'none'));
}

/** The shared file, plus this player's uploads that have not reached it yet. */
export async function loadLeaderboard() {
  const read = async (url) => {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error(`Leaderboard: ${r.status}`);
    return r.json();
  };
  let board;
  // Read straight from the repository: newer than the published site.
  if (repo) board = await read(`https://raw.githubusercontent.com/${repo}/HEAD/data/leaderboard.json`).catch(() => null);
  board ??= await read('data/leaderboard.json');

  const known = new Set(board.entries.map((e) => e.id));
  const waiting = local.get('uploads', []).filter((e) => !known.has(e.id) && Date.now() - Date.parse(e.date) < 86_400_000);
  local.set('uploads', waiting);
  return { ...board, entries: [...board.entries, ...waiting].sort(rank) };
}

/** Adds everyone's newest uploads, which the shared file gets about once an hour. */
export async function addNewest(board, churches) {
  if (!repo || !CONFIG.uploadUrl) return board;
  const r = await fetch(CONFIG.uploadUrl, { signal: AbortSignal.timeout(20_000) });
  const all = { ...board, entries: [...board.entries] };
  for (const entry of newResults((await r.json()).results, board, churches)) addEntry(all, entry);
  return all;
}

export function rememberUpload(entry) {
  local.set('uploads', [...local.get('uploads', []).filter((e) => e.id !== entry.id), entry].slice(-20));
}

export async function sendOnline(raw, away) {
  // Only the score server gets these. It does not pass them on.
  const body = CONFIG.scoreUrl ? { ...raw, device: await deviceDetails(), away } : raw;
  let j;
  try {
    // Sent as plain text: Google's scripts do not answer the check browsers make before sending JSON.
    const r = await fetch(CONFIG.scoreUrl || CONFIG.uploadUrl, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    j = await r.json();
  } catch { throw new Error('The upload did not go through. Check your connection and press Upload again.'); }
  if (!j.ok) throw Object.assign(new Error(j.error || 'The result could not be saved. Press Upload again.'), { blocked: j.blocked });
  return j; // waiting: it needs the owner's OK first
}

/** A banned player's message to the owner. */
export async function sendProtest(text) {
  let j;
  try {
    const r = await fetch(new URL('protest', CONFIG.scoreUrl), { method: 'POST', body: JSON.stringify({ text }), signal: AbortSignal.timeout(30_000) });
    j = await r.json();
  } catch { throw new Error('The message could not be sent. Check your connection and try again.'); }
  if (!j.ok) throw new Error(j.error || 'The message could not be sent. Check your connection and try again.');
}

/* The counter. Everyone's games are added to the totals without saying who played.
   Only players who said yes also send a random number, kept in this browser. */

export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
/** The answer to "Can we count you?": null (not asked yet), 'no', or the player's random number. */
export const playerChoice = () => local.get('player', null);
const playerNumber = () => (/^[a-f0-9]{24}$/.test(playerChoice()) ? playerChoice() : undefined);

/** Counts a game as 'start' or 'finish'. Never gets in the way of the game. */
export function countGame(what, level) {
  return sendCount({ count: what, level, player: playerNumber() }).catch(() => {});
}
export function agreeToCount() { if (!playerNumber()) local.set('player', newId()); }
/** Says no, and deletes what was counted under the number. */
export async function refuseToCount() {
  const player = playerNumber();
  if (player) await sendCount({ count: 'forget', player });
  local.set('player', 'no');
}
async function sendCount(body) {
  if (!repo || !CONFIG.uploadUrl) return;
  const r = await fetch(CONFIG.uploadUrl, { method: 'POST', body: JSON.stringify(body), keepalive: true, signal: AbortSignal.timeout(30_000) });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error);
}
/** The totals, for stats.html. */
export async function loadStats() {
  const r = await fetch(`${CONFIG.uploadUrl}?stats=1`, { signal: AbortSignal.timeout(30_000) });
  const j = await r.json();
  if (!j.total) throw new Error('No stats');
  return j;
}

export async function postToServer(raw) {
  const r = await fetch('api/scores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(raw) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'The result could not be saved.');
  return j.entry;
}

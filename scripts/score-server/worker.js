// The score server, a Cloudflare Worker. The game sends finished results here.
// It keeps the sender's IP address and device in a private database, refuses banned
// senders, and passes the rest on to the inbox (scripts/upload-inbox.gs) without them.
// It also runs the games (game.js). Results of other games, and odd ones (check.js), wait for the owner's OK.
// The owner looks at the list, approves, flags and bans at /admin (admin.js).
// Secrets: INBOX_KEY (its hash is in the Google script) and ADMIN_KEY (the owner's password).
// The Privacy page tells players about all this: change it too if you change what is kept.
import { MAX_AWAY } from '../../js/away.js';
import { CONFIG } from '../../js/config.js';
import { buildEntry } from '../../js/scoring.js';
import { ADMIN_PAGE } from './admin.js';
import { reasonsToWait } from './check.js';
import { describeDevice } from './device.js';
import { CHURCHES, findGame, isId, isOver, playGame, toResult } from './game.js';

const DAY = 86_400_000;
export const KEEP_DAYS = 30;
export const BAN_DAYS = 30;
const MAX_LENGTH = 900;
const MAX_PROTEST = 500;

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/' && request.method === 'POST') return json(await receive(request, env), 200, { 'Access-Control-Allow-Origin': '*' });
    const move = pathname.match(/^\/game\/(new|start|swap|guess)$/)?.[1];
    if (move && request.method === 'POST') {
      try { return json(await playGame(move, request, env), 200, { 'Access-Control-Allow-Origin': '*' }); } catch (e) {
        console.error('Game not saved:', e.message);
        return json({ error: 'Try again.' }, 500, { 'Access-Control-Allow-Origin': '*' });
      }
    }
    if (pathname === '/protest' && request.method === 'POST') return json(await protest(request, env), 200, { 'Access-Control-Allow-Origin': '*' });
    if (pathname === '/admin' && request.method === 'GET') return new Response(ADMIN_PAGE, { headers: {
      'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'",
    } });
    if (pathname === '/admin/list') {
      if (!await isOwner(request, env)) return json({ error: 'Wrong key.' }, 401);
      if (request.method === 'GET') return json(await list(env));
      if (request.method === 'POST') return json(await change(await request.json().catch(() => null), env));
    }
    return json({ error: 'Not found.' }, 404);
  },
  async scheduled(event, env) { await deleteOld(env); },
};

/** A result from the game. The messages are translated in js/texts.js. */
async function receive(request, env) {
  const text = await request.text();
  if (text.length > MAX_LENGTH + 900) return { error: 'Result is too large.' };
  let raw, details, away;
  // The device and the absences are for the owner only, so they are taken out before anything is passed on.
  try { ({ device: details, away, ...raw } = JSON.parse(text)); } catch { return { error: 'Result is not readable.' }; }
  if (!isId(raw?.id) || !Array.isArray(raw.rounds)) return { error: 'Result is not readable.' };
  if (JSON.stringify(raw).length > MAX_LENGTH) return { error: 'Result is too large.' };
  try {
    const now = Date.now();
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const net = network(ip);
    const ban = await findBan(net, env);
    if (ban) return { error: 'Uploads from your connection are blocked.', blocked: ban.text === null ? 'new' : ban.kept ? 'kept' : 'sent' };

    // If the server ran the game, only the name is taken from what was sent.
    let game = (await findGame(raw.id, env))?.game;
    if (!game || !isOver(game)) game = null;
    let entry = null, problem;
    try { entry = buildEntry(game ? toResult(raw.id, raw.name, game) : raw, CHURCHES, new Date(now)); } catch (e) { problem = e.message; /* shown as not valid */ }
    const cut = (value, length) => String(value ?? '').slice(0, length);
    // Kept first, so nothing gets on the leaderboard without it.
    await env.DB.prepare('INSERT OR IGNORE INTO scores (id, time, ip, net, device, details, name, level, day, points, ms, fastest, rounds) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(raw.id, now, ip, net, cut(request.headers.get('User-Agent'), 500),
        JSON.stringify({ model: cut(details?.model, 60), version: cut(details?.version, 30), browser: cut(details?.browser, 30) }), entry?.name ?? cut(raw.name, 40), cut(raw.level, 10), entry?.day ?? null,
        entry?.score ?? null, entry?.timeMs ?? null, entry ? Math.min(...entry.rounds.map((r) => r.ms)) : null,
        entry && JSON.stringify({ ms: entry.rounds.map((r) => r.ms), ...readAway(away, entry.rounds.length) })).run();

    if (!entry) return { error: problem };

    const result = toResult(entry.id, entry.name, entry);
    const why = reasonsToWait({ request, entry, game, sent: raw.rounds });
    // Once a score waits, sending it again changes nothing.
    if (why.length) await env.DB.prepare('INSERT OR IGNORE INTO held (id, time, why, raw) VALUES (?, ?, ?, ?)').bind(entry.id, now, JSON.stringify(why), JSON.stringify(result)).run();
    const held = await env.DB.prepare('SELECT state FROM held WHERE id = ?').bind(entry.id).first();
    if (held) return held.state === 'approved' ? { ok: true } : { ok: true, waiting: true };
    return await passOn(result, env);
  } catch (e) {
    console.error('Not saved:', e.message);
    return { error: 'The result could not be saved. Press Upload again.' };
  }
}

/** Sends a result to the inbox, from where it goes on the leaderboard. */
async function passOn(result, env) {
  const answer = await fetch(CONFIG.uploadUrl, { method: 'POST', body: JSON.stringify({ ...result, key: env.INBOX_KEY }), signal: AbortSignal.timeout(25_000) });
  const { ok, error } = await answer.json();
  return ok ? { ok: true } : { error: error || 'The result could not be saved. Press Upload again.' };
}

/** The absences as the game sent them, or null for what is not known. */
function readAway(away, count) {
  const list = Array.isArray(away?.rounds) && away.rounds.length === count ? away.rounds : Array(count).fill(null);
  let left = MAX_AWAY;
  const times = list.map((times) => {
    if (!Array.isArray(times)) return null;
    const kept = times.filter((ms) => Number.isInteger(ms) && ms > 0 && ms <= DAY).slice(0, left);
    left -= kept.length;
    return kept;
  });
  return { away: times, more: Number.isInteger(away?.more) && away.more > 0 ? Math.min(away.more, 999) : 0 };
}

/** What a banned player has to say. One message for each ban. */
async function protest(request, env) {
  try {
    const body = JSON.parse(await request.text());
    const text = String(body?.text ?? '').replace(/\r\n?/g, '\n').replace(/(?!\n)\p{C}/gu, '').replace(/\n{3,}/g, '\n\n').trim();
    if (!text || text.length > MAX_PROTEST) return { error: 'Write a message of up to 500 characters.' };
    const net = network(request.headers.get('CF-Connecting-IP') || 'unknown');
    if (!await findBan(net, env)) return { error: 'You are not blocked any more. Press Upload again.' };
    await env.DB.prepare('INSERT OR IGNORE INTO protests (net, text, time) VALUES (?, ?, ?)').bind(net, text, Date.now()).run();
    return { ok: true };
  } catch (e) {
    console.error('Protest not saved:', e.message);
    return { error: 'The message could not be sent. Check your connection and try again.' };
  }
}

const findBan = (net, env) => env.DB.prepare('SELECT text, kept FROM bans LEFT JOIN protests USING (net) WHERE net = ? AND until > ?').bind(net, Date.now()).first();

/** What a ban covers: one IPv4 address, or for IPv6 the first half, which is one home or phone. */
export function network(ip) {
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::').map((part) => part.split(':').filter(Boolean));
  const groups = tail ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':')}::/64`;
}

async function isOwner(request, env) {
  if (!env.ADMIN_KEY) return false;
  const hash = async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  const [a, b] = await Promise.all([hash(request.headers.get('Authorization') || ''), hash(`Bearer ${env.ADMIN_KEY}`)]);
  return a.reduce((diff, x, i) => diff | (x ^ b[i]), 0) === 0; // always takes the same time
}

async function list(env) {
  const now = Date.now();
  const [scores, bans] = await env.DB.batch([
    env.DB.prepare('SELECT scores.*, held.state, held.why FROM scores LEFT JOIN held USING (id) WHERE scores.time > ? ORDER BY scores.time DESC LIMIT 1000').bind(now - KEEP_DAYS * DAY),
    env.DB.prepare('SELECT bans.*, protests.text, protests.time, protests.kept FROM bans LEFT JOIN protests USING (net) WHERE until > ? ORDER BY since DESC').bind(now),
  ]);
  return { scores: scores.results.map((s) => ({ ...s, why: s.why && JSON.parse(s.why), rounds: s.rounds && JSON.parse(s.rounds), about: describeDevice(s.device, JSON.parse(s.details || '{}')) })), bans: bans.results };
}

async function change(what, env) {
  const { action, id, net } = what ?? {};
  if (action === 'flag' || action === 'unflag') await env.DB.prepare('UPDATE scores SET flagged = ? WHERE id = ?').bind(action === 'flag' ? 1 : 0, String(id)).run();
  else if (action === 'ban') {
    const score = await env.DB.prepare('SELECT net, name FROM scores WHERE id = ?').bind(String(id)).first();
    if (!score || score.net === 'unknown') return { error: 'This score is no longer in the list.' };
    const now = Date.now();
    await deleteOld(env); // a ban that has run out does not stop a new one
    await env.DB.prepare('INSERT OR IGNORE INTO bans (net, name, since, until) VALUES (?, ?, ?, ?)').bind(score.net, score.name, now, now + BAN_DAYS * DAY).run();
  } else if (action === 'approve') {
    const held = await env.DB.prepare('SELECT time, raw FROM held WHERE id = ?').bind(String(id)).first();
    if (!held) return { error: 'This score is no longer in the list.' };
    // With the time it was sent, so that yesterday's daily challenge can still be approved.
    const { error } = await passOn({ ...JSON.parse(held.raw), at: held.time }, env).catch((e) => ({ error: e.message }));
    if (error) return { error };
    await env.DB.prepare("UPDATE held SET state = 'approved' WHERE id = ?").bind(String(id)).run();
  } else if (action === 'reject') await env.DB.prepare("UPDATE held SET state = 'rejected' WHERE id = ? AND state = 'waiting'").bind(String(id)).run();
  else if (action === 'keep') await env.DB.prepare('UPDATE protests SET kept = 1 WHERE net = ?').bind(String(net)).run();
  else if (action === 'unban') await env.DB.batch(['bans', 'protests'].map((table) => env.DB.prepare(`DELETE FROM ${table} WHERE net = ?`).bind(String(net))));
  else return { error: 'Unknown action.' };
  return list(env);
}

async function deleteOld(env) {
  const now = Date.now();
  await env.DB.batch([
    ...['scores', 'games', 'held'].map((table) => env.DB.prepare(`DELETE FROM ${table} WHERE time <= ?`).bind(now - KEEP_DAYS * DAY)),
    env.DB.prepare('DELETE FROM bans WHERE until <= ?').bind(now),
    env.DB.prepare('DELETE FROM protests WHERE net NOT IN (SELECT net FROM bans)'),
  ]);
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
}

// Runs a game on the score server: it picks each church, times each round and gives the
// next church only after a guess. The game talks to it through js/server-game.js.
// A game is kept under its random number, without a name or an IP address (see the Privacy page).
import churchFile from '../../data/churches.json' with { type: 'json' };
import specialistFile from '../../data/specialist.json' with { type: 'json' };
import { DAILY, LEVELS, ROUNDS, SPECIALIST, TIME_LIMITS, addDays, chooseByTier, chooseChurches, dailyChurches, dayOf, isOnLevel, nextStep, scoreGuess, tierOf } from '../../js/scoring.js';
import { isPerson } from './robot-check.js';

export const CHURCHES = [...churchFile.churches, ...specialistFile.churches];
const byId = new Map(CHURCHES.map((c) => [c.id, c]));
const MAX_LENGTH = 12_000; // the longest list of churches seen before
const MAX_SWAPS = 15; // for a whole game
const MAX_MS = 86_400_000;

export const isId = (id) => typeof id === 'string' && /^[a-z0-9]{12,32}$/.test(id);
export const findGame = async (id, env) => {
  const row = await env.DB.prepare('SELECT time, data, step FROM games WHERE id = ?').bind(id).first();
  return row && { ...row, game: JSON.parse(row.data) };
};
export const isOver = (game) => game.rounds.length === ROUNDS && game.rounds.every((r) => r.ms !== undefined);
/** The finished game in the form of an upload. */
export const toResult = (id, name, { level, day, limit, rounds }) => ({ id, name, level, ...(day && { day }), limit, rounds: rounds.map(({ church, guess, ms }) => ({ church, guess, ms })) });

/** What the game asks: 'new', 'start', 'swap', 'guess' or 'check'. Asking again gives the same answer. */
export async function playGame(what, request, env) {
  let body;
  const text = await request.text();
  if (text.length > MAX_LENGTH) return { error: 'Too large.' };
  try { body = JSON.parse(text); } catch { return { error: 'Not readable.' }; }
  if (!isId(body?.id)) return { error: 'Not readable.' };
  const now = Date.now();
  if (what === 'new') {
    const game = begin(body, now);
    if (!game) return { error: 'Not a game.' };
    await env.DB.prepare('INSERT OR IGNORE INTO games (id, time, data) VALUES (?, ?, ?)').bind(body.id, now, JSON.stringify(game)).run();
    const { game: kept } = await findGame(body.id, env);
    return { ok: true, next: given(kept, 0) };
  }
  if (what === 'check') { if (!await isPerson(body.robot, body.id, 'play', env)) return { error: 'Not checked.' }; } else if (!Number.isInteger(body.round) || body.round < 0 || body.round >= ROUNDS) return { error: 'Not this round.' };
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await findGame(body.id, env);
    if (!row) return { error: 'No such game.' };
    const before = JSON.stringify(row.game);
    const answer = MOVES[what](row.game, body, now);
    const after = JSON.stringify(row.game);
    if (answer.error || after === before) return answer;
    // Two requests at the same moment: the second one looks again at what the first one did.
    if (await env.DB.prepare('UPDATE games SET data = ?, step = step + 1 WHERE id = ? AND step = ? RETURNING step').bind(after, body.id, row.step).first()) return answer;
  }
  throw new Error('Too many requests for one game');
}

const given = (game, i) => { const { church, tier, limit } = game.rounds[i]; return { church, ...(tier && { tier, limit }) }; };

/** A new game, or null if it is not a possible one. */
export function begin({ level, day, limit, recent }, now) {
  const daily = level === 'daily', specialist = level === 'specialist';
  if (daily) {
    const today = dayOf(new Date(now));
    if (limit !== DAILY.limit || (day !== today && day !== addDays(today, -1) && day !== addDays(today, 1))) return null;
    const churches = dailyChurches(CHURCHES, day);
    return churches && { level, day, limit, plan: churches.map((c) => c.id), rounds: [{ church: churches[0].id }] };
  }
  if (typeof level !== 'string' || !Object.hasOwn(LEVELS, level)) return null;
  if (specialist ? limit !== SPECIALIST.limit : !TIME_LIMITS.includes(limit)) return null;
  // The churches this player has seen, oldest first. At most two thirds of the level, so there is always a choice.
  const pool = CHURCHES.filter((c) => isOnLevel(c, level));
  const seen = (Array.isArray(recent) ? recent : []).filter((id) => pool.some((c) => c.id === id)).slice(-Math.floor(pool.length * (specialist ? 1 : 0.65)));
  if (specialist) {
    const game = { level, limit, seen, swaps: 0, rounds: [] };
    addByTier(game, { tier: SPECIALIST.tier, limit: SPECIALIST.limit });
    return game;
  }
  const plan = chooseChurches(CHURCHES, level, seen).map((c) => c.id);
  return { level, limit, plan, rounds: [{ church: plan[0] }] };
}

function addByTier(game, { tier, limit }) {
  const { id } = chooseByTier(CHURCHES, tier, game.rounds.map((r) => r.church), game.seen);
  game.seen = [...game.seen.filter((c) => c !== id), id];
  game.rounds.push({ church: id, tier, limit });
}

const MOVES = {
  /** The robot check during the game was passed (js/robot-check.js). */
  check(game) { game.robot = true; return { ok: true }; },
  /** The player sees the church: the clock starts. */
  start(game, { round }, now) {
    const r = game.rounds[round];
    if (!r) return { error: 'Not this round.' };
    r.start ??= now;
    return { ok: true };
  },
  /** Another church of the same tier, for when a 360° view does not load. */
  swap(game, { round, church }) {
    const r = game.rounds[round];
    if (!r?.tier || r.start) return { error: 'Not this round.' };
    if (r.church === church) {
      if (game.swaps >= MAX_SWAPS) return { error: 'Too many.' };
      game.swaps++;
      addByTier(game, r);
      game.rounds.splice(round, 1);
    }
    return { ok: true, next: given(game, round) };
  },
  /** The guess ends the round, and the next church is given. */
  guess(game, { round, guess, zoom }, now) {
    const r = game.rounds[round];
    if (!r?.start) return { error: 'Not this round.' };
    if (r.ms === undefined) {
      if (guess !== null && !(Array.isArray(guess) && guess.length === 2 && guess.every(Number.isFinite) && Math.abs(guess[0]) <= 90 && Math.abs(guess[1]) <= 180)) return { error: 'Not a guess.' };
      const max = (r.limit ?? game.limit) * 1000 || MAX_MS;
      const took = Math.max(0, now - r.start);
      r.guess = guess && guess.map((x) => +x.toFixed(5));
      r.ms = Math.min(max, took);
      r.took = took;
      if (Number.isFinite(zoom)) r.zoom = zoom; // how far the map was zoomed in
      if (game.rounds.length < ROUNDS) {
        const church = byId.get(r.church);
        if (r.tier) addByTier(game, nextStep({ tier: tierOf(church), limit: r.limit }, scoreGuess(r.guess, church, game.level).points));
        else game.rounds.push({ church: game.plan[round + 1] });
      }
    }
    return { ok: true, ms: r.ms, ...(game.rounds[round + 1] && { next: given(game, round + 1) }) };
  },
};

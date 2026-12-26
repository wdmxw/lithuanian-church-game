// Challenge links. There is no server, so the link holds the whole game:
// the churches, the settings, the result of each round and, if wanted, the name.
// Everything read from a link is untrusted and is checked here.
import { LEVELS, ROUNDS, TIME_LIMITS, cleanName, isOnLevel, scoreGuess, seeded } from './scoring.js';

const VERSION = 1;
const LEVEL_KEYS = Object.keys(LEVELS).filter((level) => level !== 'specialist'); // its churches depend on the player
const NO_PIN = 0x7fffffff;
const STEP = 1e7; // guesses are kept to about a centimetre
export const NAME_LENGTH = 20;
const MAX_CODE = 700; // characters, far more than any real link has

/** A number for a text (FNV-1a). Also stands for a church, so that its id is not in the link. */
export function hash(data) {
  let h = 2166136261;
  for (let i = 0; i < data.length; i++) h = Math.imul(h ^ (typeof data === 'string' ? data.charCodeAt(i) : data[i]), 16777619);
  return h >>> 0;
}
export const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
/** The name as it may be shown: plain, on one line and not too long. */
export const shortName = (name) => [...cleanName(name)].slice(0, NAME_LENGTH).join('').trim();

// Makes the link look like random letters. It is not a secret, only not readable at a glance.
function scramble(bytes, key) {
  const random = seeded(`link ${key}`);
  return bytes.map((b) => b ^ Math.floor(random() * 256));
}

/**
 * The code for a link. game: { level, limit, seed, rounds: [{ church, guess, ms }] },
 * with the challenger's guesses. reply: { rounds: [{ guess, ms }], name } is the friend's result.
 */
export function encode(game, name = '', reply = null) {
  const bytes = [reply ? 1 : 0, LEVEL_KEYS.indexOf(game.level), TIME_LIMITS.indexOf(game.limit)];
  const number = (n) => bytes.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  const player = (rounds, name) => {
    for (const r of rounds) {
      number(r.guess ? Math.round(r.guess[0] * STEP) : NO_PIN);
      number(r.guess ? Math.round(r.guess[1] * STEP) : NO_PIN);
      number(Math.min(0xffffffff, Math.round(r.ms)));
    }
    const text = new TextEncoder().encode(shortName(name));
    bytes.push(text.length, ...text);
  };
  number(game.seed);
  for (const r of game.rounds) number(hash(r.church));
  player(game.rounds, name);
  if (reply) player(reply.rounds, reply.name);
  const check = hash([VERSION, ...bytes]);
  const all = [VERSION, check >>> 24, (check >>> 16) & 255, (check >>> 8) & 255, check & 255, ...scramble(bytes, check)];
  return btoa(String.fromCharCode(...all)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/**
 * Reads a code. Gives { level, limit, seed, churches, challenger: { name, rounds }, friend? },
 * or { error: 'broken' }, or { error: 'gone' } if one of its churches is no longer in the game.
 */
export function decode(code, churches) {
  try { return read(code, churches); } catch { return { error: 'broken' }; }
}

function read(code, churches) {
  const fail = () => { throw new Error('broken'); };
  if (typeof code !== 'string' || code.length > MAX_CODE || !/^[\w-]+$/.test(code)) fail();
  const all = Array.from(atob(code.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
  if (all[0] !== VERSION || all.length < 10) fail();
  const check = ((all[1] << 24) | (all[2] << 16) | (all[3] << 8) | all[4]) >>> 0;
  const bytes = scramble(all.slice(5), check);
  if (hash([VERSION, ...bytes]) !== check) fail();

  let at = 0;
  const byte = () => (at < bytes.length ? bytes[at++] : fail());
  const number = () => ((byte() << 24) | (byte() << 16) | (byte() << 8) | byte()) >>> 0;
  const kind = byte();
  if (kind > 1) fail();
  const level = LEVEL_KEYS[byte()] ?? fail();
  const limit = TIME_LIMITS[byte()] ?? fail();
  const seed = number();
  const hashes = Array.from({ length: ROUNDS }, number);
  if (new Set(hashes).size !== ROUNDS) fail();
  const player = () => {
    const rounds = Array.from({ length: ROUNDS }, () => {
      const lat = number() | 0, lng = number() | 0, ms = number();
      if (limit && ms > limit * 1000) fail();
      if (lat === NO_PIN && lng === NO_PIN) return { guess: null, ms };
      const guess = [lat / STEP, lng / STEP];
      if (Math.abs(guess[0]) > 90 || Math.abs(guess[1]) > 180) fail();
      return { guess, ms };
    });
    const length = byte();
    const text = Uint8Array.from({ length }, byte);
    return { name: shortName(new TextDecoder('utf-8', { fatal: true }).decode(text)), rounds };
  };
  const challenger = player();
  const friend = kind ? player() : undefined;
  if (at !== bytes.length) fail();

  const byHash = new Map(churches.map((c) => [hash(c.id), c]));
  const found = hashes.map((h) => byHash.get(h));
  if (found.some((c) => !c || !isOnLevel(c, level))) return { error: 'gone' };
  return { level, limit, seed, churches: found, challenger, ...(friend && { friend }) };
}

/** Both players round by round. winner: 'challenger', 'friend' or null. With equal points the faster one wins. */
export function compare({ churches, challenger, friend }) {
  const side = ({ rounds }) => {
    const scored = rounds.map((r, i) => ({ ...r, ...scoreGuess(r.guess, churches[i]) }));
    return { rounds: scored, points: scored.reduce((s, r) => s + r.points, 0), ms: scored.reduce((s, r) => s + r.ms, 0) };
  };
  const a = side(challenger), b = side(friend);
  const lead = a.points - b.points || b.ms - a.ms;
  return { challenger: a, friend: b, equal: a.points === b.points, winner: lead > 0 ? 'challenger' : lead < 0 ? 'friend' : null };
}

/** The challenges being played or finished in this browser. Anything damaged is left out. */
export function readChallenges(raw, churches) {
  return (Array.isArray(raw) ? raw : []).filter((g) => {
    if (!g || typeof g !== 'object' || typeof g.id !== 'string' || !Array.isArray(g.rounds)) return false;
    const c = decode(g.code, churches);
    return !c.error && !c.friend && g.level === c.level && g.limit === c.limit && g.seed === c.seed
      && Number.isInteger(g.index) && g.index >= 0 && g.index < ROUNDS && g.rounds.length === ROUNDS
      && g.rounds.every((r, i) => r?.church === c.churches[i].id && typeof r.done === 'boolean' && Number.isFinite(r.ms) && r.ms >= 0
        && (r.startedAt === null || Number.isFinite(r.startedAt))
        && (r.guess === null || (Array.isArray(r.guess) && r.guess.length === 2 && r.guess.every(Number.isFinite) && Math.abs(r.guess[0]) <= 90 && Math.abs(r.guess[1]) <= 180)))
      && (!g.hint || (Number.isInteger(g.hint.round) && [g.hint.circle?.lat, g.hint.circle?.lng, g.hint.circle?.km].every(Number.isFinite)));
  });
}

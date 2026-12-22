// Game rules. Shared by the browser, the local server and the GitHub Action,
// so an uploaded result is always re-scored with exactly the same code.

export const ROUNDS = 5;
export const MAX_POINTS = 5000;
export const MAX_TOTAL = ROUNDS * MAX_POINTS;

// Diagonal of the box around Lithuania. The bigger the map, the more
// forgiving the score, as in GeoGuessr.
export const MAP_SIZE_KM = 466;
// Guesses this close get full points.
export const PERFECT_KM = 0.1;

// The hint, once per game: a circle on the map with the church somewhere inside.
export const HINT_KM = 40;
// Each church has one of these levels in data/churches.json. A level also has all the
// churches of the easier ones. Each level has its own leaderboard.
export const LEVELS = {
  easy: { name: 'Easy', about: 'Famous churches, big cities and resorts' },
  medium: { name: 'Medium', about: 'Everything in Easy, plus less famous city churches and mid-size towns' },
  hard: { name: 'Hard', about: 'All churches, down to small towns and villages' },
};
const ORDER = Object.keys(LEVELS);
export const isOnLevel = (church, level) => ORDER.indexOf(church.level) <= ORDER.indexOf(level);
// How many of the five churches in a hard game are hard ones.
export const HARD_MIN = 1;
export const HARD_MAX = 4;
export const TIME_LIMITS = [0, 10, 30, 60, 120, 300]; // seconds, 0 = none

export function distanceKm([lat1, lng1], [lat2, lng2]) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function points(km) {
  if (km <= PERFECT_KM) return MAX_POINTS;
  return Math.round(MAX_POINTS * Math.exp((-10 * km) / MAP_SIZE_KM));
}

/**
 * Random churches for one game: avoids recent ones, at most two per town if possible.
 * A hard game gets HARD_MIN to HARD_MAX hard churches.
 */
export function chooseChurches(churches, level, recent = [], random = Math.random) {
  const order = churches
    .filter((c) => isOnLevel(c, level))
    .map((c) => ({ c, n: random() + (recent.includes(c.id) ? 1 + recent.indexOf(c.id) : 0) }))
    .sort((a, b) => a.n - b.n)
    .map(({ c }) => c);
  const towns = {};
  const spread = order.filter((c) => (towns[c.town] = (towns[c.town] ?? 0) + 1) <= 2);
  const picked = [];
  let hard = 0;
  for (const c of new Set([...spread, ...order])) {
    if (picked.length === ROUNDS) break;
    const isHard = c.level === 'hard';
    if (isHard && hard === HARD_MAX) continue;
    // Keep the last places free for hard churches that are still missing.
    if (level === 'hard' && !isHard && ROUNDS - picked.length <= HARD_MIN - hard) continue;
    picked.push(c);
    hard += isHard;
  }
  for (let i = picked.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [picked[i], picked[j]] = [picked[j], picked[i]];
  }
  return picked;
}

export function scoreGuess(guess, church) {
  if (!guess) return { km: null, points: 0 };
  const km = distanceKm(guess, [church.lat, church.lng]);
  return { km, points: points(km) };
}

/** A circle around the church, moved off centre so its middle is not the answer. */
export function hintCircle(church, random = Math.random) {
  const off = HINT_KM * 0.85 * Math.sqrt(random());
  const [north, east] = kmOffset(church.lat, off, random() * 2 * Math.PI);
  return { lat: church.lat + north, lng: church.lng + east, km: HINT_KM };
}
/** Degrees of latitude and longitude for a distance in a direction. */
export function kmOffset(lat, km, angle) {
  return [(km * Math.cos(angle)) / 111.2, (km * Math.sin(angle)) / (111.2 * Math.cos((lat * Math.PI) / 180))];
}

export function cleanName(name) {
  return String(name ?? '')
    .normalize('NFC')
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Checks an uploaded result and returns the leaderboard entry for it.
 * The points are worked out here from the guesses; a total sent by the
 * player is never used. Throws an Error with a readable message if invalid.
 */
export function buildEntry(raw, churches, date = new Date()) {
  const fail = (m) => { throw new Error(m); };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('Result is not readable.');
  if (typeof raw.id !== 'string' || !/^[a-z0-9]{12,32}$/.test(raw.id)) fail('Result id is invalid.');
  const name = cleanName(raw.name);
  if (!name || [...name].length > 20) fail('Name must be 1 to 20 characters.');
  if (typeof raw.level !== 'string' || !Object.hasOwn(LEVELS, raw.level)) fail('Unknown level. Reload the game to get the newest version.');
  if (!TIME_LIMITS.includes(raw.limit)) fail('Unknown time limit.');
  if (!Array.isArray(raw.rounds) || raw.rounds.length !== ROUNDS) fail(`A game has ${ROUNDS} rounds.`);

  const byId = new Map(churches.map((c) => [c.id, c]));
  const seen = new Set();
  let score = 0;
  let timeMs = 0;
  const rounds = raw.rounds.map((r) => {
    const church = byId.get(r?.church);
    if (!church) fail('Unknown church in result.');
    if (!isOnLevel(church, raw.level)) fail('A church does not belong to this level.');
    if (seen.has(church.id)) fail('The same church appears twice.');
    seen.add(church.id);
    let guess = null;
    if (r.guess !== null) {
      if (!Array.isArray(r.guess) || r.guess.length !== 2 || !r.guess.every(Number.isFinite)) fail('Invalid guess.');
      const [lat, lng] = r.guess;
      if (Math.abs(lat) > 90 || Math.abs(lng) > 180) fail('Invalid guess.');
      guess = [+lat.toFixed(5), +lng.toFixed(5)];
    }
    const maxMs = raw.limit ? raw.limit * 1000 : 86_400_000;
    if (!Number.isInteger(r.ms) || r.ms < 0 || r.ms > maxMs) fail('Invalid round time.');
    const pts = scoreGuess(guess, church).points;
    score += pts;
    timeMs += r.ms;
    return { church: church.id, guess, points: pts, ms: r.ms };
  });
  return { id: raw.id, name, score, timeMs, level: raw.level, limit: raw.limit, date: date.toISOString(), rounds };
}

export function rank(a, b) {
  return b.score - a.score || a.timeMs - b.timeMs || a.date.localeCompare(b.date);
}

/** Checks results from the upload inbox and returns entries for the ones the board has not handled yet. */
export function newResults(results, board, churches) {
  return (Array.isArray(results) ? results : []).flatMap((r) => {
    if (!Number.isSafeInteger(r?.time) || r.time <= (board.lastUpload ?? 0)) return [];
    try { return [buildEntry(r.raw, churches, new Date(r.time))]; } catch { return []; }
  });
}

export const MAX_ENTRIES = 500; // on each level

/** Adds an entry to the leaderboard. Returns false if it is already there. */
export function addEntry(board, entry) {
  if (board.entries.some((e) => e.id === entry.id)) return false;
  board.entries.push(entry);
  board.entries.sort(rank);
  const count = {};
  board.entries = board.entries.filter((e) => (count[e.level] = (count[e.level] ?? 0) + 1) <= MAX_ENTRIES);
  return true;
}

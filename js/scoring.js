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
  specialist: { name: 'Specialist', about: 'Tiny villages and unknown churches. The better you guess, the harder and faster it gets' },
};
const ORDER = Object.keys(LEVELS);
// The Specialist level has the hard churches and its own (data/specialist.json), and nothing easier.
export const isOnLevel = (church, level) => (level === 'specialist' ? ['hard', level].includes(church.level) : ORDER.indexOf(church.level) <= ORDER.indexOf(level));
// How many of the five churches in a hard game are hard ones.
export const HARD_MIN = 1;
export const HARD_MAX = 4;
// The daily challenge: the same five churches for everyone, one try. It has its own leaderboard for each day.
export const DAILY = { name: 'Daily', limit: 60, from: '2026-12-23', hardChance: 1 / 3 };
// The Specialist level. Each church has a tier from 1 to 5; the hard ones are tier 1. The points of
// a round decide the tier and the seconds of the next: `good` or more is harder and faster, less than `fair` the opposite.
export const SPECIALIST = { tier: 2, hardest: 5, limit: 25, shortest: 10, change: 4, good: 3000, fair: 1000 };
export const tierOf = (church) => church.tier ?? 1;
export function nextStep({ tier, limit }, points) {
  if (points >= SPECIALIST.good) return { tier: Math.min(SPECIALIST.hardest, tier + 1), limit: Math.max(SPECIALIST.shortest, limit - SPECIALIST.change) };
  if (points >= SPECIALIST.fair) return { tier, limit };
  return { tier: Math.max(1, tier - 1), limit: Math.min(SPECIALIST.limit, limit + SPECIALIST.change) };
}
/** A church of this tier that is not in the game yet: one not seen before, or else the one seen longest ago. recent is oldest first. */
export function chooseByTier(churches, tier, used, recent = [], random = Math.random) {
  return churches.filter((c) => isOnLevel(c, 'specialist') && tierOf(c) === tier && !used.includes(c.id))
    .map((c) => ({ c, n: recent.includes(c.id) ? 1 + recent.indexOf(c.id) : random() }))
    .sort((a, b) => a.n - b.n)[0]?.c;
}
export const TIME_LIMITS = [0, 10, 30, 60, 120, 300]; // seconds, 0 = none

export function distanceKm([lat1, lng1], [lat2, lng2]) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Specialist: full points up to 50 m, a little less up to 100 m, then a steep fall. */
function specialistPoints(km) {
  const steep = (d) => MAX_POINTS * Math.exp(-d / 4);
  if (km <= 0.05) return MAX_POINTS;
  return Math.round(km < 0.1 ? MAX_POINTS - (MAX_POINTS - steep(0.1)) * ((km - 0.05) / 0.05) : steep(km));
}
export function points(km, level) {
  if (level === 'specialist') return specialistPoints(km);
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

/** Random numbers that are the same everywhere for the same text. */
export function seeded(text) {
  let a = 2166136261;
  for (let i = 0; i < text.length; i++) a = Math.imul(a ^ text.charCodeAt(i), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const vilnius = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vilnius', year: 'numeric', month: '2-digit', day: '2-digit' });
/** The date in Lithuania, such as 2026-12-23. A new daily challenge starts at midnight there. */
export const dayOf = (date = new Date()) => vilnius.format(date);
export const addDays = (day, n) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

const dailyDone = new WeakMap(); // the days worked out so far, for each church list
/**
 * The daily challenge's churches. One of the first two is a "famous" one, which almost everyone knows.
 * Of the other four at least two are medium, and on a third of the days exactly one is hard.
 * It goes through all the days so far, so that churches do not come back too soon.
 */
export function dailyChurches(churches, day) {
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || !(day >= DAILY.from) || Number.isNaN(Date.parse(day))) return null;
  let done = dailyDone.get(churches);
  if (!done) dailyDone.set(churches, (done = { games: new Map(), used: [], next: DAILY.from })); // used: oldest first
  if (done.games.has(day)) return done.games.get(day);
  const sorted = [...churches].sort((a, b) => (a.id < b.id ? -1 : 1));
  const pools = { famous: sorted.filter((c) => c.famous) };
  for (const level of ORDER) pools[level] = sorted.filter((c) => c.level === level && !c.famous);
  for (; done.next <= day; done.next = addDays(done.next, 1)) {
    const random = seeded(`daily ${done.next}`);
    const game = [];
    const add = (kind) => {
      const pool = pools[kind];
      const resting = done.used.filter((c) => pool.includes(c)).slice(-Math.floor(pool.length * 0.6));
      const free = pool.filter((c) => !resting.includes(c) && !game.includes(c));
      const spread = free.filter((c) => game.filter((g) => g.town === c.town).length < 2);
      const from = spread.length ? spread : free;
      game.push(from[Math.floor(random() * from.length)]);
    };
    const hard = random() < DAILY.hardChance;
    for (const kind of ['famous', 'medium', 'medium', hard ? 'hard' : random() < 0.5 ? 'easy' : 'medium', random() < 0.5 ? 'easy' : 'medium']) add(kind);
    done.used = [...done.used.filter((c) => !game.includes(c)), ...game];
    const [first, ...rest] = game;
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    rest.splice(random() < 0.5 ? 0 : 1, 0, first);
    done.games.set(done.next, rest);
  }
  return done.games.get(day);
}

export function scoreGuess(guess, church, level) {
  if (!guess) return { km: null, points: 0 };
  const km = distanceKm(guess, [church.lat, church.lng]);
  return { km, points: points(km, level) };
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
  const daily = raw.level === 'daily';
  const specialist = raw.level === 'specialist';
  if (!daily && (typeof raw.level !== 'string' || !Object.hasOwn(LEVELS, raw.level))) fail('Unknown level. Reload the game to get the newest version.');
  if (specialist ? raw.limit !== SPECIALIST.limit : !TIME_LIMITS.includes(raw.limit)) fail('Unknown time limit.');
  if (!Array.isArray(raw.rounds) || raw.rounds.length !== ROUNDS) fail(`A game has ${ROUNDS} rounds.`);
  if (daily) {
    if (raw.limit !== DAILY.limit) fail('Unknown time limit.');
    // Yesterday's is fine too, for those who play around midnight.
    const today = dayOf(date);
    if (raw.day !== today && raw.day !== addDays(today, -1)) fail('This daily challenge is over.');
    const right = dailyChurches(churches, raw.day);
    if (!right || right.some((c, i) => c.id !== raw.rounds[i]?.church)) fail('These are not the churches of the daily challenge.');
  }

  const byId = new Map(churches.map((c) => [c.id, c]));
  const seen = new Set();
  let score = 0;
  let timeMs = 0;
  let step = { tier: SPECIALIST.tier, limit: SPECIALIST.limit };
  const rounds = raw.rounds.map((r) => {
    const church = byId.get(r?.church);
    if (!church) fail('Unknown church in result.');
    if (!daily && !isOnLevel(church, raw.level)) fail('A church does not belong to this level.');
    if (seen.has(church.id)) fail('The same church appears twice.');
    seen.add(church.id);
    if (specialist && tierOf(church) !== step.tier) fail('These are not the right churches for this game.');
    let guess = null;
    if (r.guess !== null) {
      if (!Array.isArray(r.guess) || r.guess.length !== 2 || !r.guess.every(Number.isFinite)) fail('Invalid guess.');
      const [lat, lng] = r.guess;
      if (Math.abs(lat) > 90 || Math.abs(lng) > 180) fail('Invalid guess.');
      guess = [+lat.toFixed(5), +lng.toFixed(5)];
    }
    const maxMs = specialist ? step.limit * 1000 : raw.limit ? raw.limit * 1000 : 86_400_000;
    if (!Number.isInteger(r.ms) || r.ms < 0 || r.ms > maxMs) fail('Invalid round time.');
    const pts = scoreGuess(guess, church, raw.level).points;
    step = nextStep(step, pts);
    score += pts;
    timeMs += r.ms;
    return { church: church.id, guess, points: pts, ms: r.ms };
  });
  return { id: raw.id, name, score, timeMs, level: raw.level, ...(daily && { day: raw.day }), limit: raw.limit, date: date.toISOString(), rounds };
}

export function rank(a, b) {
  return b.score - a.score || a.timeMs - b.timeMs || a.date.localeCompare(b.date);
}

/** Checks results from the upload inbox and returns entries for the ones the board has not handled yet. */
export function newResults(results, board, churches) {
  return (Array.isArray(results) ? results : []).flatMap((r) => {
    if (!Number.isSafeInteger(r?.time) || r.time <= (board.lastUpload ?? 0)) return [];
    // at: when it was sent, if it had to wait for the owner's OK. Only the score server can add it.
    const at = Number.isSafeInteger(r.raw?.at) && r.raw.at < r.time ? r.raw.at : r.time;
    try { return [buildEntry(r.raw, churches, new Date(at))]; } catch { return []; }
  });
}

export const MAX_ENTRIES = 500; // on each level, and for each day of the daily challenge
export const DAILY_KEEP_DAYS = 14;

export const sameBoard = (a, b) => a.level === b.level && a.day === b.day;
const nameKey = (name) => cleanName(name).toLowerCase();
/** In the daily challenge a name can be on the board once a day: one try each. */
export const nameTaken = (entries, entry) => entry.level === 'daily' && entries.some((e) => sameBoard(e, entry) && e.id !== entry.id && nameKey(e.name) === nameKey(entry.name));

/** Adds an entry to the leaderboard. Returns false if it is already there. */
export function addEntry(board, entry) {
  if (board.entries.some((e) => e.id === entry.id) || nameTaken(board.entries, entry)) return false;
  board.entries.push(entry);
  board.entries.sort(rank);
  const count = {};
  const newest = board.entries.reduce((d, e) => (e.day > d ? e.day : d), DAILY.from);
  board.entries = board.entries.filter((e) => {
    if (e.day && e.day <= addDays(newest, -DAILY_KEEP_DAYS)) return false;
    const key = e.day ?? e.level;
    return (count[key] = (count[key] ?? 0) + 1) <= MAX_ENTRIES;
  });
  return true;
}

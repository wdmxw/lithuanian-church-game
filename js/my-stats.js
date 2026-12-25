// The player's own stats and daily streaks. They are kept only in this browser and never sent anywhere.
import { LEVELS, MAX_POINTS, MAX_TOTAL, addDays } from './scoring.js';

export const NEAR_KM = 10; // a guess this close is a good one
export const COUNTY_MIN = 3; // guesses in a county before it is shown
export const STAT_LEVELS = ['daily', ...Object.keys(LEVELS)];
const KEEP_IDS = 200; // the last finished games, so that none is counted twice

const amount = (n, max = Infinity) => (Number.isFinite(n) && n >= 0 && n <= max ? n : null);
const count = (n) => (Number.isSafeInteger(n) && n > 0 ? n : null);
const isDay = (d) => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d));
const list = (o) => (Array.isArray(o) ? o : []);
const entries = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.entries(o) : []);

/** Makes sense of what the browser had saved. Anything damaged is left out. */
export function readStats(raw) {
  const stats = { levels: {}, churches: {}, days: [], ids: [] };
  for (const [level, s] of entries(raw?.levels)) {
    const n = count(s?.n), sum = amount(s?.sum, MAX_TOTAL * n), best = amount(s?.best, MAX_TOTAL);
    if (STAT_LEVELS.includes(level) && n && sum !== null && best !== null) stats.levels[level] = { n, sum, best };
  }
  for (const [id, s] of entries(raw?.churches)) {
    const n = count(s?.n), points = amount(s?.points, MAX_POINTS * n), km = amount(s?.km), best = amount(s?.best);
    if (/^[a-z0-9][\w-]*$/i.test(id) && n && points !== null && km !== null && best !== null) stats.churches[id] = { n, points, km, best, near: Math.min(n, count(s.near) ?? 0) };
  }
  stats.days = [...new Set(list(raw?.days).filter(isDay))].sort();
  stats.ids = list(raw?.ids).filter((id) => typeof id === 'string').slice(-KEEP_IDS);
  return stats;
}

/**
 * Adds a finished game: { id, level, day, rounds: [{ church, km, points }] }.
 * km is null for a round without a pin. Returns false if the game is already counted.
 */
export function addGame(stats, { id, level, day, rounds }) {
  if (stats.ids.includes(id)) return false;
  stats.ids = [...stats.ids, id].slice(-KEEP_IDS);
  const score = rounds.reduce((sum, r) => sum + r.points, 0);
  const s = (stats.levels[level] ??= { n: 0, sum: 0, best: 0 });
  s.n++; s.sum += score; s.best = Math.max(s.best, score);
  for (const r of rounds) {
    if (r.km === null) continue; // no pin: 0 points, but no distance
    const c = (stats.churches[r.church] ??= { n: 0, points: 0, km: 0, best: r.km, near: 0 });
    c.n++; c.points += r.points; c.km += r.km; c.best = Math.min(c.best, r.km);
    if (r.km <= NEAR_KM) c.near++;
  }
  if (level === 'daily' && isDay(day) && !stats.days.includes(day)) stats.days = [...stats.days, day].sort();
  return true;
}

/** Daily challenges finished on days in a row. Until today is over, a streak that reached yesterday is still alive. */
export function streaks(days, today) {
  const done = new Set(days);
  let longest = 0;
  for (const day of done) {
    if (done.has(addDays(day, -1))) continue; // not the first day of a row
    let n = 1;
    while (done.has(addDays(day, n))) n++;
    longest = Math.max(longest, n);
  }
  const last = done.has(today) ? today : addDays(today, -1);
  let current = 0;
  while (done.has(addDays(last, -current))) current++;
  return { current, longest, playedToday: done.has(today) };
}

/** What the page shows about the guesses. */
export function guessStats(stats) {
  const all = Object.entries(stats.churches);
  const sum = (key) => all.reduce((total, [, c]) => total + c[key], 0);
  const n = sum('n');
  const best = all.reduce((a, b) => (!a || b[1].best < a[1].best ? b : a), null);
  return { n, average: n ? sum('km') / n : null, near: sum('near'), best: best && { church: best[0], km: best[1].best } };
}

/** The best and the worst county by average points. countyOf gives a church's county. */
export function countyStats(stats, countyOf) {
  const counties = {};
  for (const [id, c] of Object.entries(stats.churches)) {
    const county = countyOf(id);
    if (!county) continue;
    const s = (counties[county] ??= { county, n: 0, points: 0 });
    s.n += c.n; s.points += c.points;
  }
  const order = Object.values(counties).filter((s) => s.n >= COUNTY_MIN).map((s) => ({ ...s, average: s.points / s.n })).sort((a, b) => b.average - a.average);
  return { best: order[0] ?? null, worst: order.length > 1 ? order.at(-1) : null };
}

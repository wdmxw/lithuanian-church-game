// The church collection: which churches the player has found. Kept only in this browser.
import { LEVELS, dayOf } from './scoring.js';

export const FOUND_KM = 10; // a guess this close finds the church
const isDay = (d) => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d));

/** Makes sense of what the browser had saved: { id: { date, km } }. Anything damaged is left out. */
export function readFound(raw) {
  const found = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return found;
  for (const [id, f] of Object.entries(raw)) {
    if (/^[a-z0-9][\w-]*$/i.test(id) && isDay(f?.date) && Number.isFinite(f.km) && f.km >= 0 && f.km <= FOUND_KM) found[id] = { date: f.date, km: f.km };
  }
  return found;
}

/** Adds a guess. A church once found stays found, with the day of the first time and the best distance. Returns false if nothing changed. */
export function addFound(found, church, km, day = dayOf()) {
  if (km === null || km > FOUND_KM) return false;
  const old = found[church];
  if (old && old.km <= km) return false;
  found[church] = { date: old?.date ?? day, km };
  return true;
}

/** The found churches, and only the number of the others on each level. */
export function progress(churches, found) {
  const missing = churches.filter((c) => !Object.hasOwn(found, c.id));
  return {
    found: churches.filter((c) => Object.hasOwn(found, c.id)),
    all: churches.length,
    left: Object.fromEntries(Object.keys(LEVELS).map((level) => [level, missing.filter((c) => c.level === level).length])),
  };
}

/** Text without capitals and accents, so that "sv onos" finds "Šv. Onos". */
export const plain = (text) => text.toLowerCase().replace(/['’]/g, '').normalize('NFD').replace(/[^\p{L}\p{N}]+/gu, (s) => (/\p{M}/u.test(s) && !/\s/.test(s) ? '' : ' ')).trim();

/** The found churches that fit the search and the filters. info is data/church-info.json. */
export function filterFound(list, info, { text = '', county = '', style = '' } = {}) {
  const words = plain(text).split(' ').filter(Boolean);
  return list.filter((c) => {
    const i = info.churches[c.id];
    if (!i) return !words.length && !county && !style;
    const place = info.municipalities[i.municipality];
    if (county && place?.county !== county) return false;
    if (style && !i.styles?.includes(style)) return false;
    const all = plain([c.name, c.town, i.name.en, i.name.lt, place?.en, place?.lt, info.counties[place?.county]?.en, info.counties[place?.county]?.lt].filter(Boolean).join(' '));
    return words.every((w) => all.includes(w));
  });
}

/** Is a round of this saved game being played right now? Its time limit may have run out by itself. */
export function inRound(game, now = Date.now()) {
  const r = Array.isArray(game?.rounds) ? game.rounds.find((r) => r && !r.done && r.startedAt) : null;
  const limit = r?.limit ?? game?.limit; // on the Specialist level each round has its own
  return !!r && !(limit && now - r.startedAt >= limit * 1000);
}

import { awayTimes, comeBack, leave } from './away.js';
import { showBlocked, startBlocked } from './blocked.js';
import { DAILY, LEVELS, MAX_POINTS, MAX_TOTAL, ROUNDS, SPECIALIST, TIME_LIMITS, buildEntry, chooseByTier, chooseChurches, cleanName, addDays, dailyChurches, dayOf, hintCircle, isOnLevel, nameTaken, nextStep, scoreGuess, seeded } from './scoring.js';
import { decode, encode, newSeed, readChallenges, shortName } from './challenge.js';
import { askName, challengeLink, drawIntro, drawProblem, drawReply, replyLink, versus } from './challenge-page.js';
import { PanoViewer, panoLink } from './pano.js';
import { PhotoViewer } from './viewer.js';
import { ResultMap, clickThroughCredits, createMap, drawCircle, marker, showCircle, showLithuania } from './maps.js';
import { addFound, inRound, readFound } from './collection.js';
import { CollectionPage } from './collection-page.js';
import { loadInfo, said } from './church-info.js';
import { addNewest, agreeToCount, countGame, loadLeaderboard, local, newId, playerChoice, postToServer, refuseToCount, rememberUpload, sendOnline, uploadMethod } from './store.js';
import { addGame, readStats, streaks } from './my-stats.js';
import { drawMyStats } from './my-stats-page.js';
import { passCheck } from './robot.js';
import { allTold, checkPlayer, hasServer, swapChurch, tell, waitForChurch } from './server-game.js';
import { errorText, mark, num, rich, say, startLanguage, t } from './i18n.js';
import { shareText } from './share-text.js';
import { gameLink, shareButton } from './share.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const photoSrc = (p) => `photos/${p.file}`;
const phone = matchMedia('(max-width: 760px), (max-height: 480px)');

function fmtDistance(km) {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km < 10 ? num(km, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : Math.round(km)} km`;
}
function fmtTime(ms) {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}
const fmtClock = (s) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
const fmtLimit = (s) => (!s ? t('none') : s < 60 ? `${s} s` : `${s / 60} min`);

let churches = [];
let everything = []; // with the churches of the Specialist level, which are nowhere else in the game
let byId = new Map();
const settings = { level: 'easy', limit: 0, ...local.get('settings', {}) };
if (!TIME_LIMITS.includes(settings.limit)) settings.limit = 0;
if (!Object.hasOwn(LEVELS, settings.level)) settings.level = 'easy';
const levelNames = () => Object.keys(LEVELS).filter((k) => k !== 'specialist' || everything.length > churches.length).map((k) => [k, t(`level.${k}`)]);

/* ---------- Screens ---------- */

function show(screen) {
  document.body.dataset.screen = screen;
  if (screen !== 'game') scrollTo(0, 0);
}
function route() {
  const name = location.hash.replace(/^#\/?/, '');
  if (name === 'game') return game ? show('game') : void (location.hash = '#/');
  if (/^[cr]\//.test(name)) return openLink(...name.split('/'));
  if (name === 'leaderboard') { show('leaderboard'); return drawBoard(); }
  if (name === 'stats') { show('stats'); return drawStats(); }
  if (name === 'credits') { show('credits'); return drawCredits(); }
  if (/^collection(\/|$)/.test(name)) { show('collection'); return drawCollection(name.split('/')[1]); }
  if (name === 'privacy') { show('privacy'); return drawChoice(); }
  // No '#/' at the end, so that people copy and share the clean link.
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  show('home');
  drawNews();
  drawChoice();
  drawDaily();
  drawResume();
  loadTopScores();
}

/** The bar about the Specialist level. It goes away for everyone at this time, or when the player closes it. */
const NEWS_UNTIL = Date.parse('2026-12-28T20:25:00+02:00');
function drawNews() { $('news').hidden = Date.now() >= NEWS_UNTIL || local.get('newsSeen', false) || everything.length === churches.length; }
function closeNews() { local.set('newsSeen', true); $('news').hidden = true; }
function tryNews() {
  closeNews();
  settings.level = boardLevel = 'specialist';
  local.set('settings', settings);
  drawSetup();
  drawTopScores();
  const play = $('setup').querySelector('[type="submit"]');
  play.scrollIntoView({ block: 'center' });
  play.focus({ preventScroll: true });
}

function drawResume() {
  const saved = savedGame();
  $('resume').hidden = !saved;
  if (saved) $('resume').textContent = isFinished(saved)
    ? t('resume.upload', { score: total(saved), level: t(`level.${saved.level}`) })
    : t('resume.level', { level: t(`level.${saved.level}`) });
  $('resume-challenge').hidden = !savedChallenges().some((g) => !isFinished(g));
}

/** After a change of language: writes the texts again. The game itself is not touched. */
function redraw() {
  drawSetup();
  drawChoice();
  drawDaily();
  drawResume();
  drawTopScores();
  if (document.body.dataset.screen === 'challenge') route();
  if (document.body.dataset.screen === 'leaderboard') drawBoardTables();
  if (document.body.dataset.screen === 'stats') drawStats();
  if ($('credit-list').childElementCount) { $('credit-list').replaceChildren(); drawCredits(); }
  if (document.body.dataset.screen === 'collection') drawCollection(location.hash.split('/')[2]);
  if (game && !$('result').hidden) {
    if ($('result').dataset.view === 'round') drawRoundFacts(); else if (game.code) drawVersus(); else drawFinalRounds();
  }
}

function segments(box, name, options, value, onChange) {
  box.replaceChildren(...options.map(([v, text]) => {
    const input = el('input', { type: 'radio', name, checked: v === value });
    input.addEventListener('change', () => onChange(v));
    return el('label', {}, input, el('span', { textContent: text }));
  }));
}

function drawSetup() {
  const about = () => {
    $('church-count').textContent = t('free.churches', { n: everything.filter((c) => isOnLevel(c, settings.level)).length });
    $('limit-box').hidden = settings.level === 'specialist';
    $('level-about').textContent = t(`about.${settings.level}`);
  };
  about();
  segments($('levels'), 'level', levelNames(), settings.level, (v) => {
    settings.level = boardLevel = v;
    local.set('settings', settings);
    about();
    drawTopScores();
  });
  segments($('limits'), 'limit', TIME_LIMITS.map((s) => [s, fmtLimit(s)]), settings.limit, (v) => { settings.limit = v; local.set('settings', settings); });
}

/* ---------- Leaderboard ---------- */

function boardTable(entries, compact, empty = t('board.empty')) {
  if (!entries.length) return el('p', { className: 'empty', textContent: empty });
  const daily = entries[0].level === 'daily', specialist = entries[0].level === 'specialist';
  const table = el('table', { className: compact ? 'compact' : '' });
  if (!compact) table.append(el('thead', {}, el('tr', {}, ...['#', t('board.player'), t('board.score'), ...(daily ? [t('board.time')] : [...(specialist ? [] : [t('round-time')]), t('board.time'), t('board.date')])].map((text) => el('th', { textContent: text })))));
  table.append(el('tbody', {}, ...entries.map((e, i) => {
    const name = el('td', { className: 'name', textContent: e.name });
    const row = el('tr', { className: `place-${i + 1}` }, el('td', { className: 'place', textContent: i + 1 }), name, el('td', { className: 'score', textContent: num(e.score) }));
    if (!compact) row.append(
      ...(daily || specialist ? [] : [el('td', { textContent: fmtLimit(e.limit) })]),
      el('td', { textContent: fmtClock(e.timeMs / 1000) }),
      ...(daily ? [] : [el('td', { textContent: e.date.slice(0, 10) })]));
    return row;
  })));
  return table;
}
const boardError = () => el('p', { className: 'empty', textContent: t('board.error') });

// Each level has its own leaderboard. The file is read once per visit to a screen, so switching level is instant.
let entries = null;
let boardFailed = false;
let boardLevel = settings.level;
const onDay = (day, count) => entries.filter((e) => e.day === day).slice(0, count);
const onLevel = (level, count) => entries.filter((e) => e.level === level).slice(0, count);
/** Draws the shared file first, then again with the newest uploads, which take a little longer. */
async function readBoard(draw, fail) {
  let board;
  boardFailed = false;
  try { board = await loadLeaderboard(); } catch { entries = null; boardFailed = true; return fail(); }
  entries ??= board.entries;
  draw();
  board = await addNewest(board, everything).catch(() => board);
  entries = board.entries;
  draw();
}
function drawTopScores() {
  $('top-title').textContent = t('top.title', { level: t(`level.${settings.level}`) });
  if (!entries) return boardFailed && $('top-scores').replaceChildren(boardError());
  $('top-scores').replaceChildren(boardTable(onLevel(settings.level, 5), true));
  $('daily-scores').replaceChildren(boardTable(onDay(dayOf(), 3), true, t('board.empty-today')));
}
async function loadTopScores() {
  drawTopScores();
  await readBoard(drawTopScores, () => $('top-scores').replaceChildren(boardError()));
}
function drawBoardTables() {
  segments($('board-levels'), 'board-level', [['daily', t('level.daily')], ...levelNames()], boardLevel, (v) => { boardLevel = v; drawBoardTable(); });
  drawBoardTable();
}
function drawBoardTable() {
  if (!entries) return boardFailed && $('board').replaceChildren(boardError());
  const today = dayOf();
  $('board').replaceChildren(...(boardLevel === 'daily' ? [
    el('h2', { textContent: t('board.today') }), boardTable(onDay(today, 100), false, t('board.empty-today')),
    el('h2', { textContent: t('board.yesterday') }), boardTable(onDay(addDays(today, -1), 100), false, t('board.none')),
  ] : [boardTable(onLevel(boardLevel, 100))]));
}
async function drawBoard() {
  drawBoardTables();
  await readBoard(drawBoardTable, () => $('board').replaceChildren(boardError()));
}

function creditNodes(p) {
  return [t('photo-by'), el('a', { href: p.page, target: '_blank', rel: 'noopener', textContent: p.author }), ', ',
    p.licenceUrl ? el('a', { href: p.licenceUrl, target: '_blank', rel: 'noopener', textContent: p.licence }) : p.licence];
}
function drawCredits() {
  if ($('credit-list').childElementCount) return;
  $('credit-list').append(...churches.map((c) => el('div', {}, el('h3', { textContent: c.name }), ...c.photos.map((p) => el('p', {}, ...creditNodes(p))))));
}

/* ---------- The collection of found churches, kept only in this browser ---------- */

const found = () => readFound(local.get('found', null));
/** Adds the church of the round that was just finished, if the guess was close enough. */
function addToCollection() {
  const r = current();
  if (byId.get(r.church).level === 'specialist') return;
  const all = found();
  if (addFound(all, r.church, scoreGuess(r.guess, byId.get(r.church)).km)) local.set('found', all);
}
/** A game with a round being played right now, here or in another tab. */
const liveGame = () => [savedDaily(), savedGame(), ...otherGames()].find((g) => g && inRound(g));
/** Challenges from a friend have their own place. */
const otherGames = () => { const list = local.get('challenges', []); return Array.isArray(list) ? list : []; };
let collection, busyTimer;
function drawCollection(id) {
  collection ??= new CollectionPage(churches, { el, fmtDistance, creditNodes, photoSrc });
  const live = liveGame();
  clearTimeout(busyTimer);
  if (!live) return collection.open(found(), id);
  // Closed in the middle of a round: it could help to find the church.
  collection.part('c-busy');
  $('c-end').hidden = $('c-end-about').hidden = live.level === 'daily';
  $('c-continue').onclick = () => { const g = liveGame(); if (g?.code) location.hash = `#/c/${g.code}/play`; else if (g) resumeGame(g); else route(); };
  $('c-end').onclick = () => { endGame(live); route(); };
  if (live.limit) busyTimer = setTimeout(() => { if (document.body.dataset.screen === 'collection') route(); }, timeLimit(live) * 1000 - (Date.now() - live.rounds.find((r) => !r.done).startedAt) + 100);
}
/** Forgets an unfinished game, when the player asks for it. */
function endGame(g) {
  if (local.get('game', null)?.id === g.id) local.remove('game');
  if (g.code) local.set('challenges', otherGames().filter((c) => c?.id !== g.id));
  if (game?.id === g.id) { clearInterval(ticker); game = null; }
}

/* ---------- Counting players, only if they agree ---------- */

function drawChoice() {
  const choice = playerChoice();
  $('choice-now').textContent = choice === null || choice === 'no' ? t('choice.not-counted') : t('choice.counted');
  $('choice-yes').hidden = !(choice === null || choice === 'no');
  $('choice-no').hidden = choice === 'no';
  $('choice-no').textContent = choice === null ? t('no-thanks') : t('choice.stop');
}
async function choose(yes) {
  say($('choice-error'), () => '');
  try {
    if (yes) agreeToCount(); else await refuseToCount();
  } catch { say($('choice-error'), () => t('choice.error')); }
  drawChoice();
}

/* ---------- The player's own stats, kept only in this browser ---------- */

const myStats = () => readStats(local.get('my-stats', null));
function drawStats() {
  const stats = myStats();
  $('my-delete').hidden = !Object.keys(stats.levels).length && !local.get('found', null);
  drawMyStats($('my-stats'), stats, { el, fmtDistance });
}
/** Adds the game that was just finished. */
function addToStats() {
  const stats = myStats();
  const { id, level, day, rounds } = game;
  if (addGame(stats, { id, level, day, rounds: rounds.map((r) => ({ church: r.church, ...scoreGuess(r.guess, byId.get(r.church), level) })) })) local.set('my-stats', stats);
}
function deleteStats() {
  local.remove('my-stats');
  local.remove('found');
  drawStats();
}
const streakText = (n) => `🔥 ${t('streak', { n })}`;

/* ---------- Game ---------- */

let game = null;
let mapTouched = false;
let viewer, panos, guessMap, resultMap, results, pin, ticker;

const isFinished = (g) => g.rounds.every((r) => r.done);
/** The game to go back to: one that is not finished, or whose result is not uploaded yet. */
function savedGame() {
  const g = local.get('game', null);
  const ok = g && Object.hasOwn(LEVELS, g.level) && g.rounds?.length === ROUNDS && g.rounds.every((r, i) => byId.has(r.church) || (r.church === null && i > g.index)) && !(isFinished(g) && g.uploaded);
  return ok ? g : null;
}
/** Today's daily challenge, if this browser has started it. It has its own place, so other games do not overwrite it. */
function savedDaily() {
  const g = local.get('daily', null);
  return g?.day === dayOf() && g.rounds?.length === ROUNDS && g.rounds.every((r) => byId.has(r.church)) ? g : null;
}
const saveGame = () => (game.code ? saveChallenge(game) : local.set(game.level === 'daily' ? 'daily' : 'game', game));
const current = () => game.rounds[game.index];

// Avoid up to about two thirds of the level's churches. The list is oldest first.
const most = (list, all) => list.slice(-Math.floor(all.length * 0.65));
function recentOn(level) {
  if (level === 'specialist') return local.get('recent-specialist', []);
  const pool = churches.filter((c) => isOnLevel(c, level));
  return most(local.get('recent', []).filter((id) => pool.some((c) => c.id === id)), pool);
}
function noteRecent(ids) { local.set('recent', most([...local.get('recent', []).filter((id) => !ids.includes(id)), ...ids], churches)); }
function pickChurches(level) {
  const picked = chooseChurches(churches, level, recentOn(level));
  noteRecent(picked.map((c) => c.id));
  return picked;
}

/* The score server picks the churches one by one and times the rounds (server-game.js). */
const serverHooks = {
  recent: recentOn,
  /** The answers can come late, so a newer game, or another tab that is further on, is left alone. */
  save(g) {
    const slot = g.level === 'daily' ? 'daily' : 'game';
    const saved = local.get(slot, null);
    if (saved?.id === g.id && saved.index <= g.index) local.set(slot, g);
  },
  given(g, id) { if (g.level === 'specialist') noteSpecialist(id); else if (g.level !== 'daily') noteRecent([id]); },
};
/** Makes sure that the church of a round is known. Without the server, the rest are picked here. */
async function needChurch(g, i) {
  if (await waitForChurch(g, i, serverHooks)) return;
  const used = g.rounds.map((r) => r.church);
  if (g.level === 'specialist') {
    const before = g.rounds[i - 1];
    const step = before ? nextStep(before, scoreGuess(before.guess, byId.get(before.church), g.level).points) : { tier: SPECIALIST.tier, limit: SPECIALIST.limit };
    g.rounds[i] = specialistRound(step, used);
  } else {
    const more = pickChurches(g.level).filter((c) => !used.includes(c.id));
    for (const r of g.rounds.slice(i)) r.church = more.shift().id;
  }
  serverHooks.save(g);
}

/* The Specialist level: the points of each round decide the next church and its time. */
const emptyRound = { church: null, guess: null, startedAt: null, ms: 0, done: false };
/** The first picture can come 2 seconds late, too much when a round has 10. */
const viewDelay = (g) => (g.level === 'specialist' ? 2000 : 0);
/** The seconds of the round being played, 0 = no limit. */
const timeLimit = (g) => g.rounds.find((r) => !r.done)?.limit ?? g.limit;
function noteSpecialist(id) { local.set('recent-specialist', [...recentOn('specialist').filter((c) => c !== id), id]); }
function specialistRound(step, used) {
  const { id } = chooseByTier(everything, step.tier, used, recentOn('specialist'));
  noteSpecialist(id);
  return { ...emptyRound, ...step, church: id };
}
/** Another church of the same tier, for when a 360° view does not load. */
let swaps = 0;
async function otherChurch() {
  const g = game, index = game.index;
  const r = current();
  if (r.startedAt || swaps >= 3) { $('photo').querySelector('.photo-error').hidden = false; return; }
  swaps++;
  if (g.server) {
    const next = await swapChurch(g, index, serverHooks);
    if (game !== g || game.index !== index || current() !== r || r.startedAt) return;
    if (next) { game.rounds[index] = { ...emptyRound, ...next }; noteSpecialist(next.church); } else g.server = false;
  }
  if (!g.server) game.rounds[index] = specialistRound({ tier: r.tier, limit: r.limit }, game.rounds.map((x) => x.church));
  saveGame();
  showView(false);
}

let starting = false;
function setStarting(on) { starting = on; for (const b of [$('setup').querySelector('[type="submit"]'), $('again')]) b.disabled = on; }
async function newGame() {
  if (starting) return;
  const specialist = settings.level === 'specialist';
  const g = {
    id: newId(), level: settings.level, limit: specialist ? SPECIALIST.limit : settings.limit, seed: newSeed(), index: 0, hint: null, counted: true,
    server: hasServer() ? 'new' : false,
    rounds: Array.from({ length: ROUNDS }, () => ({ ...emptyRound })),
  };
  setStarting(true);
  const screen = document.body.dataset.screen;
  try { await needChurch(g, 0); } finally { setStarting(false); }
  if (document.body.dataset.screen !== screen) return; // gone somewhere else in the meantime
  game = g;
  saveGame();
  countGame('start', game.level);
  openGame();
}

/** One try a day: a second press goes back to the game that was started. */
function playDaily() {
  const today = dayOf();
  const saved = savedDaily();
  if (saved) return isFinished(saved) && saved.uploaded ? showDailyBoard() : resumeGame(saved);
  game = {
    id: newId(), level: 'daily', day: today, limit: DAILY.limit, index: 0, hint: null, counted: true, server: hasServer() ? 'new' : false,
    rounds: dailyChurches(churches, today).map((c) => ({ church: c.id, guess: null, startedAt: null, ms: 0, done: false })),
  };
  saveGame();
  countGame('start', game.level);
  openGame();
}
function showDailyBoard() { boardLevel = 'daily'; location.hash = '#/leaderboard'; }

function drawDaily() {
  const today = dayOf();
  $('daily').hidden = !dailyChurches(churches, today);
  const g = savedDaily();
  const done = g && isFinished(g);
  // The clock in Lithuania, to count down to the next challenge.
  const [h, m] = new Date().toLocaleTimeString('en-GB', { timeZone: 'Europe/Vilnius', hour: '2-digit', minute: '2-digit' }).split(':').map(Number);
  const left = 24 * 60 - h * 60 - m;
  const wait = left < 60 ? `${left} min` : `${Math.floor(left / 60)} h ${left % 60} min`;
  $('daily-about').textContent = done ? t('daily.done', { score: total(g), points: total(g), wait }) : t(g ? 'daily.started' : 'daily.new');
  const streak = streaks(myStats().days, today);
  $('daily-streak').hidden = !streak.current;
  $('daily-streak').textContent = streakText(streak.current) + (streak.playedToday ? '' : `. ${t('streak.keep')}`);
  $('daily-play').textContent = t(!g ? 'daily.play' : !done ? 'daily.continue' : g.uploaded ? 'daily.board' : 'daily.upload');
}

async function resumeGame(saved) {
  // Closed before the server gave the next church.
  const next = saved.rounds.findIndex((r) => !r.done);
  if (next >= 0 && !saved.rounds[next].church) {
    if (starting) return;
    setStarting(true);
    const screen = document.body.dataset.screen;
    try { await needChurch(saved, next); } finally { setStarting(false); }
    if (document.body.dataset.screen !== screen) return;
  }
  game = saved;
  // If the page was closed on a result, carry on with the next round.
  if (current().done && !isFinished(game)) { game.index = game.rounds.findIndex((r) => !r.done); saveGame(); }
  openGame();
}

async function openGame() {
  location.hash = game.code ? `#/c/${game.code}/play` : '#/game';
  show('game');
  try {
    viewer ??= new PhotoViewer($('photo'));
    panos ??= new PanoViewer($('photo'));
    if (!guessMap) {
      guessMap = await createMap($('guess-map'));
      clickThroughCredits(guessMap);
      guessMap.on('click', (e) => { current().zoom = +guessMap.getZoom().toFixed(2); placePin([e.lngLat.lat, e.lngLat.lng]); });
      guessMap.on('movestart', (e) => { if (e.originalEvent) mapTouched = true; });
      // Until the player moves the map, keep all of Lithuania (or the hint) in view as it grows.
      new ResizeObserver(() => { guessMap.resize(); if (!mapTouched) frameMap(); }).observe($('guess-map'));
      resultMap = await createMap($('result-map'));
      results = new ResultMap(resultMap);
    }
  } catch (e) {
    console.error(e);
    return fatal('fatal.map');
  }
  if (isFinished(game)) showFinal(); else startRound();
  tell(game, serverHooks);
}

function startRound() {
  clearInterval(ticker);
  const r = current();
  $('result').hidden = true;
  results.clear();
  pin?.remove(); pin = null;
  closeMap();
  $('guess-btn').disabled = true;
  say($('guess-btn'), () => t(current().guess ? 'game.guess' : 'game.place-pin'));
  say($('open-map'), () => t(current().guess ? 'game.change-pin' : 'game.open-map'));
  say($('st-level'), () => t(`level.${game.level}`));
  $('st-round').textContent = `${game.index + 1} / ${ROUNDS}`;
  say($('st-score'), () => num(total()));
  $('timer').hidden = !game.limit;
  $('timer').textContent = '';
  mapTouched = false;
  drawCircle(guessMap, activeHint());
  frameMap();
  $('hint-btn').hidden = !!game.hint || game.level === 'specialist';
  swaps = 0;
  $('hint-btn').disabled = !r.startedAt;
  if (r.guess) placePin(r.guess);
  showView(false);
}

/* The hint: one per game, a circle on the map with the church inside. */
const activeHint = () => (game?.hint?.round === game?.index ? game?.hint?.circle : null);
function frameMap() {
  const circle = activeHint();
  if (circle) showCircle(guessMap, circle); else showLithuania(guessMap);
}
function useHint() {
  const r = current();
  if (game.hint || r.done || !r.startedAt || game.level === 'specialist') return;
  if (!game.day) game.seed ??= newSeed(); // a game started before there were challenges
  // The same circle for everyone in the daily challenge, and for a friend who is challenged.
  game.hint = { round: game.index, circle: hintCircle(byId.get(r.church), seeded(`hint ${game.day ?? game.seed} ${r.church}`)) };
  saveGame();
  $('hint-btn').hidden = true;
  drawCircle(guessMap, game.hint.circle);
  mapTouched = false;
  openMap();
  growMap();
  guessMap.resize();
  frameMap();
  if (!phone.matches) shrinkMap(5000); // Unless the mouse goes there first.
  toast('hint.shown');
}

/* The 360° view, with the photos as a spare if it does not work. */
let inPhotos = false;
async function showView(photos) {
  const g = game, index = game.index;
  const church = byId.get(current().church);
  const specialist = g.level === 'specialist';
  inPhotos = !specialist && (photos || !church.pano);
  $('game').classList.toggle('in-photos', inPhotos);
  $('photo-nav').hidden = !inPhotos || church.photos.length < 2;
  say($('photo').querySelector('.photo-error p'), () => t(specialist ? 'game.view-error' : 'game.photo-error'));
  $('z-in').hidden = $('z-out').hidden = !inPhotos;
  $('swap').hidden = !church.pano || specialist;
  say($('swap'), () => (inPhotos ? '360°' : t('game.to-photo')));
  mark($('swap'), 'title', inPhotos ? 'game.to-view-title' : 'game.to-photo-title');
  $('photo').querySelector('.photo-error').hidden = true;
  if (inPhotos) { panos.hide(); return showPhoto(0); }
  viewer.cancel();
  let shown;
  try { shown = await panos.show(church.pano, viewDelay(g)); } catch (e) {
    console.warn(e);
    if (game === g && game.index === index && !current().done) { if (specialist) otherChurch(); else { showView(true); toast('game.no-view'); } }
    return;
  }
  if (!shown || game !== g || game.index !== index) return;
  roundVisible();
  if (!local.get('hinted360', false)) { toast('game.drag'); local.set('hinted360', true); }
}

/** Notes if the player leaves or comes back during a round. */
function noteAway() {
  if (!game || !(document.hidden ? leave : comeBack)(current())) return;
  // Only this is changed in the saved game: another tab may be further on.
  const slot = game.level === 'daily' ? 'daily' : 'game';
  const saved = local.get(slot, null);
  if (saved?.id !== game.id || saved.index !== game.index || saved.rounds[saved.index].done) return;
  const { away, leftAt } = current();
  Object.assign(saved.rounds[saved.index], { away, leftAt });
  local.set(slot, saved);
}

// The clock starts when the round can be seen.
function roundVisible() {
  const r = current();
  if (r.done) return;
  if (!r.startedAt) { r.startedAt = Date.now(); if (!game.code) r.away = []; saveGame(); }
  noteAway(); // it may be hidden already, or was closed or reloaded
  tell(game, serverHooks);
  $('hint-btn').disabled = false;
  startClock();
}

let photoIndex = 0;
async function showPhoto(i) {
  const g = game, index = game.index;
  const { photos } = byId.get(current().church);
  photoIndex = (i + photos.length) % photos.length;
  $('photo-count').textContent = `${photoIndex + 1} / ${photos.length}`;
  $('photo').querySelector('.photo-error').hidden = true;
  try {
    if (!(await viewer.show(photoSrc(photos[photoIndex])))) return;
  } catch {
    if (game === g && game.index === index) $('photo').querySelector('.photo-error').hidden = false;
    return;
  }
  if (game !== g || game.index !== index) return;
  roundVisible();
}

function startClock() {
  clearInterval(ticker);
  if (!game.limit) return;
  const tick = () => {
    if (!game || current().done) return clearInterval(ticker);
    const left = Math.max(0, timeLimit(game) * 1000 - (Date.now() - current().startedAt));
    const s = Math.ceil(left / 1000);
    $('timer').textContent = fmtClock(s);
    $('timer').classList.toggle('low', s <= 10);
    if (!left) finishRound();
  };
  tick();
  ticker = setInterval(tick, 200);
}

function placePin(guess) {
  const r = current();
  if (r.done) return;
  // Rounded as in the upload, so that the score server picks the same next tier.
  r.guess = game.level === 'specialist' && guess ? guess.map((x) => +x.toFixed(5)) : guess;
  mapTouched = true;
  saveGame();
  if (pin) pin.setLngLat([guess[1], guess[0]]); else pin = marker(guessMap, 'guess', guess);
  $('guess-btn').disabled = false;
  say($('guess-btn'), () => t(current().guess ? 'game.guess' : 'game.place-pin'));
  say($('open-map'), () => t(current().guess ? 'game.change-pin' : 'game.open-map'));
}

const total = (g = game) => g.rounds.reduce((sum, r) => sum + (r.done ? scoreGuess(r.guess, byId.get(r.church), g.level).points : 0), 0);

function finishRound() {
  const r = current();
  if (r.done || !r.startedAt) return;
  const limit = timeLimit(game);
  r.done = true;
  r.ms = Date.now() - r.startedAt;
  if (limit) r.ms = Math.min(r.ms, limit * 1000);
  if (game.level === 'specialist' && game.index < ROUNDS - 1 && !game.server) {
    const { points } = scoreGuess(r.guess, byId.get(r.church), game.level);
    game.rounds[game.index + 1] = specialistRound(nextStep(r, points), game.rounds.map((x) => x.church));
  }
  comeBack(r, r.startedAt + r.ms);
  clearInterval(ticker);
  saveGame();
  if (isFinished(game)) addToStats();
  if (game.counted && isFinished(game)) countGame('finish', game.level);
  addToCollection();
  closeMap();
  showRoundResult();
  const g = game;
  if (g.server) tell(g, serverHooks).then(() => { if (game === g && current() === r) loadNext(); checkPlayer(g, $('robot-play'), serverHooks); });
}

function animateNumber(node, to, write = num) {
  const start = performance.now();
  const token = (node.token = Symbol());
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) { say(node, () => write(to)); return; }
  const step = (t) => {
    if (node.token !== token) return;
    const k = Math.min(1, Math.max(0, t - start) / 900);
    say(node, () => write(Math.round(to * (1 - (1 - k) ** 3))));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function animateBar(bar, share) {
  bar.style.transition = 'none'; bar.style.width = '0';
  bar.getBoundingClientRect();
  bar.style.transition = ''; bar.style.width = `${share * 100}%`;
}

/** What the round's result says about the church. */
function drawRoundFacts() {
  const church = byId.get(current().church);
  $('r-name').textContent = church.name;
  const facts = [church.town, church.style && t(`style.${church.style}`), church.year && t('result.since', { year: String(church.year) })].filter(Boolean).join(', ');
  $('r-facts').replaceChildren(facts, ' ', el('a', { href: church.wiki, target: '_blank', rel: 'noopener', textContent: t('result.more') }),
    ...(church.pano ? [' · ', el('a', { href: panoLink(church.pano), target: '_blank', rel: 'noopener', textContent: t('result.google') })] : []));
  $('r-credit').replaceChildren(...(church.photos ? creditNodes(church.photos[0]) : []));
  const fact = info?.churches[church.id]?.facts[0];
  $('r-fact').textContent = said(fact);
  $('r-fact').hidden = !fact;
}
let info = null; // the facts, loaded after the first guess
/** Loads the facts in the background. If that does not work, the game goes on without them. */
function getFacts() {
  if (info) return;
  const g = game, index = game.index;
  loadInfo().then((i) => {
    info = i;
    if (game !== g || game.index !== index || $('result').hidden || $('result').dataset.view !== 'round') return;
    drawRoundFacts();
    showGuess();
  }).catch((e) => console.warn(e));
}
/** The church and the guess on the result map. */
function showGuess() {
  const r = current();
  results.show([{ church: byId.get(r.church), guess: r.guess }], { padding: phone.matches ? 40 : 80 });
}

function showRoundResult() {
  const r = current();
  const church = byId.get(r.church);
  const { km, points } = scoreGuess(r.guess, church, game.level);
  const last = game.index === ROUNDS - 1;
  $('result').hidden = false;
  $('result').dataset.view = 'round';
  $('r-photo').hidden = !church.photos;
  if (church.photos) $('r-photo').src = photoSrc(church.photos[0]); else $('r-photo').removeAttribute('src');
  drawRoundFacts();
  animateNumber($('r-points'), points, (n) => t('result.points', { n }));
  animateBar($('r-bar'), points / MAX_POINTS);
  say($('r-distance'), () => (km === null ? t('result.no-pin') : t('result.distance', { distance: fmtDistance(km) })));
  say($('st-score'), () => num(total()));
  say($('next'), () => t(last ? 'result.see' : 'result.next'));
  showGuess();
  getFacts();
  $('next').focus({ preventScroll: true });
  loadNext();
}
/** Loads the next 360° view while the player reads the result. */
function loadNext() {
  const next = byId.get(game.rounds[game.index + 1]?.church);
  if (next?.pano) panos.preload(next.pano, viewDelay(game));
}

async function nextRound() {
  if (!current().done || $('next').disabled) return;
  if (game.index === ROUNDS - 1) return showFinal();
  if (!game.rounds[game.index + 1].church) {
    const g = game, index = game.index;
    $('next').disabled = true;
    try { await needChurch(g, index + 1); } finally { $('next').disabled = false; }
    if (game !== g || game.index !== index) return;
  }
  game.index++;
  saveGame();
  startRound();
}

const finalRounds = () => game.rounds.map((r) => ({ church: byId.get(r.church), guess: r.guess, ms: r.ms }));
const finalPadding = () => (phone.matches ? 30 : 70);
function drawFinalRounds() {
  $('f-rounds').replaceChildren(...finalRounds().map((r) => {
    const { km, points } = scoreGuess(r.guess, r.church, game.level);
    const b = el('button', { type: 'button', title: t('final.show') }, el('span', { textContent: r.church.name }), el('b', { textContent: num(points) }), el('small', { textContent: km === null ? t('final.none') : fmtDistance(km) }));
    b.addEventListener('click', () => results.show([r], { padding: finalPadding() }));
    return el('li', {}, b);
  }));
}

function showFinal() {
  const score = total();
  const rounds = finalRounds();
  $('result').hidden = false;
  $('result').dataset.view = 'final';
  animateNumber($('f-points'), score);
  animateBar($('f-bar'), score / MAX_TOTAL);
  const streak = streaks(myStats().days, dayOf());
  $('f-streak').hidden = game.level !== 'daily' || !streak.current;
  say($('f-streak'), () => streakText(streak.current) + (streak.longest > streak.current ? ` · ${t('streak.longest', { n: streak.longest })}` : ''));
  const daily = game.level === 'daily';
  $('again').hidden = daily || !!game.code;
  $('save').hidden = $('f-rounds').hidden = !!game.code;
  if ($('f-share')) $('f-share').hidden = !!game.code;
  $('versus').hidden = $('f-versus').hidden = !game.code;
  // An old game's hint was drawn at random, so a friend could not get the same one.
  $('f-challenge').hidden = daily || game.level === 'specialist' || !!game.code || (!!game.hint && game.seed === undefined);
  say($('f-sub'), () => t('final.sub', {
    what: daily ? t('daily.title') : t('final.level', { level: t(`level.${game.level}`) }), max: MAX_TOTAL, time: fmtTime(rounds.reduce((s, r) => s + r.ms, 0)),
  }));
  if (game.code) { drawVersus(); return showBoth(challengeData(), [0, 1, 2, 3, 4]); }
  drawFinalRounds();
  results.show(rounds, { padding: finalPadding(), numbered: true });
  boardLevel = game.level;
  $('player').value = local.get('name', '');
  if (hasServer() && !game.server) return setOffline(game);
  setSaved(false);
  if (hasServer() && !game.uploaded) startCheck(game);
}
/* The robot check for the upload. It can take 10 seconds, so it starts while the player types the name. */
const CHECK_LASTS_MS = 240_000; // Cloudflare accepts an answer for 5 minutes
let check = null;
function startCheck(g) {
  const c = check = { id: g.id, answer: passCheck($('robot-upload'), g.id, 'upload').then((robot) => { c.at = Date.now(); return robot; }) };
  c.answer.catch((e) => { console.warn(e); if (check === c) check = null; });
  return c;
}
/** An answer works once, so the next upload makes a new one. */
async function robotAnswer(g) {
  const c = check?.id === g.id && !(Date.now() - check.at > CHECK_LASTS_MS) ? check : startCheck(g);
  try { return await c.answer; } finally { if (check === c) check = null; }
}
/** The server did not follow the whole game, so its score can't be uploaded. */
function setOffline(g) {
  g.uploaded = true; // nothing left to do with it
  if (game === g) saveGame();
  setSaved(true, () => t('save.offline'));
}

function setSaved(done, note = () => '') {
  for (const n of $('save').querySelectorAll('input, button')) n.disabled = done;
  $('save-note').classList.remove('error');
  say($('save-note'), note);
}
function saveError(message) {
  setSaved(false, () => errorText(message));
  $('save-note').classList.add('error');
}

let method = 'none';
async function upload(e) {
  e.preventDefault();
  if (game.code) return; // the friend might know the answers already
  const g = game;
  if (g.server) {
    setSaved(true, () => t('save.uploading'));
    await tell(g, serverHooks); // the last guess
    if (game !== g) return;
    if (!g.server) return setOffline(g);
    if (!allTold(g)) return saveError('The upload did not go through. Check your connection and press Upload again.');
  }
  const name = cleanName($('player').value);
  const raw = {
    id: game.id, name, level: game.level, day: game.day, limit: game.limit,
    rounds: game.rounds.map((r) => ({ church: r.church, guess: r.guess && r.guess.map((x) => +x.toFixed(5)), ms: r.ms })),
  };
  let entry;
  try { entry = buildEntry(raw, everything); } catch (err) { return saveError(err.message); }
  local.set('name', name);

  if (method !== 'none') {
    setSaved(true, () => t('save.uploading'));
    try {
      if (entry.level === 'daily') {
        const board = await loadLeaderboard().then((b) => addNewest(b, everything)).catch(() => ({ entries: [] }));
        if (nameTaken(board.entries, entry)) throw new Error('This name has already played today. Use another name.');
      }
      if (method === 'server') await postToServer(raw);
      else {
        const robot = await robotAnswer(g).catch(() => { throw new Error('The robot check did not work. Turn off your ad blocker, or open the game in another browser.'); });
        await sendOnline(raw, awayTimes(g.rounds), robot);
        rememberUpload(entry);
      }
    } catch (err) {
      if (err.blocked) showBlocked(err.blocked);
      if (!err.refused) return saveError(err.message);
      g.uploaded = true;
      if (game === g) { saveGame(); setSaved(true, () => errorText(err.message)); }
      return;
    }
    g.uploaded = true;
    if (game === g) saveGame();
    entries = null;
    return setSaved(true, () => rich(t('save.done')));
  }
  saveError('Uploading is not set up on this site. See the README.');
}

/* ---------- Challenging a friend ---------- */

/** Challenges have their own place, so they never overwrite a normal game. */
const savedChallenges = () => readChallenges(local.get('challenges', []), churches);
const saveChallenge = (g) => local.set('challenges', [...savedChallenges().filter((c) => c.id !== g.id), g].slice(-10));
const helpers = { el, fmtDistance, fmtTime, fmtLimit };

/** Opens a link: #/c/… is a challenge, #/c/…/play the game itself, #/r/… a friend's result. */
function openLink(kind, code, part) {
  if (kind === 'c' && part === 'play' && game?.code === code) return show('game');
  const data = decode(code, churches);
  const saved = savedChallenges().find((g) => g.code === code);
  // After a refresh the game goes on by itself.
  if (part === 'play' && saved && !data.error) return resumeGame(saved);
  show('challenge');
  if (data.error || !!data.friend !== (kind === 'r')) return drawProblem(data.error ?? 'broken');
  if (kind === 'r') {
    // The friend who made the link may open it too.
    const mine = savedChallenges().some((g) => g.seed === data.seed && g.rounds.every((r, i) => r.church === data.churches[i].id));
    return drawReply(data, mine ? 'friend' : 'challenger', helpers);
  }
  drawIntro(data, saved, fmtLimit);
  $('ch-play').onclick = () => {
    const again = savedChallenges().find((g) => g.code === code);
    if (again) resumeGame(again); else playChallenge(code, data);
  };
}
function playChallenge(code, { level, limit, seed, churches: list }) {
  game = {
    id: newId(), code, level, limit, seed, index: 0, hint: null, counted: true,
    rounds: list.map((c) => ({ church: c.id, guess: null, startedAt: null, ms: 0, done: false })),
  };
  saveGame();
  countGame('start', game.level);
  openGame();
}
/** The challenge with this player's own result, in the same form as from a reply link. */
function challengeData() {
  const { challenger } = decode(game.code, churches);
  return decode(encode({ ...game, rounds: game.rounds.map((r, i) => ({ church: r.church, ...challenger.rounds[i] })) }, challenger.name, { rounds: game.rounds, name: '' }), churches);
}
function drawVersus() {
  const data = challengeData();
  $('versus').replaceChildren(...versus(data, 'friend', { ...helpers, onPick: (i) => showBoth(data, [i]) }));
}
/** Both players' guesses on the map. The other player's pins have another colour. */
function showBoth(data, indexes) {
  const rounds = ({ rounds }) => indexes.map((i) => ({ church: data.churches[i], guess: rounds[i].guess }));
  results.show([...rounds(data.friend), ...rounds(data.challenger)], { padding: finalPadding() });
  const pins = results.markers.map((m) => m.getElement()).filter((n) => n.classList.contains('pin-guess'));
  const mine = indexes.filter((i) => data.friend.rounds[i].guess).length;
  for (const pin of pins.slice(mine)) { pin.classList.add('pin-other'); mark(pin, 'title', 'versus.their-guess'); }
}
/** Asks for a name, then shares the text with the link. The name is remembered for the next time. */
function sendLink(button, title, text) {
  askName(button, title, local.get('challenge-name', local.get('name', '')), (typed) => {
    const name = shortName(typed);
    local.set('challenge-name', name);
    return text(name);
  });
}
function sendChallenge() {
  const g = game;
  if (g.seed === undefined) { g.seed = newSeed(); saveGame(); }
  sendLink($('challenge'), t('challenge.make'), (name) => `${t('challenge.message', { level: t(`level.${g.level}`) })}\n${challengeLink(encode(g, name))}`);
}
function sendReply() {
  const g = game;
  const { challenger } = decode(g.code, churches);
  const rounds = g.rounds.map((r, i) => ({ church: r.church, ...challenger.rounds[i] }));
  sendLink($('send-back'), t('challenge.send-back'), (name) => `${t('challenge.reply-message')}\n${replyLink(encode({ ...g, rounds }, challenger.name, { rounds: g.rounds, name }))}`);
}

/* ---------- Controls ---------- */

// The small map grows under the mouse and waits a moment before it shrinks
// again, so that slipping off the edge does not close it.
let shrinkTimer;
function growMap() { clearTimeout(shrinkTimer); $('guess').classList.add('big'); }
function shrinkMap(delay = 0) {
  clearTimeout(shrinkTimer);
  shrinkTimer = setTimeout(() => $('guess').classList.remove('big'), delay);
}
// After a click in the 360° view the keyboard belongs to Google's frame. Take it back.
function takeFocus() {
  if (document.activeElement?.tagName === 'IFRAME') { document.activeElement.blur(); window.focus(); }
}

function openMap() { $('guess').classList.add('open'); $('game').classList.add('map-open'); }
function closeMap() { shrinkMap(); $('guess').classList.remove('open'); $('game').classList.remove('map-open'); }
let toastTimer;
function toast(key) {
  say($('toast'), () => t(key));
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3000);
}
function fatal(key) {
  say($('fatal'), () => t(key));
  $('fatal').hidden = false;
}

function setMapSize(step) {
  const size = Math.min(4, Math.max(1, Number($('guess').dataset.size) + step));
  $('guess').dataset.size = size;
  $('map-bigger').disabled = size === 4;
  $('map-smaller').disabled = size === 1;
  local.set('mapSize', size);
}

function bind() {
  $('setup').addEventListener('submit', (e) => { e.preventDefault(); newGame(); });
  $('resume').addEventListener('click', () => { const saved = savedGame(); if (saved) resumeGame(saved); });
  $('resume-challenge').addEventListener('click', () => { const g = savedChallenges().findLast((g) => !isFinished(g)); if (g) resumeGame(g); });
  $('daily-play').addEventListener('click', playDaily);
  $('news-try').addEventListener('click', tryNews);
  $('news-close').addEventListener('click', closeNews);
  $('daily-all').addEventListener('click', () => { boardLevel = 'daily'; });
  $('my-delete').addEventListener('click', () => $('delete-box').showModal());
  $('delete-yes').addEventListener('click', deleteStats);
  $('top-all').addEventListener('click', () => { boardLevel = settings.level; });
  $('challenge').addEventListener('click', sendChallenge);
  $('send-back').addEventListener('click', sendReply);
  for (const id of ['challenge', 'send-back']) say($(id).querySelector('span'), () => t($(id).querySelector('span').dataset.label));
  setInterval(() => { if (document.body.dataset.screen === 'home') { drawDaily(); drawNews(); } }, 30_000);
  $('guess-btn').addEventListener('click', () => current().guess && finishRound());
  $('next').addEventListener('click', nextRound);
  $('again').addEventListener('click', newGame);
  $('choice-yes').addEventListener('click', () => choose(true));
  $('choice-no').addEventListener('click', () => choose(false));
  $('save').addEventListener('submit', upload);
  startBlocked();
  document.addEventListener('visibilitychange', noteAway);
  shareButton($('share'), () => shareText({ level: game.level, day: game.day, points: finalRounds().map((r) => scoreGuess(r.guess, r.church, game.level).points), link: gameLink() }));
  $('quit').addEventListener('click', () => { location.hash = '#/'; });
  $('open-map').addEventListener('click', openMap);
  $('map-close').addEventListener('click', closeMap);
  $('map-bigger').addEventListener('click', () => setMapSize(1));
  $('map-smaller').addEventListener('click', () => setMapSize(-1));
  $('photo-prev').addEventListener('click', () => showPhoto(photoIndex - 1));
  $('photo-next').addEventListener('click', () => showPhoto(photoIndex + 1));
  $('photo-retry').addEventListener('click', () => { if (inPhotos) return showPhoto(photoIndex); swaps = 0; showView(false); });
  $('z-in').addEventListener('click', () => viewer.zoom(1.5, undefined, undefined, true));
  $('z-out').addEventListener('click', () => viewer.zoom(1 / 1.5, undefined, undefined, true));
  $('z-reset').addEventListener('click', () => {
    if (inPhotos) return viewer.reset(true);
    panos.hide();
    showView(false);
  });
  $('hint-btn').addEventListener('click', useHint);
  $('swap').addEventListener('click', () => showView(!inPhotos));
  for (const type of ['pointerenter', 'pointermove']) $('guess').addEventListener(type, () => { takeFocus(); growMap(); });
  $('guess').addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !e.buttons) shrinkMap(600); });
  // On a tablet there is no leaving: a tap on the view closes the map.
  addEventListener('blur', () => { if (document.activeElement?.tagName === 'IFRAME') shrinkMap(); });
  $('photo').addEventListener('pointerdown', () => shrinkMap());
  addEventListener('hashchange', route);
  addEventListener('keydown', (e) => {
    if (document.body.dataset.screen !== 'game' || !game || e.target.closest('input') || e.repeat) return;
    const playing = $('result').hidden;
    if (e.code === 'Space' || e.key === 'Enter') {
      if (e.target.closest('button, a') && e.target.id !== 'next' && e.target.id !== 'guess-btn') return;
      if (!playing && $('result').dataset.view === 'final') return;
      e.preventDefault();
      if (!playing) nextRound(); else if (current().guess) finishRound();
    } else if (playing && !$('photo-nav').hidden && e.key === 'ArrowLeft') showPhoto(photoIndex - 1);
    else if (playing && !$('photo-nav').hidden && e.key === 'ArrowRight') showPhoto(photoIndex + 1);
  });
  $('guess').dataset.size = local.get('mapSize', 2);
  setMapSize(0);
}

async function start() {
  startLanguage(() => { if (byId.size) redraw(); });
  const read = async (file) => {
    const r = await fetch(file, { cache: 'no-cache' });
    if (!r.ok) throw new Error(String(r.status));
    return (await r.json()).churches;
  };
  try {
    // Without its own churches the Specialist level is left out, and the rest of the game goes on.
    const more = read('data/specialist.json').catch((e) => { console.warn(e); return []; });
    churches = await read('data/churches.json');
    everything = [...churches, ...await more];
    if (everything.length === churches.length && settings.level === 'specialist') settings.level = boardLevel = 'hard';
  } catch (e) {
    console.error(e);
    return fatal(location.protocol === 'file:' ? 'fatal.file' : 'fatal.churches');
  }
  byId = new Map(everything.map((c) => [c.id, c]));
  bind();
  drawSetup();
  route();
  method = await uploadMethod();
  drawChoice();
}
start();

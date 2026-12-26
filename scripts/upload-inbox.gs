// Google Apps Script web app: the inbox for uploaded results, and the game counter.
// The game sends a finished result here (doPost). The game and the GitHub action read
// the newest ones (doGet), and the action writes them to data/leaderboard.json.
// It holds no passwords, asks for no access to the Google account, and only keeps
// results for a few days. The real checking is done by buildEntry in js/scoring.js.
// The counter adds up games started and finished. Players who agreed to it are also
// counted under a random number. It never stores names, IP addresses or exact times.
// With a KEY_HASH, results are only taken from the score server (scripts/score-server).
// Games are still counted for everyone.
// Setup: see "How the online leaderboard works" in README.md.

var KEEP_DAYS = 3;
var KEEP_MAX = 200;
var MAX_LENGTH = 1000;
var KEEP_DAY_COUNTS = 90;
var KEEP_PLAYER_DAYS = 365;
var MAX_PLAYERS = 2000;
// SHA-256 of the score server's INBOX_KEY. The key cannot be worked out from it. '' = no score server.
var KEY_HASH = 'a98f439aeab866d41715c70c1a9d88da644e4b55fee681da7727ced92699fc81';

function doPost(e) {
  var raw;
  try {
    var text = e.postData.contents;
    if (text.length > MAX_LENGTH) return reply({ error: 'Result is too large.' });
    raw = JSON.parse(text);
  } catch (err) { return reply({ error: 'Result is not readable.' }); }
  if (raw && raw.count) return count(raw);
  if (!raw || typeof raw.id !== 'string' || !/^[a-z0-9]{12,32}$/.test(raw.id) || !Array.isArray(raw.rounds)) return reply({ error: 'Result is not readable.' });

  if (KEY_HASH && sha256(raw.key) !== KEY_HASH) return reply({ error: 'Reload the game, then press Upload again.' });
  delete raw.key; // results are public, the key is not

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return reply({ error: 'Too many uploads right now. Try again in a moment.' });
  try {
    var store = PropertiesService.getScriptProperties();
    var waiting = read(store);
    if (waiting.some(function (r) { return r.raw.id === raw.id; })) return reply({ ok: true });
    // Every result gets a later time than the one before, so readers can ask "what is new since".
    var time = Math.max(Date.now(), Number(store.getProperty('last') || 0) + 1);
    var tooOld = time - KEEP_DAYS * 86400000;
    waiting.forEach(function (r, i) {
      if (r.time < tooOld || i <= waiting.length - KEEP_MAX) store.deleteProperty('r' + r.time);
    });
    var values = { last: String(time) };
    values['r' + time] = JSON.stringify(raw);
    store.setProperties(values);
    return reply({ ok: true });
  } finally { lock.releaseLock(); }
}

function doGet(e) {
  if (e && e.parameter && e.parameter.stats) return reply(stats());
  return reply({ results: read(PropertiesService.getScriptProperties()) });
}

/** Waiting results, oldest first. */
function read(store) {
  var all = store.getProperties();
  return Object.keys(all).filter(function (k) { return /^r\d+$/.test(k); })
    .map(function (k) { return { time: Number(k.slice(1)), raw: JSON.parse(all[k]) }; })
    .sort(function (a, b) { return a.time - b.time; });
}

/**
 * Adds one to the counts. `total` and `d2026-12-23` hold { start: { easy: 1 }, finish: {} }.
 * `p<number>` holds a player who agreed: games started (s) and finished (f), first (a) and last (b) day.
 */
function count(raw) {
  var forget = raw.count === 'forget';
  var hasPlayer = raw.player !== undefined;
  if (['start', 'finish', 'forget'].indexOf(raw.count) < 0 || (hasPlayer && !/^[a-f0-9]{24}$/.test(raw.player)) || (forget && !hasPlayer)
    || (!forget && ['easy', 'medium', 'hard', 'specialist', 'daily'].indexOf(raw.level) < 0)) return reply({ error: 'Count is not readable.' });
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return reply({ error: 'Busy.' });
  try {
    var store = PropertiesService.getScriptProperties();
    var key = 'p' + raw.player;
    if (forget) { store.deleteProperty(key); return reply({ ok: true }); }
    var all = store.getProperties();
    var today = day(0);
    var values = {};
    ['total', 'd' + today].forEach(function (k) {
      var c = all[k] ? JSON.parse(all[k]) : { start: {}, finish: {} };
      c[raw.count][raw.level] = (c[raw.count][raw.level] || 0) + 1;
      values[k] = JSON.stringify(c);
    });
    if (hasPlayer && (all[key] || players(all).length < MAX_PLAYERS)) {
      var p = all[key] ? JSON.parse(all[key]) : { s: 0, f: 0, a: today };
      if (raw.count === 'start') p.s++; else p.f++;
      p.s = Math.max(p.s, p.f); // agreed in the middle of a game
      p.b = today;
      values[key] = JSON.stringify(p);
    }
    store.setProperties(values);
    // Once a day, on its first game, clear out what is too old.
    if (!all['d' + today]) Object.keys(all).forEach(function (k) {
      if (/^d\d{4}-/.test(k) && k < 'd' + day(KEEP_DAY_COUNTS)) store.deleteProperty(k);
      if (isPlayer(k) && JSON.parse(all[k]).b < day(KEEP_PLAYER_DAYS)) store.deleteProperty(k);
    });
    return reply({ ok: true });
  } finally { lock.releaseLock(); }
}

/** Totals only: no player's number or dates leave the script. */
function stats() {
  var all = PropertiesService.getScriptProperties().getProperties();
  var days = {};
  Object.keys(all).sort().forEach(function (k) { if (/^d\d{4}-/.test(k)) days[k.slice(1)] = JSON.parse(all[k]); });
  var list = players(all);
  var sum = function (f) { return list.reduce(function (n, p) { return n + f(p); }, 0); };
  var group = function (from, to) { return sum(function (p) { return p.s >= from && p.s <= to ? 1 : 0; }); };
  return {
    total: all.total ? JSON.parse(all.total) : { start: {}, finish: {} },
    days: days,
    players: {
      count: list.length,
      today: sum(function (p) { return p.b === day(0) ? 1 : 0; }),
      cameBack: sum(function (p) { return p.b > p.a ? 1 : 0; }),
      started: sum(function (p) { return p.s; }),
      finished: sum(function (p) { return p.f; }),
      most: list.reduce(function (n, p) { return Math.max(n, p.s); }, 0),
      groups: { '1': group(1, 1), '2-4': group(2, 4), '5-9': group(5, 9), '10+': group(10, Infinity) },
    },
  };
}

function sha256(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text)).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

function isPlayer(key) { return /^p[a-f0-9]{24}$/.test(key); }
function players(all) { return Object.keys(all).filter(isPlayer).map(function (k) { return JSON.parse(all[k]); }); }
function day(ago) { return Utilities.formatDate(new Date(Date.now() - ago * 86400000), 'Europe/Vilnius', 'yyyy-MM-dd'); }

function reply(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

// Google Apps Script web app: the inbox for uploaded results.
// The game sends a finished result here (doPost). The game and the GitHub action read
// the newest ones (doGet), and the action writes them to data/leaderboard.json.
// It holds no passwords, asks for no access to the Google account, and only keeps
// results for a few days. The real checking is done by buildEntry in js/scoring.js.
// Setup: see "How the online leaderboard works" in README.md.

var KEEP_DAYS = 3;
var KEEP_MAX = 200;
var MAX_LENGTH = 1000;

function doPost(e) {
  var raw;
  try {
    var text = e.postData.contents;
    if (text.length > MAX_LENGTH) return reply({ error: 'Result is too large.' });
    raw = JSON.parse(text);
  } catch (err) { return reply({ error: 'Result is not readable.' }); }
  if (!raw || typeof raw.id !== 'string' || !/^[a-z0-9]{12,32}$/.test(raw.id) || !Array.isArray(raw.rounds)) return reply({ error: 'Result is not readable.' });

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

function doGet() {
  return reply({ results: read(PropertiesService.getScriptProperties()) });
}

/** Waiting results, oldest first. */
function read(store) {
  var all = store.getProperties();
  return Object.keys(all).filter(function (k) { return /^r\d+$/.test(k); })
    .map(function (k) { return { time: Number(k.slice(1)), raw: JSON.parse(all[k]) }; })
    .sort(function (a, b) { return a.time - b.time; });
}

function reply(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

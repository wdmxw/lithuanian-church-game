// The owner's page at /admin: who sent which score, with buttons to flag and ban, and what banned players wrote.
// Names, devices and messages come from strangers, so they are only ever put in as plain text.
export const ADMIN_PAGE = String.raw`<!DOCTYPE html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Scores: who sent what</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 20px; background: #10101c; color: #eee; font: 16px/1.4 system-ui, sans-serif; }
  h1 { font-size: 1.4rem; } h2 { font-size: 1.1rem; margin-top: 32px; }
  p, small { color: #aab; }
  .wide { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: 8px 12px 8px 0; border-top: 1px solid #334; vertical-align: top; white-space: nowrap; }
  th { color: #aab; font-weight: 600; border: 0; }
  small { display: block; }
  .flagged td { background: #4a3a10; }
  .bad { color: #ff8a80; }
  .player { cursor: pointer; } .player:hover td { background: #1c1c30; } .player.flagged:hover td { background: #5a4716; }
  .open { color: #aab; background: none; margin: 0; padding: 0 8px 0 0; }
  .rounds > td { border-top: 0; padding: 0 0 16px 24px; } .rounds table { width: auto; background: #191929; border-radius: 8px; } .rounds th, .rounds td { padding: 6px 16px; }
  .why { white-space: normal; min-width: 200px; max-width: 300px; }
  .message { white-space: pre-wrap; overflow-wrap: anywhere; min-width: 220px; max-width: 520px; }
  button, input { font: inherit; color: #fff; background: #34345a; border: 0; border-radius: 8px; padding: 8px 12px; margin: 0 6px 6px 0; }
  button { cursor: pointer; } button.sure { background: #b3261e; } button:disabled { opacity: .5; }
</style>
<h1>Scores: who sent what</h1>
<form id="login" hidden><input id="key" type="password" placeholder="Admin key" aria-label="Admin key" autocomplete="current-password"> <button>Open</button></form>
<p id="note" role="status"></p>
<div id="lists" hidden>
  <h2 id="bans-title">Banned</h2>
  <div class="wide"><table><tbody id="bans"></tbody></table></div>
  <h2 id="scores-title">All scores</h2>
  <p>Kept for 30 days. A ban blocks uploads from that connection for 1 month. It can also block others on the same Wi-Fi. Press a player to see each round. An odd score waits until you press Approve, and then appears on the leaderboard. Reject keeps it off.</p>
  <div class="wide"><table><thead><tr><th>Sent</th><th>Name</th><th>Board</th><th>Points</th><th>Time taken</th><th>Device</th><th>IP address</th><th></th></tr></thead><tbody id="scores"></tbody></table></div>
</div>
<script>
const $ = (id) => document.getElementById(id);
const STORE = 'score-admin-key';
// A link ending in #key=... signs in once. The key is then taken out of the address.
const given = location.hash.match(/^#key=([\w-]+)$/);
if (given) { localStorage.setItem(STORE, given[1]); history.replaceState(null, '', location.pathname); }

function el(tag, props, ...children) { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; }
const when = (ms) => new Date(ms).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const seconds = (ms) => (ms / 1000).toFixed(ms < 10000 ? 2 : 0) + ' s';

// Players whose rounds are open, kept when the list is drawn again.
const open = new Set();
const awaySum = (s) => {
  if (!s.rounds || s.rounds.away.every((a) => a === null)) return 'Not known';
  const all = s.rounds.away.flatMap((a) => a ?? []), count = all.length + s.rounds.more;
  return count ? count + (count === 1 ? ' time, ' : ' times, ') + (s.rounds.more ? 'over ' : '') + Math.round(all.reduce((a, b) => a + b, 0) / 1000) + ' s' : 'Never';
};
function rounds(s) {
  const row = (...cells) => el('tr', {}, ...cells.map((c) => el('td', {}, c)));
  const body = s.rounds ? el('table', {}, el('thead', {}, el('tr', {}, ...['Round', 'Guess took', 'Left the game'].map((h) => el('th', {}, h)))), el('tbody', {},
    ...s.rounds.ms.map((ms, i) => {
      const away = s.rounds.away[i];
      return row(String(i + 1), el('span', { className: ms < 1000 ? 'bad' : '' }, seconds(ms)), away === null ? 'Not known' : away.map((a) => Math.round(a / 1000) + ' s').join(', ') || '–');
    }), row('Total', seconds(s.ms), awaySum(s)))) : 'The rounds of this score are not known.';
  return el('tr', { className: 'rounds', hidden: !open.has(s.id) }, el('td', { colSpan: 8 }, body));
}

const STATES = { waiting: 'Waiting for your OK, not on the leaderboard', approved: 'Approved by you', rejected: 'Rejected, not on the leaderboard' };
function draw({ scores, bans }) {
  scores.sort((a, b) => (b.state === 'waiting') - (a.state === 'waiting')); // the ones to decide first
  const banned = new Set(bans.map((b) => b.net));
  const names = (net) => [...new Set(scores.filter((s) => s.net === net).map((s) => s.name))];
  $('scores').replaceChildren(...scores.flatMap((s) => {
    const details = rounds(s);
    const arrow = el('button', { type: 'button', className: 'open', textContent: open.has(s.id) ? '▾' : '▸' });
    arrow.setAttribute('aria-label', 'Rounds of ' + s.name); arrow.setAttribute('aria-expanded', open.has(s.id));
    const others = names(s.net).filter((n) => n !== s.name);
    const flag = el('button', { type: 'button', textContent: s.flagged ? 'Remove flag' : 'Flag', onclick: () => send({ action: s.flagged ? 'unflag' : 'flag', id: s.id }) });
    const ban = el('button', { type: 'button', textContent: banned.has(s.net) ? 'Banned' : 'Ban', disabled: banned.has(s.net) });
    ban.onclick = () => {
      if (ban.className) return send({ action: 'ban', id: s.id });
      ban.className = 'sure'; ban.textContent = 'Sure? Blocks ' + names(s.net).join(', ');
    };
    const approve = el('button', { type: 'button', textContent: 'Approve', onclick: () => { approve.disabled = true; send({ action: 'approve', id: s.id }); } });
    const reject = el('button', { type: 'button', textContent: 'Reject', onclick: () => send({ action: 'reject', id: s.id }) });
    const player = el('tr', { className: 'player' + (s.flagged || s.state === 'waiting' ? ' flagged' : '') },
      el('td', {}, arrow, when(s.time)),
      el('td', {}, s.name, ...(others.length ? [el('small', {}, 'also ' + others.join(', '))] : [])),
      el('td', {}, s.level, ...(s.day ? [el('small', {}, s.day)] : [])),
      el('td', {}, s.points === null ? 'Not valid' : s.points.toLocaleString('en-US'), ...(s.state ? [el('small', { className: s.state === 'approved' ? '' : 'bad' }, STATES[s.state]), ...(s.why ?? []).map((w) => el('small', { className: 'why' }, w))] : [])),
      el('td', {}, s.ms === null ? '' : seconds(s.ms), ...(s.fastest === null ? [] : [el('small', { className: s.fastest < 1000 ? 'bad' : '' }, 'fastest round ' + seconds(s.fastest))]), el('small', {}, 'left the game: ' + awaySum(s).toLowerCase())),
      el('td', { title: s.device }, s.about.model, el('small', {}, s.about.system), el('small', { className: s.about.odd ? 'bad' : '' }, s.about.browser)),
      el('td', {}, s.ip),
      el('td', {}, ...(s.state === 'waiting' ? [approve, reject] : s.state === 'rejected' ? [approve] : []), flag, ban));
    player.onclick = (e) => {
      if (e.target.closest('button:not(.open)') || getSelection().toString()) return; // Flag, Ban, or copying an IP
      details.hidden = !details.hidden;
      open[details.hidden ? 'delete' : 'add'](s.id);
      arrow.textContent = details.hidden ? '▸' : '▾'; arrow.setAttribute('aria-expanded', !details.hidden);
    };
    return [player, details];
  }));
  const held = scores.filter((s) => s.state === 'waiting').length;
  $('scores-title').textContent = 'All scores' + (held ? ' (' + held + ' waiting for your OK)' : '');
  if (!scores.length) $('scores').append(el('tr', {}, el('td', { colSpan: 8 }, 'No scores yet.')));
  const waiting = (b) => b.text !== null && !b.kept;
  const count = bans.filter(waiting).length;
  $('bans-title').textContent = 'Banned' + (count ? ' (' + count + (count === 1 ? ' protest' : ' protests') + ' to answer)' : '');
  $('bans').replaceChildren(...[...bans].sort((a, b) => waiting(b) - waiting(a)).map((b) => el('tr', { className: waiting(b) ? 'flagged' : '' },
    el('td', {}, b.name, el('small', {}, b.net), el('small', {}, 'until ' + when(b.until))),
    el('td', { className: 'message' }, ...(b.text === null ? [el('small', {}, 'No protest')] : [b.text, el('small', {}, when(b.time) + (b.kept ? ', you kept the ban' : ''))])),
    el('td', {}, el('button', { type: 'button', textContent: 'Unban', onclick: () => send({ action: 'unban', net: b.net }) }),
      ...(waiting(b) ? [el('button', { type: 'button', textContent: 'Keep ban', onclick: () => send({ action: 'keep', net: b.net }) })] : [])))));
  if (!bans.length) $('bans').append(el('tr', {}, el('td', {}, 'Nobody.')));
}

async function send(body) {
  $('note').textContent = '';
  try {
    const r = await fetch('/admin/list', { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + localStorage.getItem(STORE) }, body: body && JSON.stringify(body) });
    const answer = await r.json();
    $('login').hidden = r.status !== 401; $('lists').hidden = r.status === 401;
    if (answer.error) throw new Error(answer.error);
    draw(answer);
  } catch (e) { $('note').textContent = e.message; }
}
$('login').addEventListener('submit', (e) => { e.preventDefault(); localStorage.setItem(STORE, $('key').value.trim()); $('key').value = ''; send(); });
if (localStorage.getItem(STORE)) send(); else $('login').hidden = false;
</script>
</html>
`;

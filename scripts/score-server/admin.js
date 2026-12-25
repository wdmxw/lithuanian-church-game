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
  <h2>All scores</h2>
  <p>Kept for 30 days. A ban blocks uploads from that connection for 6 months. It can also block others on the same Wi-Fi.</p>
  <div class="wide"><table><thead><tr><th>Sent</th><th>Name</th><th>Board</th><th>Points</th><th>Time taken</th><th>Device</th><th>IP address</th><th></th></tr></thead><tbody id="scores"></tbody></table></div>
</div>
<script>
const $ = (id) => document.getElementById(id);
const STORE = 'score-admin-key';
// A link ending in #key=... signs in once. The key is then taken out of the address.
const given = location.hash.match(/^#key=([\w-]+)$/);
if (given) { localStorage.setItem(STORE, given[1]); history.replaceState(null, '', location.pathname); }

function device(ua) {
  const system = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/CrOS/, 'Chromebook'], [/Mac OS/, 'Mac'], [/Linux/, 'Linux']].find(([re]) => re.test(ua));
  const browser = [[/Edg/, 'Edge'], [/OPR|Opera/, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/FBAN|FBAV|Messenger/, 'Facebook or Messenger'], [/Instagram/, 'Instagram'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']].find(([re]) => re.test(ua));
  return system && browser ? system[1] + ', ' + browser[1] : 'Not a normal browser';
}
function el(tag, props, ...children) { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; }
const when = (ms) => new Date(ms).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const seconds = (ms) => (ms / 1000).toFixed(ms < 10000 ? 2 : 0) + ' s';

function draw({ scores, bans }) {
  const banned = new Set(bans.map((b) => b.net));
  const names = (net) => [...new Set(scores.filter((s) => s.net === net).map((s) => s.name))];
  $('scores').replaceChildren(...scores.map((s) => {
    const others = names(s.net).filter((n) => n !== s.name);
    const flag = el('button', { type: 'button', textContent: s.flagged ? 'Remove flag' : 'Flag', onclick: () => send({ action: s.flagged ? 'unflag' : 'flag', id: s.id }) });
    const ban = el('button', { type: 'button', textContent: banned.has(s.net) ? 'Banned' : 'Ban', disabled: banned.has(s.net) });
    ban.onclick = () => {
      if (ban.className) return send({ action: 'ban', id: s.id });
      ban.className = 'sure'; ban.textContent = 'Sure? Blocks ' + names(s.net).join(', ');
    };
    return el('tr', { className: s.flagged ? 'flagged' : '' },
      el('td', {}, when(s.time)),
      el('td', {}, s.name, ...(others.length ? [el('small', {}, 'also ' + others.join(', '))] : [])),
      el('td', {}, s.level, ...(s.day ? [el('small', {}, s.day)] : [])),
      el('td', {}, s.points === null ? 'Not valid' : s.points.toLocaleString('en-US')),
      el('td', {}, s.ms === null ? '' : seconds(s.ms), ...(s.fastest === null ? [] : [el('small', { className: s.fastest < 1000 ? 'bad' : '' }, 'fastest round ' + seconds(s.fastest))])),
      el('td', { title: s.device }, device(s.device), ...(device(s.device).startsWith('Not') ? [el('small', { className: 'bad' }, s.device.slice(0, 40) || 'nothing sent')] : [])),
      el('td', {}, s.ip),
      el('td', {}, flag, ban));
  }));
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

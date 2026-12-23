// The page with the game counts (stats.html).
import { DAILY, LEVELS } from './scoring.js';
import { loadStats } from './store.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const num = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const share = (part, all) => (all ? `${Math.round(part / all * 100)}%` : '–');

const tiles = (box, list) => $(box).replaceChildren(...list.map(([value, label]) => el('div', {}, el('b', { textContent: typeof value === 'number' ? num(value) : value }), el('span', { textContent: label }))));
const table = (box, first, rows) => $(box).replaceChildren(el('table', { className: 'board' },
  el('thead', {}, el('tr', {}, ...[first, 'Started', 'Finished'].map((t) => el('th', { textContent: t })))),
  el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((v) => el('td', { textContent: typeof v === 'number' ? num(v) : v })))))));

try {
  const { total, days, players: p } = await loadStats();
  const started = sum(total.start), finished = sum(total.finish);
  tiles('games', [[started, 'games started'], [finished, 'games finished'], [share(finished, started), 'of started games finished']]);
  tiles('players', [[p.count, 'different players'], [p.today, 'played today'], [p.cameBack, 'came back on another day'],
    [p.count ? p.started / p.count : '–', 'games per player'], [p.most, 'most games by one player'],
    ...Object.entries(p.groups).map(([range, n]) => [n, `played ${range.replace('-', '–')} game${range === '1' ? '' : 's'}`])]);
  table('levels', 'Level', Object.entries({ daily: DAILY, ...LEVELS }).map(([k, l]) => [l.name, total.start[k] ?? 0, total.finish[k] ?? 0]));
  table('days', 'Day', Object.entries(days).reverse().map(([d, c]) => [d, sum(c.start), sum(c.finish)]));
  $('note').textContent = 'Counting began when this page was added. Earlier games are not included.';
} catch (e) {
  console.error(e);
  $('note').textContent = 'The stats could not be loaded. Check your connection and reload.';
}

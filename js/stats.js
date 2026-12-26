// The page with the game counts (stats.html).
import { LEVELS } from './scoring.js';
import { num as number, say, startLanguage, t } from './i18n.js';
import { loadStats } from './store.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const num = (n) => number(n, { maximumFractionDigits: 1 });
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const share = (part, all) => (all ? number(part / all, { style: 'percent' }) : '–');

const tiles = (box, list) => $(box).replaceChildren(...list.map(([value, label]) => el('div', {}, el('b', { textContent: typeof value === 'number' ? num(value) : value }), el('span', { textContent: label }))));
const table = (box, first, rows) => $(box).replaceChildren(el('table', { className: 'board' },
  el('thead', {}, el('tr', {}, ...[first, t('counts.col-started'), t('counts.col-finished')].map((t) => el('th', { textContent: t })))),
  el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((v) => el('td', { textContent: typeof v === 'number' ? num(v) : v })))))));

function draw({ total, days, players: p }) {
  const started = sum(total.start), finished = sum(total.finish);
  tiles('games', [[started, t('counts.started', { n: started })], [finished, t('counts.finished', { n: finished })], [share(finished, started), t('counts.share')]]);
  tiles('players', [[p.count, t('counts.different', { n: p.count })], [p.today, t('counts.today')], [p.cameBack, t('counts.back')],
    [p.count ? p.started / p.count : '–', t('counts.per-player')], [p.most, t('counts.most')],
    ...Object.entries(p.groups).map(([range, n]) => [n, t(range === '1' ? 'counts.played-one' : 'counts.played', { range: range.replace('-', '–') })])]);
  table('levels', t('level'), ['daily', ...Object.keys(LEVELS)].filter((k) => k !== 'specialist' || total.start[k]).map((k) => [t(`level.${k}`), total.start[k] ?? 0, total.finish[k] ?? 0]));
  table('days', t('counts.day'), Object.entries(days).reverse().map(([d, c]) => [d, sum(c.start), sum(c.finish)]));
}

let stats;
say($('note'), () => t('counts.loading'));
startLanguage(() => { if (stats) draw(stats); });
try {
  stats = await loadStats();
  draw(stats);
  say($('note'), () => t('counts.note'));
} catch (e) {
  console.error(e);
  say($('note'), () => t('counts.error'));
}

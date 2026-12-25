// The "Your stats" page.
import { countyOf, loadInfo, said } from './church-info.js';
import { num, t } from './i18n.js';
import { STAT_LEVELS, countyStats, guessStats, streaks } from './my-stats.js';
import { dayOf } from './scoring.js';

/** Fills the box. The counties and church names come a moment later, from their own file. */
export async function drawMyStats(box, stats, { el, fmtDistance }) {
  const turn = (box.turn = Symbol());
  const levels = STAT_LEVELS.filter((level) => stats.levels[level]);
  const { n, average, near, best } = guessStats(stats);
  const { current, longest } = streaks(stats.days, dayOf());
  const card = (title, ...kids) => el('section', { className: 'card' }, el('div', { className: 'card-head' }, el('h2', { textContent: title })), ...kids);
  const tiles = (...list) => el('div', { className: 'stats' }, ...list.map(([value, label]) => el('div', {}, el('b', { textContent: value }), el('span', { textContent: label }))));
  const note = (text) => el('p', { className: 'hint', textContent: text });
  const draw = (info) => {
    const games = levels.reduce((sum, level) => sum + stats.levels[level].n, 0);
    const church = info?.churches[best?.church];
    const table = el('table', { className: 'my-levels' },
      el('thead', {}, el('tr', {}, ...['level', 'my.games', 'my.average', 'my.best'].map((key) => el('th', { textContent: t(key) })))),
      el('tbody', {}, ...levels.map((level) => {
        const s = stats.levels[level];
        return el('tr', {}, ...[t(`level.${level}`), num(s.n), num(Math.round(s.sum / s.n)), num(s.best)].map((text) => el('td', { textContent: text })));
      })));
    const counties = () => {
      const { best, worst } = countyStats(stats, (id) => countyOf(info, id));
      if (!best) return note(t('my.counties-few'));
      return el('table', { className: 'my-counties' }, el('tbody', {}, ...[['my.best-county', best], ['my.worst-county', worst]].filter(([, c]) => c).map(([key, c]) =>
        el('tr', {}, el('td', { textContent: t(key) }), el('td', {}, el('b', { textContent: said(info.counties[c.county]) }), el('small', { textContent: t('my.county-points', { n: Math.round(c.average) }) }))))));
    };
    box.replaceChildren(
      card(t('my.finished', { n: games }), table),
      card(t('my.streaks'), tiles([num(current), t('my.current', { n: current })], [num(longest), t('my.longest', { n: longest })])),
      ...(n ? [
        card(t('my.guesses'), tiles([fmtDistance(average), t('my.average-km')], [fmtDistance(best.km), church ? t('my.best-guess-of', { church: said(church.name) }) : t('my.best-guess')], [num(near), t('my.near', { n: near })]), note(t('my.no-pin'))),
        ...(info === undefined ? [] : [card(t('my.counties'), info ? counties() : note(t('my.counties-error')))]),
      ] : []));
  };
  if (!levels.length) {
    return box.replaceChildren(el('section', { className: 'card' }, el('h2', { textContent: t('my.empty') }), el('p', { className: 'sub', textContent: t('my.empty-about') }), el('a', { className: 'btn green', href: '#/', textContent: t('play') })));
  }
  draw();
  if (!n) return;
  const info = await loadInfo().catch(() => null);
  if (box.turn === turn) draw(info);
}

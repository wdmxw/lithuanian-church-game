// A result as text: no church names, so it gives no answers away.
import { MAX_TOTAL } from './scoring.js';
import { fmtDay, t } from './i18n.js';

/** One coloured square for a round's points. */
export const square = (points) => (points >= 4000 ? '🟩' : points >= 2000 ? '🟨' : points >= 500 ? '🟧' : '🟥');

/** The text for a finished game. points: one number for each round. */
export function shareText({ level, day, points, link }) {
  const what = level === 'daily' ? t('share.daily', { date: fmtDay(day) }) : t('share.free', { level: t(`level.${level}`) });
  return [
    `Kur Bažnyčia? ${what}`,
    t('share.score', { score: points.reduce((a, b) => a + b, 0), max: MAX_TOTAL }),
    points.map(square).join(''),
    link,
  ].join('\n');
}

// Challenging a friend: the page a link opens, the comparison and the box that asks for a name.
import { compare } from './challenge.js';
import { gameLink, share } from './share.js';
import { num, t } from './i18n.js';

const $ = (id) => document.getElementById(id);
export const challengeLink = (code) => `${gameLink()}#/c/${code}`;
export const replyLink = (code) => `${gameLink()}#/r/${code}`;

/**
 * Both players side by side. me: 'challenger' or 'friend'.
 * onPick is called with a round's number when it is pressed.
 */
export function versus(data, me, { el, fmtDistance, fmtTime, onPick }) {
  const other = me === 'friend' ? 'challenger' : 'friend';
  const result = compare(data);
  const sides = [result[me], result[other]];
  const name = data[other].name || t('challenge.friend');
  const key = result.winner === null ? 'draw' : `${result.winner === me ? 'won' : 'lost'}${result.equal ? '-faster' : ''}${result.winner === me || data[other].name ? '' : '-friend'}`;
  const cell = (big, note, best) => el('td', { className: best ? 'best' : '' }, el('b', { textContent: big }), el('small', { textContent: note }));
  return [
    el('p', { className: 'v-winner', textContent: t(`versus.${key}`, { name }) }),
    el('table', { className: 'versus' },
      el('thead', {}, el('tr', {}, ...[t('versus.church'), t('versus.you'), name].map((textContent) => el('th', { textContent, scope: 'col' })))),
      el('tbody', {}, ...data.churches.map((church, i) => {
        const title = onPick ? el('button', { type: 'button', title: t('final.show'), textContent: church.name }) : church.name;
        if (onPick) title.addEventListener('click', () => onPick(i));
        const rounds = sides.map((s) => s.rounds[i]);
        return el('tr', {}, el('th', { scope: 'row' }, title), ...rounds.map((r, k) => cell(num(r.points), r.km === null ? t('final.none') : fmtDistance(r.km), r.points > rounds[1 - k].points)));
      })),
      el('tfoot', {}, el('tr', {}, el('th', { scope: 'row', textContent: t('versus.total') }), ...sides.map((s, k) => cell(num(s.points), fmtTime(s.ms), result.winner === (k ? other : me)))))),
  ];
}

/** The page of a challenge link, before the game. Does not say the score to beat. */
export function drawIntro(data, saved, fmtLimit) {
  const { name } = data.challenger;
  $('ch-title').textContent = name ? t('challenge.from', { name }) : t('challenge.from-friend');
  $('ch-text').textContent = t('challenge.about');
  $('ch-facts').textContent = `${t('final.level', { level: t(`level.${data.level}`) })} · ${t('round-time')}: ${fmtLimit(data.limit)}`;
  $('ch-play').textContent = t(!saved ? 'play' : saved.rounds.every((r) => r.done) ? 'challenge.see' : 'daily.continue');
  $('ch-facts').hidden = $('ch-play').hidden = false;
  $('ch-note').textContent = t('challenge.no-upload');
  $('ch-versus').replaceChildren();
}

/** A link that does not work, or whose church is gone. */
export function drawProblem(error) {
  $('ch-title').textContent = t(`challenge.${error}-title`);
  $('ch-text').textContent = t(`challenge.${error}`);
  $('ch-facts').hidden = $('ch-play').hidden = true;
  $('ch-note').textContent = '';
  $('ch-versus').replaceChildren();
}

/** The page of a reply link: the result, without playing again. */
export function drawReply(data, me, helpers) {
  const name = data.friend.name;
  $('ch-title').textContent = me === 'friend' ? t('challenge.your-reply') : name ? t('challenge.reply-from', { name }) : t('challenge.reply-from-friend');
  $('ch-text').textContent = `${t('final.level', { level: t(`level.${data.level}`) })} · ${t('round-time')}: ${helpers.fmtLimit(data.limit)}`;
  $('ch-facts').hidden = $('ch-play').hidden = true;
  $('ch-note').textContent = '';
  $('ch-versus').replaceChildren(...versus(data, me, helpers));
}

/** Asks for a name, which can be left empty, then shares the text. makeText gets the name. */
export function askName(button, title, savedName, makeText) {
  $('name-title').textContent = title;
  $('name-input').value = savedName;
  $('name-form').onsubmit = () => { share(makeText($('name-input').value), button); };
  $('name-cancel').onclick = () => $('name-box').close();
  $('name-box').showModal();
}

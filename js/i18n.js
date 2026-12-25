// The two languages. All texts are in texts.js.
import { TEXTS } from './texts.js';

export const LANGS = ['en', 'lt'];
const KEY = 'kur-baznycia:lang'; // the player's choice, kept in this browser
let current = 'en';
try { if (localStorage.getItem(KEY) === '"lt"') current = 'lt'; } catch { /* private mode, or not in a browser */ }
export const lang = () => current;

/** Which form a number needs: 0 = one, 1 = a few (Lithuanian only), last = many. */
export function pluralForm(n, l = current) {
  if (l === 'en') return n === 1 ? 0 : 1;
  if (!Number.isInteger(n)) return 1; // 4,5 dienos
  const ten = n % 10, hundred = n % 100;
  if (ten === 0 || (hundred > 10 && hundred < 20)) return 2;
  return ten === 1 ? 0 : 1;
}

const number = (n, l, options) => n.toLocaleString(l === 'lt' ? 'lt-LT' : 'en-US', options);
export const num = (n, options) => number(n, current, options);

/** The text for a key. Without a translation it is in English. */
export function t(key, values = {}, l = current) {
  const [en, lt] = TEXTS[key] ?? [];
  const text = (l === 'lt' && lt) || en;
  if (text === undefined) { console.error(`No text for ${key}`); return ''; }
  const own = l === 'lt' && lt ? 'lt' : 'en';
  return text.replace(/\{(\w+)((?:\|[^{}|]*)*)\}/g, (all, name, forms) => {
    if (!(name in values)) return all;
    const value = values[name];
    if (forms) return forms.slice(1).split('|')[pluralForm(value, own)];
    return typeof value === 'number' ? number(value, own) : value;
  });
}

const byEnglish = new Map(Object.keys(TEXTS).filter((k) => k.startsWith('err.')).map((k) => [TEXTS[k][0], k]));
/** An error message from the shared rules or the server, in the player's language. */
export const errorText = (message) => (byEnglish.has(message) ? t(byEnglish.get(message)) : message);

const MONTHS = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  lt: ['sausio', 'vasario', 'kovo', 'balandžio', 'gegužės', 'birželio', 'liepos', 'rugpjūčio', 'rugsėjo', 'spalio', 'lapkričio', 'gruodžio'],
};
/** 2026-12-26 as "26 Dec" or "gruodžio 26 d.", with the year if asked. */
export function fmtDay(day, { year = false } = {}) {
  const [y, m, d] = day.split('-').map(Number);
  const month = MONTHS[current][m - 1];
  if (current === 'lt') return `${year ? `${y} m. ` : ''}${month} ${d} d.`;
  return `${d} ${month}${year ? ` ${y}` : ''}`;
}

/** The parts of a text with [links](address), ready for replaceChildren. */
export function rich(text) {
  return text.split(/(\[[^\]]+\]\([^)]+\))/).filter(Boolean).map((part) => {
    const m = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (!m) return part;
    const a = document.createElement('a');
    a.href = m[2];
    if (!m[2].startsWith('#')) { a.target = '_blank'; a.rel = 'noopener'; }
    a.textContent = m[1];
    return a;
  });
}

/* Fixed texts are marked in the page: data-t for the text, data-t-title and so on for attributes. */
const ATTRIBUTES = ['title', 'aria-label', 'placeholder', 'alt'];
export function mark(node, attribute, key) {
  node.setAttribute(`data-t-${attribute}`, key);
  node.setAttribute(attribute, t(key));
}

/* Texts that change while playing: the function is called again when the language changes. */
const live = new Map();
export function say(node, text) {
  live.set(node, text);
  node.replaceChildren(...[text()].flat());
}

export function applyTexts() {
  document.documentElement.lang = current;
  for (const n of document.querySelectorAll('[data-t]')) n.replaceChildren(...rich(t(n.dataset.t)));
  for (const a of ATTRIBUTES) for (const n of document.querySelectorAll(`[data-t-${a}]`)) n.setAttribute(a, t(n.getAttribute(`data-t-${a}`)));
  for (const [node, text] of live) node.replaceChildren(...[text()].flat());
  for (const b of document.querySelectorAll('[data-lang]')) b.setAttribute('aria-pressed', String(b.dataset.lang === current));
}

/** Turns on the EN / LT buttons. Changes texts only, so a game goes on as it was. */
export function startLanguage(onChange = () => {}) {
  applyTexts();
  for (const b of document.querySelectorAll('[data-lang]')) b.addEventListener('click', () => {
    if (b.dataset.lang === current) return;
    current = b.dataset.lang;
    try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* private mode: until the page is closed */ }
    applyTexts();
    onChange();
  });
}
export const setLang = (l) => { current = l; }; // for the tests

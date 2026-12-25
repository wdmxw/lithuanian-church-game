// Names, places and facts about the churches (data/church-info.json).
// Loaded only when something needs them, so that the game starts as fast as before.
import { lang } from './i18n.js';

let loading;
/** The whole file. After a failure the next call tries again. */
export function loadInfo() {
  return (loading ??= fetch('data/church-info.json', { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Church info: ${r.status}`))))
    .catch((e) => { loading = undefined; throw e; }));
}

/** A { en, lt } text in the player's language. */
export const said = (text) => text?.[lang()] ?? text?.en ?? '';
export const countyOf = (info, id) => info.municipalities[info.churches[id]?.municipality]?.county;

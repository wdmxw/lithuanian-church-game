// The robot check: Cloudflare Turnstile. Most players don't see it. The score server
// checks the answer (scripts/score-server/robot-check.js).
import { CONFIG } from './config.js';
import { lang } from './i18n.js';

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading;
function load() {
  return (loading ??= new Promise((resolve, reject) => {
    const script = Object.assign(document.createElement('script'), { src: SCRIPT, async: true });
    script.onload = () => (globalThis.turnstile ? resolve(globalThis.turnstile) : reject(new Error('No robot check')));
    script.onerror = () => { loading = null; script.remove(); reject(new Error('The robot check did not load')); };
    document.head.append(script);
  }));
}

/**
 * The answer of the check, for one game and one use ('play' or 'upload').
 * quiet: gives up instead of asking the player to do something.
 */
export async function passCheck(box, id, use, { quiet = false, wait = 120_000 } = {}) {
  let turnstile, timer, widget;
  const place = document.createElement('div');
  try {
    turnstile = await Promise.race([load(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The robot check did not load')), 15_000); })]);
    clearTimeout(timer);
    box.append(place);
    return await new Promise((resolve, reject) => {
      const stop = (why) => () => { reject(new Error(why)); return true; };
      timer = setTimeout(stop('The robot check took too long'), wait);
      widget = turnstile.render(place, {
        sitekey: CONFIG.robotKey, action: use, cData: id, appearance: 'interaction-only', theme: 'dark', language: lang(), retry: 'never',
        callback: resolve, 'error-callback': stop('The robot check failed'), 'timeout-callback': stop('The robot check timed out'), 'unsupported-callback': stop('The robot check does not work in this browser'),
        ...(quiet && { 'before-interactive-callback': stop('The robot check needs the player') }),
      });
    });
  } finally {
    clearTimeout(timer);
    if (widget !== undefined) turnstile.remove(widget);
    place.remove();
  }
}

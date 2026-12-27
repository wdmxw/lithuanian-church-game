// Plays a game together with the score server (scripts/score-server/game.js), which picks the
// churches and times the rounds. Without the server the game goes on by itself, and its score
// waits for the owner's OK.
// In a saved game: server = 'new' (not told yet), true, or false (goes on without it).
// In a round: told = what the server knows, 'start' or 'guess'.
import { CONFIG, githubRepo } from './config.js';

const TIMEOUT_MS = 6000;
const PAUSES_MS = [400, 1200]; // before trying again
const MAX_WAIT_MS = 8000; // for a church

export const hasServer = () => Boolean(githubRepo() && CONFIG.scoreUrl);

class Refused extends Error {}

/** Asking twice does no harm: the server gives the same answer again. */
async function ask(what, body) {
  for (let n = 0; ; n++) {
    try {
      const r = await fetch(new URL(`game/${what}`, CONFIG.scoreUrl), { method: 'POST', body: JSON.stringify(body), keepalive: true, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (r.status >= 500) throw new Error(`Score server: ${r.status}`);
      const j = await r.json();
      if (!j.ok) throw new Refused(j.error);
      return j;
    } catch (e) {
      if (e instanceof Refused || n === PAUSES_MS.length) throw e;
      await new Promise((resolve) => setTimeout(resolve, PAUSES_MS[n]));
    }
  }
}

async function send(g, { recent, save, given }) {
  const next = (i, church) => {
    if (g.server !== true || !church || g.rounds[i].church) return;
    Object.assign(g.rounds[i], church);
    given(g, church.church);
  };
  if (g.server === 'new') {
    const a = await ask('new', { id: g.id, level: g.level, day: g.day, limit: g.limit, recent: recent(g.level) });
    if (g.server !== 'new') return; // it took too long, and the game went on
    g.server = true;
    next(0, a.next);
    save(g);
  }
  for (const [i, r] of g.rounds.entries()) {
    if (g.server !== true) return;
    if (r.startedAt && !r.told) {
      await ask('start', { id: g.id, round: i });
      r.told = 'start';
      save(g);
    }
    if (r.done && r.told === 'start') {
      const a = await ask('guess', { id: g.id, round: i, guess: r.guess });
      r.told = 'guess';
      if (g.server === true) { r.ms = a.ms; if (i + 1 < g.rounds.length) next(i + 1, a.next); }
      save(g);
    }
  }
}

let queue = Promise.resolve(); // one thing at a time, in order
/** Tells the server what has happened since the last time. What does not get through is told the next time. */
export function tell(g, hooks) {
  if (!g.server) return Promise.resolve();
  queue = queue.then(() => send(g, hooks)).catch((e) => {
    console.warn(e);
    if (e instanceof Refused) { g.server = false; hooks.save(g); }
  });
  return queue;
}

/** Another church for this round, or undefined if the server gives none. */
export async function swapChurch(g, i, hooks) {
  await tell(g, hooks);
  if (g.server !== true) return undefined;
  try { return (await ask('swap', { id: g.id, round: i, church: g.rounds[i].church })).next; } catch (e) { console.warn(e); return undefined; }
}

/** Waits until the church of round i is known. If that takes too long, the game goes on without the server. */
export async function waitForChurch(g, i, hooks) {
  if (g.rounds[i].church) return true;
  let timer;
  await Promise.race([tell(g, hooks), new Promise((resolve) => { timer = setTimeout(resolve, MAX_WAIT_MS); })]);
  clearTimeout(timer);
  if (g.rounds[i].church) return true;
  g.server = false;
  return false;
}

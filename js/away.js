// Notes when a player leaves the game while a round is running: another tab or app, or a locked phone.
// Only sent with an uploaded result, for the owner. See the Privacy page.
export const MIN_AWAY = 3000; // shorter is an accident
export const MAX_AWAY = 30; // for a whole game

const running = (r) => Boolean(r?.startedAt && !r.done && r.away);

/** The page was hidden. Returns true if there is something to save. */
export function leave(round, now = Date.now()) {
  if (!running(round) || round.leftAt) return false;
  round.leftAt = now;
  return true;
}
/** The player is back, or the round has ended while they were away. */
export function comeBack(round, now = Date.now()) {
  if (!round?.leftAt) return false;
  const ms = now - round.leftAt;
  delete round.leftAt;
  if (ms >= MIN_AWAY) round.away.push(ms);
  return true;
}

/** For the upload: the length of every absence in each round. null = the round was started before this was noted. */
export function awayTimes(rounds) {
  let left = MAX_AWAY, more = 0;
  const times = rounds.map(({ away }) => {
    if (!Array.isArray(away)) return null;
    const kept = away.slice(0, left);
    left -= kept.length; more += away.length - kept.length;
    return kept;
  });
  return { rounds: times, more };
}

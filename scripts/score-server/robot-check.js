// Asks Cloudflare Turnstile whether the browser passed the robot check. Secret: ROBOT_KEY.
const VERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Each answer (token) works once, for one game, and for one use: 'play' or 'upload'. */
export async function isPerson(token, id, use, env) {
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  const r = await fetch(VERIFY, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: env.ROBOT_KEY, response: token }), signal: AbortSignal.timeout(10_000) });
  const { success, action, cdata } = await r.json();
  return success === true && action === use && cdata === id;
}

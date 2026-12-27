// What makes a score wait for the owner's OK before it goes on the leaderboard.
export const FASTEST_MS = 3000; // the fastest real guess so far took 5.7 s

// Companies that rent out servers, and VPNs. Players' home and phone networks do not have such names.
const HOSTING = /\bhost|hosting|\bservers?\b|\bvps\b|\bvpn\b|cloud|data ?cent(er|re)|dedicated|colo(cation|crossing)|h2nexus|amazon|\baws\b|microsoft|digital ?ocean|hetzner|\bovh|linode|vultr|choopa|constant company|contabo|leaseweb|scaleway|ionos|oracle|alibaba|tencent|datacamp|m247|packethub|tefincom|\btor\b/i;
// Apple's Private Relay on iPhones comes from these.
const PRIVATE_RELAY = /cloudflare|akamai|fastly/i;

/** The name of the company, if the request comes from a rented server or a VPN. */
export function hostingNetwork(request) {
  const name = String(request.cf?.asOrganization ?? '').slice(0, 80);
  return HOSTING.test(name) && !PRIVATE_RELAY.test(name) ? name : '';
}

/** Browsers always send these. Scripts usually do not. */
export function isBrowser(request) {
  const h = request.headers;
  return /^Mozilla\/5\.0 \(/.test(h.get('User-Agent') || '') && Boolean(h.get('Origin')) && Boolean(h.get('Accept-Language'));
}

/** The reasons to wait, in words for the owner. None = straight to the leaderboard. sent: the times the game sent, if any. */
export function reasonsToWait({ request, entry, game, sent }) {
  const times = [...entry.rounds.map((r) => r.ms), ...(Array.isArray(sent) ? sent.map((r) => r?.ms).filter(Number.isFinite) : [])];
  const fastest = Math.min(...times);
  const company = hostingNetwork(request) || game?.hosting;
  return [
    !game && 'The server did not run this game (started before the update, lost connection, or a script)',
    fastest < FASTEST_MS && `A guess took ${(fastest / 1000).toFixed(2)} s`,
    game?.rounds.some((r) => r.late) && 'A round took longer than its limit',
    company && `Rented server or VPN: ${company}`,
    !isBrowser(request) && 'Not sent by a normal browser',
  ].filter(Boolean);
}

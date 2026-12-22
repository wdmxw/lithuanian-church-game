// Site settings.
export const CONFIG = {
  // "owner/repository" on GitHub, used for leaderboard uploads.
  // Leave empty on GitHub Pages (https://owner.github.io/repository/):
  // the game works it out from the address. Fill it in for a custom domain.
  repo: '',
};

export function githubRepo(loc = globalThis.location) {
  if (/^[\w.-]+\/[\w.-]+$/.test(CONFIG.repo)) return CONFIG.repo;
  const host = loc.hostname.toLowerCase();
  if (!host.endsWith('.github.io')) return null;
  const owner = host.slice(0, -'.github.io'.length);
  const first = loc.pathname.split('/').filter(Boolean)[0];
  return `${owner}/${first && !first.endsWith('.html') ? first : host}`;
}

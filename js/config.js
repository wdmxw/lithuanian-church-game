// Site settings.
export const CONFIG = {
  // "owner/repository" on GitHub, used for leaderboard uploads.
  // Leave empty on GitHub Pages (https://owner.github.io/repository/):
  // the game works it out from the address. Fill it in for a custom domain.
  repo: '',
  // Address of the Google Apps Script that receives uploaded results
  // (scripts/upload-inbox.gs). Public, not a secret.
  uploadUrl: 'https://script.google.com/macros/s/AKfycbyY8Tic7bBkKsg7UMu4LJg8KRIbiV2fbYLBVGke7PJzsXsaaaacIjBGLy4l_3RK-3UW/exec',
  // Address of the score server (scripts/score-server), which bans cheaters.
  // Results go there first. Leave empty to send them straight to uploadUrl.
  scoreUrl: 'https://kur-baznycia-scores.kur-baznycia.workers.dev/',
  // Site key of the robot check (Cloudflare Turnstile). Public, not a secret.
  robotKey: '0x4AAAAAAHEsBLP7wmYV2Xbu',
};

export function githubRepo(loc = globalThis.location) {
  if (/^[\w.-]+\/[\w.-]+$/.test(CONFIG.repo)) return CONFIG.repo;
  const host = loc.hostname.toLowerCase();
  if (!host.endsWith('.github.io')) return null;
  const owner = host.slice(0, -'.github.io'.length);
  const first = loc.pathname.split('/').filter(Boolean)[0];
  return `${owner}/${first && !first.endsWith('.html') ? first : host}`;
}

// Local server: serves the game and writes uploaded results to
// data/leaderboard.json. No dependencies. Run with: npm start
import http from 'node:http';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { addEntry, buildEntry, nameTaken } from './js/scoring.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

export function createServer({ root = ROOT, boardFile = path.join(root, 'data/leaderboard.json') } = {}) {
  let queue = Promise.resolve(); // one write at a time

  async function save(raw) {
    const churches = (await Promise.all(['churches', 'specialist'].map(async (f) => JSON.parse(await fs.readFile(path.join(root, `data/${f}.json`), 'utf8')).churches))).flat();
    const entry = buildEntry(raw, churches);
    const board = JSON.parse(await fs.readFile(boardFile, 'utf8'));
    if (nameTaken(board.entries, entry)) throw new Error('This name has already played today. Use another name.');
    addEntry(board, entry);
    await fs.writeFile(boardFile + '.tmp', JSON.stringify(board, null, 2) + '\n');
    await fs.rename(boardFile + '.tmp', boardFile);
    return entry;
  }

  const json = (res, code, body) => {
    res.writeHead(code, { 'Content-Type': TYPES['.json'], 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/api/status') return json(res, 200, { app: 'kur-baznycia' });
      if (url.pathname === '/api/scores') {
        if (req.method !== 'POST') return json(res, 405, { error: 'Use POST.' });
        // Requiring JSON stops other websites from posting here in the background.
        if (!/^application\/json/.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'Send JSON.' });
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 20_000) return json(res, 413, { error: 'Result is too large.' });
        }
        let raw;
        try { raw = JSON.parse(body); } catch { return json(res, 400, { error: 'Result is not readable.' }); }
        const job = queue.then(() => save(raw));
        queue = job.catch(() => {});
        try { return json(res, 200, { entry: await job }); } catch (e) {
          return json(res, e.code ? 500 : 400, { error: e.code ? 'Could not write the leaderboard file.' : e.message });
        }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Not allowed.' });
      let rel = decodeURIComponent(url.pathname);
      if (rel.endsWith('/')) rel += 'index.html';
      const file = path.join(root, rel);
      if (!file.startsWith(root + path.sep) || /[\\/]\./.test(file.slice(root.length))) return json(res, 404, { error: 'Not found.' });
      const data = await fs.readFile(file);
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Content-Length': data.length, 'Cache-Control': 'no-cache',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
      json(res, 404, { error: 'Not found.' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const lan = process.argv.includes('--lan');
  const port = Number(process.env.PORT) || 8080;
  const server = createServer();
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Close the other program, or set PORT to another number.` : e.message);
    process.exit(1);
  });
  server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
    console.log(`Game running at http://localhost:${port}`);
    if (lan) for (const a of Object.values(os.networkInterfaces()).flat()) {
      if (a.family === 'IPv4' && !a.internal) console.log(`On a phone on the same Wi-Fi: http://${a.address}:${port}`);
    }
    console.log('Press Ctrl+C to stop.');
  });
}

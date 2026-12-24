// Heartbeat Haunt local server.
//
//   node server.mjs          webcam signals through Presage SmartSpectra
//                            (needs SMARTSPECTRA_API_KEY)
//   node server.mjs --sim    made-up signals, no camera or key
//
// Serves the game on 127.0.0.1 only and streams signals to the page with
// Server-Sent Events. Nothing is saved to disk.

import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';

import { SimSource, SmartSpectraSource } from './signals.mjs';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

export function parseArgs(argv) {
  const args = { sim: false, port: 5177, open: true, telemetry: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--sim') args.sim = true;
    else if (a === '--no-open') args.open = false;
    else if (a === '--telemetry') args.telemetry = true;
    else if (a === '--port') args.port = Number(argv[++i]);
  }
  return args;
}

export function createApp({ source, token, mode, port, onConnect = () => {} }) {
  const clients = new Set();
  let latest = null;
  source.on('signal', (s) => {
    latest = s;
    const line = `data: ${JSON.stringify(s)}\n\n`;
    for (const res of clients) res.write(line);
  });

  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

  const server = createServer(async (req, res) => {
    // Only this machine, and only pages that know the token, get signals.
    if (!allowedHosts.has(req.headers.host)) return send(res, 403, 'Forbidden');
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.pathname === '/events') {
      if (url.searchParams.get('t') !== token) return send(res, 403, 'Forbidden');
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store',
        Connection: 'keep-alive' });
      res.write(`event: hello\ndata: ${JSON.stringify({ mode })}\n\n`);
      if (latest) res.write(`data: ${JSON.stringify(latest)}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      onConnect();
      return undefined;
    }

    if (url.pathname === '/sim' && req.method === 'POST') {
      if (req.headers['x-haunt-token'] !== token) return send(res, 403, 'Forbidden');
      if (mode !== 'sim') return send(res, 409, 'Not in sim mode');
      const body = await readBody(req);
      try {
        source.control(JSON.parse(body || '{}'));
      } catch {
        return send(res, 400, 'Bad JSON');
      }
      return send(res, 204, '');
    }

    if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = normalize(join(ROOT, path));
    if (!file.startsWith(ROOT)) return send(res, 403, 'Forbidden');
    try {
      const data = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'" });
      return res.end(data);
    } catch {
      return send(res, 404, 'Not found');
    }
  });

  server.on('close', () => {
    for (const res of clients) res.end();
    clients.clear();
  });
  return server;
}

function send(res, code, text) {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 4096) req.destroy();
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? `start "" "${url}"`
    : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const apiKey = process.env.SMARTSPECTRA_API_KEY;
  if (!args.sim && !apiKey) {
    console.error('SMARTSPECTRA_API_KEY is not set. Get a key at physiology.presagetech.com,');
    console.error('or play with made-up signals: npm run sim');
    process.exit(2);
  }
  const mode = args.sim ? 'sim' : 'camera';
  const source = args.sim ? new SimSource() : new SmartSpectraSource({ apiKey, telemetry: args.telemetry });
  source.on('sdkError', (e) => console.error('SmartSpectra error:', e.code, e.message));

  const token = randomBytes(16).toString('hex');
  // The camera starts only when the page connects, which it does after its consent screen.
  let started = false;
  const startOnce = async () => {
    if (started) return;
    started = true;
    try {
      await source.start();
    } catch (e) {
      console.error(`Could not start the camera: ${e.message}`);
      if (e.code === 'ERR_MODULE_NOT_FOUND') console.error('Run npm install first, or use npm run sim.');
    }
  };
  const server = createApp({ source, token, mode, port: args.port, onConnect: startOnce });
  server.listen(args.port, '127.0.0.1', async () => {
    const url = `http://127.0.0.1:${args.port}/?t=${token}`;
    console.log(`Heartbeat Haunt (${mode}) at ${url}`);
    if (args.open) openBrowser(url);
  });

  const shutdown = async () => {
    await source.stop();
    server.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

// Run main() only when started as `node server.mjs`, not when tests import this file.
// Windows can report the same path with a different drive-letter case, so compare
// real paths, ignoring case there.
export function isEntry(argv1 = process.argv[1], self = fileURLToPath(import.meta.url),
  platform = process.platform) {
  if (!argv1) return false;
  try {
    const a = realpathSync(argv1);
    const b = realpathSync(self);
    return platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  } catch {
    return false;
  }
}

if (isEntry()) {
  main();
}

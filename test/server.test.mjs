import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createApp, isEntry, parseArgs } from '../server.mjs';
import { SimSource } from '../signals.mjs';

function call(port, path, { method = 'GET', headers = {}, body, host } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method,
      headers: { Host: host ?? `127.0.0.1:${port}`, ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => {
        data += c;
        if (res.headers['content-type']?.startsWith('text/event-stream') && data.includes('data:')) {
          req.destroy();
          resolve({ status: res.statusCode, headers: res.headers, body: data });
        }
      });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', (e) => (e.code === 'ECONNRESET' ? null : reject(e)));
    if (body) req.write(body);
    req.end();
  });
}

async function withServer(fn, mode = 'sim') {
  const source = new SimSource({ random: () => 0.5 });
  let connected = 0;
  const server = createApp({ source, token: 'tok', mode, port: 0, onConnect: () => { connected += 1; } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  // createApp checks the Host header against the port it was given, so rebuild with the real port.
  server.close();
  const real = createApp({ source, token: 'tok', mode, port, onConnect: () => { connected += 1; } });
  await new Promise((r) => real.listen(port, '127.0.0.1', r));
  try {
    await fn(port, source, () => connected);
  } finally {
    real.closeAllConnections?.();
    await new Promise((r) => real.close(r));
  }
}

test('parseArgs', () => {
  assert.deepEqual(parseArgs(['--sim', '--port', '6000', '--no-open']),
    { sim: true, port: 6000, open: false, telemetry: false });
});

test('serves the game with a CSP and blocks other hosts', async () => {
  await withServer(async (port) => {
    const ok = await call(port, '/');
    assert.equal(ok.status, 200);
    assert.match(ok.body, /Heartbeat Haunt/);
    assert.match(ok.headers['content-security-policy'], /default-src 'self'/);
    assert.equal((await call(port, '/', { host: 'evil.example:80' })).status, 403);
    assert.equal((await call(port, '/../server.mjs')).status, 404);
  });
});

test('signals need the token, and the camera starts on the first good connect', async () => {
  await withServer(async (port, source, connected) => {
    assert.equal((await call(port, '/events?t=nope')).status, 403);
    assert.equal(connected(), 0);
    source.tick();
    const res = await call(port, '/events?t=tok');
    assert.equal(res.status, 200);
    assert.match(res.body, /"mode":"sim"/);
    assert.equal(connected(), 1);
  });
});

test('sim controls need the token and sim mode', async () => {
  await withServer(async (port, source) => {
    const body = JSON.stringify({ target: 130 });
    assert.equal((await call(port, '/sim', { method: 'POST', body })).status, 403);
    const ok = await call(port, '/sim', { method: 'POST', body, headers: { 'X-Haunt-Token': 'tok' } });
    assert.equal(ok.status, 204);
    assert.equal(source.target, 130);
  });
  await withServer(async (port) => {
    const res = await call(port, '/sim', { method: 'POST', body: '{}', headers: { 'X-Haunt-Token': 'tok' } });
    assert.equal(res.status, 409);
  }, 'camera');
});

test('isEntry matches the started file, ignoring case on Windows', () => {
  const self = fileURLToPath(new URL('../server.mjs', import.meta.url));
  assert.equal(isEntry(self, self, 'linux'), true);
  assert.equal(isEntry(undefined, self, 'linux'), false);
  assert.equal(isEntry('/no/such/file.mjs', self, 'linux'), false);
  assert.equal(isEntry(fileURLToPath(import.meta.url), self, 'linux'), false);
});

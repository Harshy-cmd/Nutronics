import assert from 'node:assert/strict';
import express from 'express';
import cors from 'cors';
import { isAllowedOrigin } from '../src/corsConfig.js';
import { isDevelopment, isFailClosed } from '../src/envConfig.js';

console.log('=== SMOKE TEST: FAIL-CLOSED SECURITY VERIFICATION ===');

// Part 1: Logic checks with NODE_ENV=development
process.env.NODE_ENV = 'development';
delete process.env.CORS_ALLOWED_ORIGINS;
assert.equal(isDevelopment(), true);
assert.equal(isFailClosed(), false);
assert.equal(isAllowedOrigin('http://localhost:5173'), true, 'localhost must be allowed in explicit development');
assert.equal(isAllowedOrigin('http://192.168.1.50:5173'), true, 'private LAN must be allowed in explicit development');
assert.equal(isAllowedOrigin('https://malicious.com'), false, 'external origin must be rejected in development');
console.log('✓ NODE_ENV=development permits localhost and private LAN, rejects external');

// Part 2: Logic checks with NODE_ENV unset
delete process.env.NODE_ENV;
delete process.env.CORS_ALLOWED_ORIGINS;
assert.equal(isDevelopment(), false);
assert.equal(isFailClosed(), true);
assert.equal(isAllowedOrigin('http://localhost:5173'), false, 'localhost MUST be rejected when NODE_ENV is unset without allowlist');
assert.equal(isAllowedOrigin('http://192.168.1.50:5173'), false, 'private LAN MUST be rejected when NODE_ENV is unset without allowlist');
assert.equal(isAllowedOrigin('https://malicious.com'), false, 'external origin MUST be rejected when NODE_ENV is unset without allowlist');
console.log('✓ NODE_ENV unset fails closed: localhost, private LAN, and external origins are all rejected');

// Part 3: Live Express server test with NODE_ENV unset
async function testLiveServer() {
  const app = express();
  app.use(
    cors({
      origin: (origin, cb) => {
        if (isAllowedOrigin(origin)) {
          cb(null, true);
        } else {
          cb(null, false);
        }
      },
    })
  );
  app.get('/test', (_req, res) => res.json({ ok: true }));

  const server = await new Promise<any>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;

  try {
    // 1. Unset NODE_ENV: probe localhost
    const resLocalhost = await fetch(`http://127.0.0.1:${port}/test`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    const headerLocalhost = resLocalhost.headers.get('access-control-allow-origin');
    assert.equal(headerLocalhost, null, 'Access-Control-Allow-Origin header must NOT be present for localhost when NODE_ENV is unset');

    // 2. Unset NODE_ENV: probe external origin
    const resExternal = await fetch(`http://127.0.0.1:${port}/test`, {
      headers: { Origin: 'https://evil.com' },
    });
    const headerExternal = resExternal.headers.get('access-control-allow-origin');
    assert.equal(headerExternal, null, 'Access-Control-Allow-Origin header must NOT be present for external origin');

    console.log('✓ Live HTTP server: when NODE_ENV is unset, both localhost and external origins are rejected with NO CORS header');
  } finally {
    server.close();
  }
}

await testLiveServer();
console.log('✓ Smoke test passed: fail-closed security verified completely');

import assert from 'node:assert/strict';
import { getNodeEnv, isDevelopment, isProduction, isFailClosed } from '../src/envConfig.js';

console.log('=== TEST ENV CONFIG HELPER (STRICT FAIL-CLOSED) ===');

// 1. Explicit environments via override
assert.equal(getNodeEnv('production'), 'production');
assert.equal(isProduction('production'), true);
assert.equal(isDevelopment('production'), false);
assert.equal(isFailClosed('production'), true);

assert.equal(getNodeEnv('development'), 'development');
assert.equal(isProduction('development'), false);
assert.equal(isDevelopment('development'), true);
assert.equal(isFailClosed('development'), false);

assert.equal(getNodeEnv('staging'), 'staging');
assert.equal(isProduction('staging'), false);
assert.equal(isDevelopment('staging'), false);
assert.equal(isFailClosed('staging'), true);

// 2. Unset / empty environments fail closed (production-like)
assert.equal(getNodeEnv(''), '');
assert.equal(isProduction(''), false);
assert.equal(isDevelopment(''), false);
assert.equal(isFailClosed(''), true);

assert.equal(getNodeEnv('   '), '');
assert.equal(isProduction('   '), false);
assert.equal(isDevelopment('   '), false);
assert.equal(isFailClosed('   '), true);

// 3. Process.env simulation
const originalEnv = process.env.NODE_ENV;
try {
  // When NODE_ENV is unset/undefined, it MUST fail closed (isDevelopment is false)
  delete process.env.NODE_ENV;
  assert.equal(getNodeEnv(), '');
  assert.equal(isDevelopment(), false);
  assert.equal(isFailClosed(), true);

  // When NODE_ENV is explicitly set to 'development', permissive rules are enabled
  process.env.NODE_ENV = 'development';
  assert.equal(getNodeEnv(), 'development');
  assert.equal(isDevelopment(), true);
  assert.equal(isFailClosed(), false);

  // When NODE_ENV is explicitly set to 'production', fail closed is enforced
  process.env.NODE_ENV = 'production';
  assert.equal(getNodeEnv(), 'production');
  assert.equal(isProduction(), true);
  assert.equal(isDevelopment(), false);
  assert.equal(isFailClosed(), true);
} finally {
  if (originalEnv !== undefined) {
    process.env.NODE_ENV = originalEnv;
  } else {
    delete process.env.NODE_ENV;
  }
}

console.log('✓ All envConfig fail-closed unit tests passed successfully');

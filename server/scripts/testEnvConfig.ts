import assert from 'node:assert/strict';
import { getNodeEnv, isProduction, isDevelopment } from '../src/envConfig.js';

console.log('=== TEST ENV CONFIG HELPER ===');

// 1. Explicit environments via override
assert.equal(getNodeEnv('production'), 'production');
assert.equal(isProduction('production'), true);
assert.equal(isDevelopment('production'), false);

assert.equal(getNodeEnv('development'), 'development');
assert.equal(isProduction('development'), false);
assert.equal(isDevelopment('development'), true);

assert.equal(getNodeEnv('test'), 'test');
assert.equal(isProduction('test'), false);
assert.equal(isDevelopment('test'), true);

// 2. Unset / empty environments default to 'development'
assert.equal(getNodeEnv(''), 'development');
assert.equal(isProduction(''), false);
assert.equal(isDevelopment(''), true);

assert.equal(getNodeEnv('   '), 'development');
assert.equal(isProduction('   '), false);
assert.equal(isDevelopment('   '), true);

// 3. Process.env simulation
const originalEnv = process.env.NODE_ENV;
try {
  delete process.env.NODE_ENV;
  assert.equal(getNodeEnv(), 'development');
  assert.equal(isProduction(), false);
  assert.equal(isDevelopment(), true);

  process.env.NODE_ENV = 'production';
  assert.equal(getNodeEnv(), 'production');
  assert.equal(isProduction(), true);
  assert.equal(isDevelopment(), false);

  process.env.NODE_ENV = 'development';
  assert.equal(getNodeEnv(), 'development');
  assert.equal(isProduction(), false);
  assert.equal(isDevelopment(), true);
} finally {
  if (originalEnv !== undefined) {
    process.env.NODE_ENV = originalEnv;
  } else {
    delete process.env.NODE_ENV;
  }
}

console.log('✓ All envConfig unit tests passed successfully');

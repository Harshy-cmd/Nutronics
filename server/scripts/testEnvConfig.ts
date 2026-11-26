import assert from 'node:assert/strict';
import {
  getNodeEnv,
  isDevelopment,
  isProduction,
  isFailClosed,
  getAiRequestTimeout,
  getAiMessageTimeout,
  getAiMinDeadlineMs,
  DEFAULT_AI_MIN_DEADLINE_MS,
} from '../src/envConfig.js';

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

// 4. AI Provider Timeouts (Safe parsing and defaults)
console.log('\n--- AI Provider Timeouts Parsing & Defaults ---');
assert.equal(getAiRequestTimeout(undefined), 15000);
assert.equal(getAiRequestTimeout(''), 15000);
assert.equal(getAiRequestTimeout('0'), 15000);
assert.equal(getAiRequestTimeout('-500'), 15000);
assert.equal(getAiRequestTimeout('invalid'), 15000);
assert.equal(getAiRequestTimeout('5000'), 5000);
assert.equal(getAiRequestTimeout(20000), 20000);

assert.equal(getAiMessageTimeout(undefined), 30000);
assert.equal(getAiMessageTimeout(''), 30000);
assert.equal(getAiMessageTimeout('0'), 30000);
assert.equal(getAiMessageTimeout('-1000'), 30000);
assert.equal(getAiMessageTimeout('invalid'), 30000);
assert.equal(getAiMessageTimeout('45000'), 45000);
assert.equal(getAiMessageTimeout(10000), 10000);

const origReqTimeout = process.env.AI_REQUEST_TIMEOUT;
const origMsgTimeout = process.env.AI_MESSAGE_TIMEOUT;
try {
  process.env.AI_REQUEST_TIMEOUT = '18000';
  assert.equal(getAiRequestTimeout(), 18000);
  process.env.AI_REQUEST_TIMEOUT = '0';
  assert.equal(getAiRequestTimeout(), 15000);

  process.env.AI_MESSAGE_TIMEOUT = '42000';
  assert.equal(getAiMessageTimeout(), 42000);
  process.env.AI_MESSAGE_TIMEOUT = '-10';
  assert.equal(getAiMessageTimeout(), 30000);
} finally {
  if (origReqTimeout !== undefined) {
    process.env.AI_REQUEST_TIMEOUT = origReqTimeout;
  } else {
    delete process.env.AI_REQUEST_TIMEOUT;
  }
  if (origMsgTimeout !== undefined) {
    process.env.AI_MESSAGE_TIMEOUT = origMsgTimeout;
  } else {
    delete process.env.AI_MESSAGE_TIMEOUT;
  }
}

// 5. AI_MIN_DEADLINE_MS (Configurable above floor, hard minimum 10000ms, default 10000ms)
console.log('\n--- AI_MIN_DEADLINE_MS Validation, Floor Clamp & Defaults ---');
assert.equal(DEFAULT_AI_MIN_DEADLINE_MS, 10000);
const raisedWarnLogs: string[] = [];
const origWarnForRaised = console.warn;
try {
  console.warn = (...args: any[]) => raisedWarnLogs.push(args.join(' '));
  assert.equal(getAiMinDeadlineMs(undefined), 10000);
  assert.equal(getAiMinDeadlineMs(''), 10000);
  assert.equal(getAiMinDeadlineMs('   '), 10000);
  assert.equal(getAiMinDeadlineMs('10000'), 10000);
  assert.equal(getAiMinDeadlineMs('12000'), 12000);
  assert.equal(getAiMinDeadlineMs(15000), 15000);
  assert.equal(getAiMinDeadlineMs('600000'), 600000);
} finally {
  console.warn = origWarnForRaised;
}
assert.equal(raisedWarnLogs.length, 0, 'Valid >= 10000ms AI_MIN_DEADLINE_MS values must not log warnings');

const clampWarnLogs: string[] = [];
const origWarnForClamp = console.warn;
try {
  console.warn = (...args: any[]) => clampWarnLogs.push(args.join(' '));
  assert.equal(getAiMinDeadlineMs('5000'), 10000);
  assert.equal(getAiMinDeadlineMs(5000), 10000);
  assert.equal(getAiMinDeadlineMs('1'), 10000);
  assert.equal(getAiMinDeadlineMs('4321'), 10000);
  assert.equal(getAiMinDeadlineMs('9999'), 10000);
} finally {
  console.warn = origWarnForClamp;
}
assert.equal(clampWarnLogs.length, 5, 'Each AI_MIN_DEADLINE_MS value below 10000ms must log a clamp warning');
assert.ok(
  clampWarnLogs.every((w) => w.includes('10000ms') && !w.includes('5000') && !w.includes('4321') && !w.includes('9999')),
  'Clamp warnings must remain content-free and never echo raw configured values'
);

const minDeadlineWarnLogs: string[] = [];
const origWarn = console.warn;
try {
  console.warn = (...args: any[]) => minDeadlineWarnLogs.push(args.join(' '));
  assert.equal(getAiMinDeadlineMs('0'), 10000);
  assert.equal(getAiMinDeadlineMs('-500'), 10000);
  assert.equal(getAiMinDeadlineMs('12.5'), 10000);
  assert.equal(getAiMinDeadlineMs('Infinity'), 10000);
  assert.equal(getAiMinDeadlineMs('SECRET_BAD_VALUE_XYZ'), 10000);
  assert.equal(getAiMinDeadlineMs('700000'), 10000);
} finally {
  console.warn = origWarn;
}
assert.equal(minDeadlineWarnLogs.length, 6, 'Each invalid AI_MIN_DEADLINE_MS logs a warning');
assert.equal(
  minDeadlineWarnLogs.some((w) => w.includes('SECRET_BAD_VALUE_XYZ')),
  false,
  'Invalid AI_MIN_DEADLINE_MS warning is content-free'
);

const origMinDeadline = process.env.AI_MIN_DEADLINE_MS;
try {
  process.env.AI_MIN_DEADLINE_MS = '14000';
  assert.equal(getAiMinDeadlineMs(), 14000);
  console.warn = () => {};
  process.env.AI_MIN_DEADLINE_MS = '0';
  assert.equal(getAiMinDeadlineMs(), 10000);
} finally {
  console.warn = origWarn;
  if (origMinDeadline !== undefined) {
    process.env.AI_MIN_DEADLINE_MS = origMinDeadline;
  } else {
    delete process.env.AI_MIN_DEADLINE_MS;
  }
}

console.log('✓ All envConfig fail-closed unit tests passed successfully');

// node:test runs this file in its own child process, so mutating process.env
// here cannot affect other suites. The ambient secret is never read: it is
// only deleted or overwritten with randomly generated values.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { jwtSecret } from '../../src/config/security.js';

const ENV_KEY = 'JWT_SECRET';
const toHex = (value) =>
  ArrayBuffer.isView(value)
    ? Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('hex')
    : String(value);

function assertRejects(value, description) {
  if (value === undefined) delete process.env[ENV_KEY];
  else process.env[ENV_KEY] = value;

  let thrown;
  try {
    jwtSecret();
  } catch (error) {
    thrown = error;

  }

  assert.ok(thrown instanceof Error, `expected jwtSecret() to throw for ${description}`);

  const observed = [String(thrown.message), String(thrown.stack)].join('\n');
  const needles = value === undefined ? ['undefined'] : [value];
  for (const needle of needles) {
    if (needle) assert.ok(!observed.includes(needle), `${description} leaked a value`);
  }
}

beforeEach(() => {
  delete process.env[ENV_KEY];
});

afterEach(() => {
  delete process.env[ENV_KEY];
});

test('accepts a randomly generated 32-byte hex secret', { concurrency: false }, () => {
  const secret = randomBytes(32).toString('hex');
  process.env[ENV_KEY] = secret;

  const result = toHex(jwtSecret());

  assert.ok(result === secret);
  assert.equal(Buffer.from(result, 'hex').length, 32);
});

test('throws when the secret is missing', { concurrency: false }, () => {
  assertRejects(undefined, 'missing configuration');
});

test('throws when the secret is too short', { concurrency: false }, () => {
  const candidates = [
    randomBytes(0).toString('hex'),
    randomBytes(8).toString('hex'),
    randomBytes(12).toString('hex'),
    randomBytes(16).toString('base64url'),
  ];

  for (const value of candidates) {
    assertRejects(value, `a ${value.length}-character secret`);
  }
});

'use strict';

const crypto = require('node:crypto');

function createOAuthState() {
  return crypto.randomBytes(32).toString('base64url');
}

function isValidOAuthState(expected, actual) {
  if (typeof expected !== 'string' || typeof actual !== 'string') return false;
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(actual);
  return expectedBuffer.length === actualBuffer.length &&
    crypto.timingSafeEqual(expectedBuffer, actualBuffer);
}

module.exports = { createOAuthState, isValidOAuthState };

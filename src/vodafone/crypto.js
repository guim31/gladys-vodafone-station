// -----------------------------------------------------------------------------
// The password proofs of the two web interfaces, as the aiovodafone library
// (Apache-2.0, Simone Chemelli and contributors) computes them. Only
// node:crypto. test/crypto.test.js checks them against values computed with
// Python's hmac/hashlib, the functions aiovodafone uses.
// -----------------------------------------------------------------------------

import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';

const latin1 = (text) => Buffer.from(String(text), 'latin1');

/**
 * Sercomm firmwares that publish an `encryption_key` (data/user_lang.json):
 * HMAC-SHA256 keyed by the box key over the hex HMAC-SHA256 of the value
 * keyed by "$1$SERCOMM$". Used for the password, and for the user name on
 * the first try.
 */
export function sercommHash(value, encryptionKey) {
  const first = createHmac('sha256', latin1('$1$SERCOMM$')).update(latin1(value)).digest('hex');
  return createHmac('sha256', latin1(encryptionKey)).update(latin1(first)).digest('hex');
}

/** Older Sercomm firmwares (no encryption key): SHA-256 of password + challenge. */
export function sercommChallengeHash(password, challenge) {
  return createHash('sha256')
    .update(Buffer.from(`${password}${challenge}`, 'utf8'))
    .digest('hex');
}

/**
 * Technicolor: PBKDF2-HMAC-SHA256 (1000 rounds, 32 bytes) of the password
 * with the `salt` of the login answer, its first 32 hex characters derived
 * again with `saltwebui`, first 32 hex characters.
 */
export function technicolorHash(password, salt, saltWebUi) {
  const derive = (value, saltValue) =>
    pbkdf2Sync(Buffer.from(value, 'utf8'), Buffer.from(saltValue, 'utf8'), 1000, 32, 'sha256')
      .toString('hex')
      .slice(0, 32);
  return derive(derive(password, salt), saltWebUi);
}

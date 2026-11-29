import { createHash, randomBytes, randomInt } from 'node:crypto';
import { uuidv7 } from 'uuidv7';
import type { Clock } from '../application/ports/clock.js';
import type { IdGenerator } from '../application/ports/id-generator.js';
import type { SecretTokens } from '../application/ports/secret-tokens.js';

export const systemClock: Clock = { now: () => new Date() };

export const uuidV7Generator: IdGenerator = { newId: () => uuidv7() };

/** Crockford base32: no I, L, O or U, so codes survive being read aloud or handwritten. */
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 8; // 40 bits

export const cryptoSecretTokens: SecretTokens = {
  newToken: () => randomBytes(32).toString('base64url'),
  newCode: () => {
    const chars = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(32)]);
    return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
  },
  normalizeCode: (input) => {
    const code = input.toUpperCase().replaceAll('-', '');
    if (code.length !== CODE_LENGTH) return null;
    return [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
  },
  hash: (secret) => createHash('sha256').update(secret, 'utf8').digest('hex'),
};

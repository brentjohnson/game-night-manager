import { NotFoundError } from '../errors.js';
import type { SecretTokens } from '../ports/secret-tokens.js';

export const joinLinkNotFound = () =>
  new NotFoundError('JOIN_LINK_NOT_FOUND', 'That join link or code does not exist.');

/** A secret from the URL may be a full token or a typed short code; hash whichever it is. */
export function hashSecret(tokens: SecretTokens, secret: string): string {
  return tokens.hash(tokens.normalizeCode(secret) ?? secret);
}

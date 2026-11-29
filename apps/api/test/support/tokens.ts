import { SignJWT } from 'jose';
import { TEST_AUDIENCE, TEST_ISSUER } from '../../src/infrastructure/auth/token-verifier.js';

export const TEST_SECRET = 'test-secret-that-is-at-least-32-characters-long';
export const CLAIM_NS = 'https://gamenight/';

/** Mint a token from the local test issuer, shaped like an Auth0 access token with our claims. */
export async function mintToken(
  sub: string,
  claims: { email?: string; emailVerified?: boolean; name?: string } = {},
  opts: { expiresIn?: string; secret?: string } = {},
): Promise<string> {
  return new SignJWT({
    [`${CLAIM_NS}email`]: claims.email,
    [`${CLAIM_NS}email_verified`]: claims.emailVerified ?? true,
    [`${CLAIM_NS}name`]: claims.name,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(sub)
    .setIssuer(TEST_ISSUER)
    .setAudience(TEST_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(opts.expiresIn ?? '5m')
    .sign(new TextEncoder().encode(opts.secret ?? TEST_SECRET));
}

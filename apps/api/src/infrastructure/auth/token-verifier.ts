import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify, type JWTPayload } from 'jose';
import type { AuthIdentity, VerifyAccessToken } from '../../application/auth.js';
import { UnauthorizedError } from '../../application/errors.js';

export const TEST_ISSUER = 'gnm-test';
export const TEST_AUDIENCE = 'gnm-test-api';

export interface TokenVerifierOptions {
  auth0Domain?: string;
  audience?: string;
  /** Prefix of custom claims added by the Auth0 post-login Action. */
  claimNamespace: string;
  /** When set, HS256 tokens from the local test issuer are also accepted. */
  testSecret?: string;
}

function toIdentity(payload: JWTPayload, ns: string): AuthIdentity {
  if (!payload.sub) throw new UnauthorizedError('Access token has no subject.');
  const str = (key: string): string | null => {
    const v = payload[`${ns}${key}`] ?? payload[key];
    return typeof v === 'string' && v.length > 0 ? v : null;
  };
  return {
    subject: payload.sub,
    email: str('email'),
    emailVerified: (payload[`${ns}email_verified`] ?? payload.email_verified) === true,
    name: str('name'),
    picture: str('picture'),
  };
}

/**
 * Verifies Auth0 access tokens (RS256, keys fetched and cached from the tenant's JWKS) and,
 * optionally, local test tokens. Returns the caller's identity or throws UnauthorizedError.
 */
export function createTokenVerifier(opts: TokenVerifierOptions): VerifyAccessToken {
  const auth0 =
    opts.auth0Domain && opts.audience
      ? {
          jwks: createRemoteJWKSet(new URL(`https://${opts.auth0Domain}/.well-known/jwks.json`)),
          issuer: `https://${opts.auth0Domain}/`,
          audience: opts.audience,
        }
      : null;
  const testKey = opts.testSecret ? new TextEncoder().encode(opts.testSecret) : null;

  return async (token) => {
    try {
      const { alg } = decodeProtectedHeader(token);
      if (alg === 'HS256' && testKey) {
        const { payload } = await jwtVerify(token, testKey, {
          issuer: TEST_ISSUER,
          audience: TEST_AUDIENCE,
          algorithms: ['HS256'],
        });
        return toIdentity(payload, opts.claimNamespace);
      }
      if (!auth0) throw new UnauthorizedError('Auth0 is not configured.');
      const { payload } = await jwtVerify(token, auth0.jwks, {
        issuer: auth0.issuer,
        audience: auth0.audience,
        algorithms: ['RS256'],
      });
      return toIdentity(payload, opts.claimNamespace);
    } catch (err) {
      if (err instanceof UnauthorizedError) throw err;
      throw new UnauthorizedError('Access token is invalid or expired.');
    }
  };
}

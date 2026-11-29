import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().int().positive().default(3000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    DATABASE_URL: z.string().min(1),
    /** Auth0 tenant domain, e.g. `game-night.us.auth0.com`. */
    AUTH0_DOMAIN: z.string().min(1).optional(),
    /** The API identifier configured in Auth0 (the `aud` claim). */
    AUTH0_AUDIENCE: z.string().min(1).optional(),
    /** Prefix of the custom claims added by the Auth0 post-login Action. */
    AUTH_CLAIM_NAMESPACE: z.string().default('https://gamenight/'),
    /**
     * Enables a local HS256 test issuer so e2e tests and local tooling can mint tokens.
     * Never allowed in production.
     */
    AUTH_TEST_SECRET: z.string().min(32).optional(),
    /** Requests per user per minute across the API. */
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
    /** Requests per user per minute to join links/codes and user lookup (guessable values). */
    RATE_LIMIT_LOOKUPS_PER_MINUTE: z.coerce.number().int().positive().default(10),
    /** BoardGameGeek registered-app token. Without it, game search is local only. */
    BGG_API_TOKEN: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
    /** XML API2 root; point it at `pnpm bgg:fake` in development. */
    BGG_BASE_URL: z
      .url()
      .default('https://boardgamegeek.com/xmlapi2')
      .transform((url) => url.replace(/\/+$/, '')),
    /** Minimum gap between BoardGameGeek requests, process-wide. */
    BGG_MIN_INTERVAL_MS: z.coerce.number().int().min(0).default(2500),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.AUTH_TEST_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_TEST_SECRET'],
        message: 'AUTH_TEST_SECRET must not be set in production.',
      });
    }
    if (!env.AUTH_TEST_SECRET && (!env.AUTH0_DOMAIN || !env.AUTH0_AUDIENCE)) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH0_DOMAIN'],
        message:
          'AUTH0_DOMAIN and AUTH0_AUDIENCE are required (or AUTH_TEST_SECRET outside production).',
      });
    }
  });

export type Config = z.infer<typeof schema>;

/** Validate environment variables at startup and fail fast with a readable message. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid configuration:\n${details}`);
  }
  return result.data;
}

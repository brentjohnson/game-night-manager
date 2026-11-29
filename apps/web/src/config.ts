export interface WebConfig {
  auth0Domain: string;
  auth0ClientId: string;
  auth0Audience: string;
  apiBaseUrl: string;
}

/** Build-time config from VITE_* variables. Returns the names of any that are missing. */
export function readConfig(
  env: ImportMetaEnv = import.meta.env,
): WebConfig | { missing: string[] } {
  const values = {
    VITE_AUTH0_DOMAIN: env.VITE_AUTH0_DOMAIN,
    VITE_AUTH0_CLIENT_ID: env.VITE_AUTH0_CLIENT_ID,
    VITE_AUTH0_AUDIENCE: env.VITE_AUTH0_AUDIENCE,
  };
  const missing = Object.entries(values)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length > 0) return { missing };
  return {
    auth0Domain: values.VITE_AUTH0_DOMAIN!,
    auth0ClientId: values.VITE_AUTH0_CLIENT_ID!,
    auth0Audience: values.VITE_AUTH0_AUDIENCE!,
    apiBaseUrl: env.VITE_API_BASE_URL || '/api/v1',
  };
}

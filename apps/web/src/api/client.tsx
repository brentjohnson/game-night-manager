import { useAuth0 } from '@auth0/auth0-react';
import { createApiClient, type ApiClient } from '@gnm/api-client';
import { createContext, useContext, useMemo, type ReactNode } from 'react';

const ApiContext = createContext<ApiClient | null>(null);

/** Provides one typed API client that attaches a fresh Auth0 access token to each request. */
export function ApiProvider({ baseUrl, children }: { baseUrl: string; children: ReactNode }) {
  const { getAccessTokenSilently } = useAuth0();
  const client = useMemo(
    () =>
      createApiClient({
        baseUrl,
        getAccessToken: async () => {
          const token = await getAccessTokenSilently();
          if (!token) throw new Error('No access token; please sign in again.');
          return token;
        },
      }),
    [baseUrl, getAccessTokenSilently],
  );
  return <ApiContext.Provider value={client}>{children}</ApiContext.Provider>;
}

export function useApi(): ApiClient {
  const client = useContext(ApiContext);
  if (!client) throw new Error('useApi must be used inside <ApiProvider>.');
  return client;
}

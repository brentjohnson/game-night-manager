import { Auth0Provider, type AppState } from '@auth0/auth0-react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, useNavigate } from 'react-router';
import { ApiProvider } from './api/client';
import { App } from './App';
import { readConfig, type WebConfig } from './config';
import { ConfigError } from './pages/ConfigError';
import './styles.css';

const config = readConfig();
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
});

/** Auth0 inside the router, so the post-login redirect can return to the page they opened. */
function AuthProvider({ config, children }: { config: WebConfig; children: ReactNode }) {
  const navigate = useNavigate();
  return (
    <Auth0Provider
      domain={config.auth0Domain}
      clientId={config.auth0ClientId}
      authorizationParams={{
        audience: config.auth0Audience,
        redirect_uri: window.location.origin,
      }}
      useRefreshTokens
      cacheLocation="localstorage"
      onRedirectCallback={(appState?: AppState) =>
        navigate(appState?.returnTo ?? '/', { replace: true })
      }
    >
      {children}
    </Auth0Provider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {'missing' in config ? (
      <ConfigError missing={config.missing} />
    ) : (
      <BrowserRouter>
        <AuthProvider config={config}>
          <QueryClientProvider client={queryClient}>
            <ApiProvider baseUrl={config.apiBaseUrl}>
              <App />
            </ApiProvider>
          </QueryClientProvider>
        </AuthProvider>
      </BrowserRouter>
    )}
  </StrictMode>,
);

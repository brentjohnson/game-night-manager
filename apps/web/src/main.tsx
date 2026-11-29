import { Auth0Provider } from '@auth0/auth0-react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { ApiProvider } from './api/client';
import { App } from './App';
import { readConfig } from './config';
import { ConfigError } from './pages/ConfigError';
import './styles.css';

const config = readConfig();
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {'missing' in config ? (
      <ConfigError missing={config.missing} />
    ) : (
      <Auth0Provider
        domain={config.auth0Domain}
        clientId={config.auth0ClientId}
        authorizationParams={{
          audience: config.auth0Audience,
          redirect_uri: window.location.origin,
        }}
        useRefreshTokens
        cacheLocation="localstorage"
      >
        <QueryClientProvider client={queryClient}>
          <ApiProvider baseUrl={config.apiBaseUrl}>
            <BrowserRouter>
              <App />
            </BrowserRouter>
          </ApiProvider>
        </QueryClientProvider>
      </Auth0Provider>
    )}
  </StrictMode>,
);

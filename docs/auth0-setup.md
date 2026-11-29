# Auth0 Setup

One-time setup of a free Auth0 tenant for Game Night Manager. Create one tenant (or at least one
Application + API pair) for **development** and another for **production**.

## 1. Create the API

**Applications → APIs → Create API**

| Field | Value |
|---|---|
| Name | Game Night API |
| Identifier | `https://gamenight.example.com/api` (any URI; it never gets called. This is the `audience`.) |
| Signing algorithm | RS256 |

Under **Settings**, enable **Allow Offline Access** (refresh tokens for the SPA).

## 2. Create the SPA application

**Applications → Applications → Create Application → Single Page Web Applications**

| Setting | Development | Production |
|---|---|---|
| Allowed Callback URLs | `http://localhost:5173` | `https://your.domain` |
| Allowed Logout URLs | `http://localhost:5173` | `https://your.domain` |
| Allowed Web Origins | `http://localhost:5173` | `https://your.domain` |

Under **Advanced → Grant Types**, make sure **Authorization Code** and **Refresh Token** are on.
Under **Refresh Token Rotation**, enable rotation.

Note the **Domain** and **Client ID**.

## 3. Connections

- **Database** → `Username-Password-Authentication`: enable it. Under its settings, turn on email
  verification. Password reset emails are built in.
- **Social**: enable whichever you like (Google, Apple, Microsoft, GitHub, Discord...). The dev keys
  Auth0 provides work for testing; production needs your own provider credentials.

## 4. Post-login Action: add profile claims to the access token

The API only receives the **access token**, which by default carries just `sub`. This Action adds
the claims the API uses to provision a user.

**Actions → Library → Create Action → Build from scratch**, trigger **Login / Post Login**:

```js
/**
 * Adds namespaced profile claims to the access token for the Game Night API.
 * The namespace must match AUTH_CLAIM_NAMESPACE in the API config (default below).
 */
exports.onExecutePostLogin = async (event, api) => {
  const ns = 'https://gamenight/';
  api.accessToken.setCustomClaim(`${ns}email`, event.user.email);
  api.accessToken.setCustomClaim(`${ns}email_verified`, event.user.email_verified);
  api.accessToken.setCustomClaim(`${ns}name`, event.user.name || event.user.nickname);
  api.accessToken.setCustomClaim(`${ns}picture`, event.user.picture);
};
```

**Deploy** it, then add it to the **Login** flow (Actions → Flows → Login, drag it in, Apply).

> **Account linking (later):** someone who signs in with Google and later with email/password gets
> two Auth0 identities. The API already supports several identities per user (`user_identities`),
> and an Auth0 account-linking Action can merge them by verified email. It is not needed for Phase 0.

## 5. Configure the app

| Where | Variable | Value |
|---|---|---|
| `.env` (API, dev) | `AUTH0_DOMAIN` | e.g. `game-night-dev.us.auth0.com` |
| `.env` (API, dev) | `AUTH0_AUDIENCE` | the API identifier from step 1 |
| `apps/web/.env.local` | `VITE_AUTH0_DOMAIN`, `VITE_AUTH0_CLIENT_ID`, `VITE_AUTH0_AUDIENCE` | from steps 1–2 |
| `deploy/.env` (prod) | `AUTH0_DOMAIN`, `AUTH0_AUDIENCE`, `AUTH0_CLIENT_ID` | production tenant values |
| GitHub → Settings → Variables | `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_AUDIENCE` | baked into the web image by CI |

All of these values are public (they ship in the browser bundle). There are no Auth0 secrets in this
setup: the SPA uses Authorization Code + PKCE, and the API only verifies tokens against the tenant's
public JWKS.

## 6. Check it

1. `pnpm dev`, open http://localhost:5173, sign in.
2. You land on "Set up your player card". Choose a username.
3. You see "Evening, …". Your user is in the `users` table with a row in `user_identities`.

If the API answers 401, decode the access token at jwt.io and check that `aud` equals
`AUTH0_AUDIENCE` and `iss` is `https://<AUTH0_DOMAIN>/`.

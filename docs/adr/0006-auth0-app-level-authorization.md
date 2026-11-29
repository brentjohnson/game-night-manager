# 0006. Auth0 for authentication, app-level authorization

- **Status:** Accepted
- **Date:** 2026-11-28

## Context

We need social logins and email/password with reset, free at a few dozen users, without storing
passwords ourselves.

## Decision

Auth0 handles sign-in (Universal Login, Authorization Code + PKCE for the SPA). The API verifies RS256
access tokens with `jose` against the tenant's JWKS and checks `iss`, `aud` and `exp`. A post-login
Action adds namespaced profile claims to the access token (`docs/auth0-setup.md`).

On the first authenticated request, `ResolveActor` creates a local user. A `user_identities` table
maps one or more provider subjects to a user, so account linking needs no schema change.

Authorization (who may do what) is decided in the application layer from group membership, not with
Auth0 RBAC.

For automated tests, `AUTH_TEST_SECRET` enables a local HS256 test issuer. Config validation refuses
to start with it set when `NODE_ENV=production`.

## Consequences

Switching to another OIDC provider means changing the verifier configuration and claim mapping only.

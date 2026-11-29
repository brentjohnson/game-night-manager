# 0009. In-app notifications with a transactional outbox

- **Status:** Accepted (implementation in Phase 1)
- **Date:** 2026-11-28

## Context

Notifications are in-app only for now, but email and push are likely later.

## Decision

Use cases emit domain events. A notification policy writes in-app notification rows and an outbox row
in the same transaction as the state change. A worker dispatcher will fan outbox rows out to future
channels (email, push).

## Consequences

Adding email later means adding a channel and preferences, with no use case changes.

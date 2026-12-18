# Shared engineering prompt library

## Repository orientation

Read `AGENTS.md`, `STATE.md`, `DECISIONS.md`, and `INTEGRATIONS.md`; inspect Git status, branch, HEAD, and the relevant implementation before proposing changes. Report observed behavior separately from intended behavior.

## Feature implementation

Implement the smallest complete feature that fits existing architecture. Enforce authorization in trusted backend/database code, validate inputs, keep secrets server-side, add behavior-focused tests when requested, and record what was actually verified.

## Integration verification

Identify the provider and required permission, perform a non-destructive real read/health check, record the exact evidence and time, and distinguish missing credentials, unauthenticated tools, mocked checks, and live provider verification. Never display secrets.

## Production change review

Prepare and review migrations or deployment artifacts first. Do not apply a production migration or publish a production deployment until the user explicitly approves the concrete change.

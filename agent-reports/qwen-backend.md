# Qwen Backend/AI Implementation Report

## Repository state

- Branch: `feat/act-santa-phase1-hardening`
- Local HEAD: `719c3961ccb404499cda61e4fe86d05d7c2f4035` (matches remote; STATE.md/INTEGRATIONS.md/pgTAP work was committed by another process during this session)
- Remote `main`: `bbcb4d935c61d1834b23f224fdbf5731818dbb1e`; no PR exists
- My changes below are uncommitted. `.vscode/` preserved.

## Files changed

1. `netlify/functions/ai-assistant.js` — added OpenRouter adapter alongside OpenAI and Gemini:
   - Provider selection now accepts `openrouter`; key resolved from `OPENROUTER_API_KEY` server-side only.
   - Uses the documented `POST https://openrouter.ai/api/v1/chat/completions` endpoint with `Authorization: Bearer <key>` ([OpenRouter quickstart](https://openrouter.ai/docs/quickstart)).
   - `HTTP-Referer` is set only from a validated `URL` env origin; `X-Title: ACT Santa`.
   - Response parsing normalizes `choices[0].message.content` and `usage.prompt_tokens`/`usage.completion_tokens`; the provider-reported `model` field is recorded in usage records instead of the configured ID, so no silent model substitution goes unrecorded.
   - Existing timeout (AbortController), quota (`consume_act_ai_quota`), fallback, retryable-only-on-5xx, usage-signing, and privacy behavior apply unchanged. 402 (insufficient credits) maps to a safe 502 with no paid retry.
2. `netlify/functions/ai-models.js` — authenticated OpenRouter model discovery via `GET https://openrouter.ai/api/v1/models`, normalized to `{id, name, contextLength, pricing}`. No model IDs are hardcoded; the configured model remains an env value.
3. `scripts/ai-integration-test.js` — added mocked OpenRouter tests: request shape (system/user messages, model, max_tokens), Bearer header, provider-reported model in usage record, token accounting, secret never appears in the response, and 402 credit-failure → safe 502 + `provider_error` usage record.
4. `scripts/ai-models-test.js` — added mocked OpenRouter discovery test: exact endpoint, Bearer header, normalized output, invalid entries filtered, key never leaked; missing key → 503.
5. `.env.example` — added `OPENROUTER_API_KEY=` with a note that it is Netlify-only and the model ID must be verified against the models endpoint.

## No frontend, CI, OpenAPI, package.json, or migration files were changed.

## Tests executed (this session)

- `node --check netlify/functions/ai-assistant.js` — PASS
- `node --check netlify/functions/ai-models.js` — PASS
- `node scripts/ai-integration-test.js` — PASS (mocked)
- `node scripts/ai-models-test.js` — PASS (mocked)
- `npm test` — PASS (full suite; mocked tests only)
- `npm run build` — PASS
- `npm run validate:openapi` — PASS
- `git diff --check` — PASS
- `npm run test:db` — BLOCKED: Supabase CLI and Docker are unavailable locally (runner correctly exits with status 2 and a BLOCKED message)
- `npm run validate:migrations` — PASS

All OpenRouter tests are MOCKED. No live OpenRouter request was made: `OPENROUTER_API_KEY` is not available, so live connectivity and account model availability remain UNVERIFIED. Do not set `ACT_AI_PROVIDER=openrouter` or any model ID until a real server-side provider request succeeds.

## Migration blocker (Priority 1) — analysis, NOT fixed

Known CI failure (run `50811769126`, exact HEAD `57d1ec3`): during `supabase db reset --local`, `20261217_003_act_santa_features.sql` fails with `duplicate key value violates unique constraint "schema_migrations_pkey"` — `Key (version)=(20261217) already exists`.

- Migrations `002`, `003`, `004`, `005` all share the `20261217` date prefix.
- The Supabase CLI derives `schema_migrations.version` from the leading numeric prefix; with `^2` CLI resolution in CI this is date-only, so same-date files collide.
- I did NOT rename any migration: the remote Supabase migration history for project `egzjctpfrwxoaapggglc` could not be inspected (no Supabase CLI/credentials; dashboard requires sign-in), and renaming an already-applied migration would desynchronize `schema_migrations`.

### What must be verified before any fix (user/Copilot action)

1. Read-only check of applied versions: `supabase migration list --project-ref egzjctpfrwxoaapggglc` or the dashboard's Migration history page.
2. If only the LOCAL CI stack fails (remote history intact and applied cleanly via dashboard/CLI where versions are recorded differently), the safe fix is pinning a specific Supabase CLI version whose version-key behavior matches the applied history — a `.github/workflows/ci.yml` and `scripts/test-db.js` change owned by Copilot.
3. If remote history is empty or also uses date-only keys with a collision, renaming same-date files (e.g. `20261217_003` → unique date-sequences) is safe ONLY when confirmed the remote has not applied them; otherwise the fix is a new migration plus a documented repair of the local `schema_migrations` in CI only (never remote).
4. `scripts/validate-migrations.js` should gain an assertion for unique migration version keys under the pinned CLI's derivation rule, once that rule is confirmed.

## Known defects / remaining work for Copilot

- CI `db reset` fails until the migration version-key strategy above is resolved (workflow + runner are Copilot-owned).
- OpenRouter live verification BLOCKED on `OPENROUTER_API_KEY` (Netlify env) — enter it in the Netlify dashboard, then run a real model-list and one chat request via the existing functions.
- `ACT_AI_MODEL` remains unset by design for all providers until account access is verified.
- PR creation still requires an authenticated GitHub PR-write path.

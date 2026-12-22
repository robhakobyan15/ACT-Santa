# QWEN FINAL REPORT — ACT Santa 5.0

## Repository state

- Branch: `feat/act-santa-phase1-hardening`
- Starting HEAD: `9ef57da` ("WIP: save ACT Santa state before Qwen phase")
- Local commits made: `0e01a7a`, `a5e8755`, `e4ed208`, plus the Phase G/H commit below
- Remote `main`: `bbcb4d9`. No push, merge, force, reset, clean, rebase or deploy was performed.
- Remote hosted Supabase project: untouched. No production migration was applied.

## Result table

| Item | Status | Evidence command |
|---|---|---|
| Phase A baseline repair | PASS | `npm test`, `npm run validate:migrations` |
| Migration version-key validation | PASS (static) | `npm run validate:migrations` (12 files) |
| Lexical DB runner mode | IMPLEMENTED | `node tests/backend/test-db-runner.test.js` |
| Phase C security migration | IMPLEMENTED | `npm run validate:migrations` |
| Phase C pgTAP suite | NOT RUN | label "LOCAL DB TEST — NOT RUN" |
| Secret Santa RPC contract | PASS (contract only) | `node tests/frontend/registration.test.js` |
| Secret Santa live journey | BLOCKED | no database available |
| ACT AI OpenRouter adapter | IMPLEMENTED | `node scripts/ai-integration-test.js` (MOCKED) |
| ACT AI fallback provider | IMPLEMENTED | `node scripts/ai-integration-test.js` (MOCKED) |
| Model verification script | PASS (BLOCKED path) | `ACT_AI_PROVIDER=openrouter node scripts/list-openrouter-models.js` |
| AI provider live connectivity | BLOCKED | no `OPENROUTER_API_KEY` / provider keys |
| Frontend audit (no change) | PASS | `grep` counts + secret scan |
| Frontend secret scan | PASS | grep of `index.html`, `dist/index.html` |
| CI database job | IMPLEMENTED | YAML check; job has not executed |
| `npm run build` | PASS | executed |
| `npm test` | PASS | executed (mocked/static suites) |
| `npm run validate:openapi` | PASS | executed |
| `npm run test:db` | BLOCKED | no Docker or Supabase CLI on this Mac |
| `git diff --check` | PASS | executed |

## Defects fixed

1. **Broken baseline.** HEAD `9ef57da` renamed migrations to 14-digit filenames but left old names in `scripts/test.js`, `scripts/validate-migrations.js` and `tests/backend/test-db-runner.test.js`, so `npm test` and `npm run validate:migrations` failed. References repaired.
2. **Duplicate migration versions (CI #23).** `validate-migrations.js` now requires a full 14-digit prefix, rejects duplicate versions, and rejects lexical order that disagrees with numeric order — the root cause of `schema_migrations_pkey` collisions.
3. **Runner rigidity.** `test-db.js` gained `ACT_DB_APPLY_MODE=lexical`, which applies migrations in filename order via `psql` against a local Supabase container, bypassing `schema_migrations`. It refuses without Docker, never accepts an external database URL, and never touches the hosted project.
4. **SECURITY DEFINER search_path.** All 18 functions now pin `search_path = public, pg_temp`.
5. **AI usage/quota entry points.** Legacy `record_act_ai_usage(text,…)` and `consume_act_ai_quota(integer)` dropped so no caller-controlled path remains; usage recording is service-role-only with idempotent `request_id`; quota EXECUTE revoked from anon.
6. **Storage.** Bucket private, 5 MB cap, jpeg/png/webp allowlist, and an owner-scoped UPDATE policy added.
7. **AI fallback.** `ACT_AI_FALLBACK_PROVIDER` added; a fallback model stays in-provider unless explicitly configured, an unconfigured fallback returns 503 before any paid call, and usage records `answered_provider`.

## Known defects

- No migration in this repository has ever been executed against a real database. Every pgTAP file, including the 16 new security assertions, is unrun.
- All three AI providers are UNVERIFIED live; `ACT_AI_MODEL` is deliberately unset.
- No browser-level test tooling exists, so mobile/desktop rendering is unverified.
- Frontend Admin Center visibility was not re-audited beyond the secret scan and dialog/nav counts.

## Files needing a human decision before renaming

None — no migration was renamed here. Before any future rename, run read-only:
`select version, name from supabase_migrations.schema_migrations order by version;`

## Remaining for Copilot

Push and open the PR, then read the `database` CI job for that exact commit. Apply migrations only with explicit approval after the read-only history check. Add provider keys as Netlify secrets and set `ACT_AI_PROVIDER`/`ACT_AI_MODEL` only after the model script verifies the ID.

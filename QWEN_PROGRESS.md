# QWEN PROGRESS

## Phase A — INSPECT — PASS

- Branch `feat/act-santa-phase1-hardening`, HEAD `9ef57da` ("WIP: save ACT Santa state before Qwen phase").
- Migrations were ALREADY renamed to 14-digit prefixes in `9ef57da`, but code still referenced the old underscore names, so the baseline was BROKEN.
- Baseline before fix: `npm test` and `npm run validate:migrations` both FAILED (missing `supabase/migrations/20261216_001_act_santa.sql`).
- Fixed stale read-only filename references in `scripts/test.js`, `scripts/validate-migrations.js`, `tests/backend/test-db-runner.test.js`.
- After fix: `npm run validate:migrations` PASS, `npm test` PASS, `npm run build` PASS, `npm run validate:openapi` PASS.
- OpenRouter provider work from the previous session was already committed in `9ef57da` (`ai-assistant.js`, `ai-models.js`, tests, `.env.example`).
- Local tooling: Supabase CLI and Docker are BOTH unavailable → `npm run test:db` is BLOCKED on this Mac.

## Phase B — MIGRATION VERSION COLLISION — PASS (static checks only)

Files changed:
- `scripts/validate-migrations.js` — requires a full 14-digit prefix per migration, rejects duplicate versions, and rejects lexical order that disagrees with numeric order.
- `scripts/test-db.js` — added `ACT_DB_APPLY_MODE` with two values:
  - `supabase` (default, unchanged): isolated Supabase CLI stack, then `db reset`, then pgTAP.
  - `lexical`: applies migration files to an existing local `supabase_db_*` container in filename order via `psql -v ON_ERROR_STOP=1`, bypassing `schema_migrations.version`. Refuses without Docker or a local container. Never accepts an external database URL.
- `DECISIONS.md` — recorded both decisions.
- `tests/backend/test-db-runner.test.js` — unchanged behavior; still PASSes.

Commands and real results:
- `node --check scripts/test-db.js` — PASS
- `node --check scripts/validate-migrations.js` — PASS
- `node tests/backend/test-db-runner.test.js` — PASS
- `npm run validate:migrations` — PASS (11 files)
- `ACT_DB_APPLY_MODE=bogus node scripts/test-db.js` — exits 2 with BLOCKED message — PASS

NOT RUN: `npm run test:db` (BLOCKED — no Docker or Supabase CLI locally). The lexical mode has never executed against a real database.

What is left: Phase C security migration, Phase D journey verification, Phase E OpenRouter completion, Phase F frontend, Phase G CI, Phase H handoff.

## Phase C — SECURITY MIGRATION — IMPLEMENTED (not run live)

Files changed:
- `supabase/migrations/20261222120000_security_fixes.sql` (NEW, idempotent):
  - C4: all 18 SECURITY DEFINER functions now `set search_path = public, pg_temp`.
  - C1: dropped legacy `record_act_ai_usage(text,text,text,integer,integer)`; service-role-only recorder now accepts `openrouter` with token/provider/status bounds and request-id idempotency.
  - C2: dropped `consume_act_ai_quota(integer)` defensively; quota limit is a server-side constant; EXECUTE revoked from anon/PUBLIC.
  - C3: bucket private, `file_size_limit` 5 MB (5242880), MIME allowlist jpeg/png/webp; four owner-prefixed storage policies including a new UPDATE policy.
  - C5: column grants verified for `dress_submissions` (descriptive only), `event_registrations`, `profiles`, `audit_logs`, `user_roles`.
  - C6: assignment/exclusion writes revoked; giver-only + admin-only select policies reasserted.
- `supabase/tests/security_hardening.test.sql` (NEW, 16 assertions) — **LOCAL DB TEST — NOT RUN**.

Verification of the migration before commit (static only):
- Confirmed all 18 `alter function` signatures match real definitions in earlier migrations.
- Confirmed `personal_image_path`/`inspiration_image_path` exist (migration 20261221000009).
- Corrected the profile column-grant section after finding migration 002 already grants specific columns.
- Corrected the storage bucket column to quoted `"public"` and the reveal assertion to the real function body.

Commands and real results:
- `npm run validate:migrations` — PASS (12 files)
- `npm test` — PASS (mocked/static suites only)
- `git diff --check` — PASS

BLOCKED: migration has never been applied to any database. No Docker/Supabase CLI locally.

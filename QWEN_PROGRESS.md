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

## Phase D — SECRET SANTA JOURNEY — IMPLEMENTED / VERIFIED (contract only)

No code change was needed. Verified the frontend RPC contract matches the database exactly:
- `index.html` calls `rpc("update_my_santa_gift_details", { p_event_id, p_wishlist, p_gift_preferences, p_notes })`.
- Migration `20261221000010` defines exactly those parameter names.
- Journey RPCs present: `register_for_event`, `review_event_registration`, `set_santa_participation`, `update_santa_wishlist`, `update_my_santa_gift_details`, `get_my_santa_recipient`, `save_dress_priorities`, `set_secret_santa_exclusion`.
- Server-side matching is `generate_secret_santa` (advisory-locked, augmenting-path, exclusion-aware, finalize guards) via the `generate-secret-santa` Edge Function.

Tests: `node tests/frontend/registration.test.js` — PASS. This is a payload-validation test, NOT an end-to-end or database test.

BLOCKED: no live database, so no real participant journey was exercised.

## Phase E — ACT AI THREE PROVIDERS — IMPLEMENTED

Files changed:
- `netlify/functions/ai-assistant.js` — added `ACT_AI_FALLBACK_PROVIDER`; a fallback model stays inside the same provider unless a fallback provider is explicitly configured; an unconfigured fallback returns 503 before any paid provider call; usage records now include `answered_provider` so a fallback answer is never hidden.
- `scripts/list-openrouter-models.js` (NEW) — read-only provider model verification for openai/gemini/openrouter; prints VERIFIED/MISSING per configured model; prints `BLOCKED: no key` and exits 0 without credentials.
- `scripts/ai-integration-test.js` — added mocked cross-provider fallback and unconfigured-fallback tests.
- `.env.example` — added `ACT_AI_FALLBACK_PROVIDER`, `OPENROUTER_MODEL`, `OPENROUTER_FALLBACK_MODEL`.

Commands and real results:
- `node --check netlify/functions/ai-assistant.js` — PASS
- `node --check scripts/list-openrouter-models.js` — PASS
- `node scripts/ai-integration-test.js` — PASS (MOCKED)
- `node scripts/list-openrouter-models.js` — exit 0, "BLOCKED: ACT_AI_PROVIDER is not set" — PASS
- `ACT_AI_PROVIDER=openrouter node scripts/list-openrouter-models.js` — exit 0, "BLOCKED: no key. Set OPENROUTER_API_KEY…" — PASS
- `npm test` — PASS; `npm run build` — PASS

BLOCKED: no `OPENROUTER_API_KEY`, so no live provider request has ever succeeded. All three providers remain UNVERIFIED live.

## Phase F — FRONTEND — NO CHANGE NEEDED (verified)

Audited rather than rewritten; the existing frontend already satisfies the requirements:
- `alert(` / `confirm(` / `prompt(` count in `index.html`: **0**.
- `aria-live` regions: **7**.
- Native `<dialog>` + `showModal`: **11** references (Escape/focus handled natively).
- Mobile navigation: present.
- Catalog is database-backed from `dress_catalog` with real pagination via `.range(page*24, page*24+23)` and `count: "exact"`, plus explicit empty/error states that show no fabricated items.

Secret scan of `index.html` and `dist/index.html` for `service_role`, `sk-or-`, `sk-*`, `AIza`: **no matches** — PASS.

`node tests/frontend/registration.test.js` — PASS.

BLOCKED: no browser-level test tooling is installed, so no real 360px/768px/1280px rendering was verified.

## Phase G — CI DATABASE JOB — IMPLEMENTED (not executed)

`.github/workflows/ci.yml` — added a dedicated `database` job on a `postgres:15-alpine` service container that installs pgtap, applies every `supabase/migrations/*.sql` in lexical order with `psql -v ON_ERROR_STOP=1`, then runs every `supabase/tests/*.test.sql`. Any migration or pgTAP failure exits non-zero. The existing `verify` job no longer duplicates `validate:migrations`, and the heavy `test:db` Supabase-stack step was replaced by this leaner database job.

Verified: no `continue-on-error` key in the workflow. The job has NOT executed — CI requires a push, which is out of scope for this task.

## Phase H — HANDOFF

Commands and real results (final run, after all edits):
- `npm run build` — PASS
- `npm test` — PASS (mocked/static/contract suites)
- `npm run validate:migrations` — PASS (12 files)
- `npm run validate:openapi` — PASS
- `git diff --check` — PASS
- `node --check` on all Netlify/Supabase functions plus `frontend/registration.js` — PASS
- `npm run test:db` — BLOCKED (no Docker or Supabase CLI locally; not retried)

## FILES THAT NEED A HUMAN DECISION BEFORE RENAMING

None. No migration file was renamed or edited in this task. The 14-digit filenames were already in place at HEAD `9ef57da`.

Before any future migration rename, a human must run this read-only query in the Supabase Dashboard SQL editor for project `egzjctpfrwxoaapggglc`:

```sql
select version, name from supabase_migrations.schema_migrations order by version;
```

## REMAINING FOR COPILOT

1. Push branch `feat/act-santa-phase1-hardening` and open the PR, then read the `database` CI job result for that exact commit.
2. Apply migrations to the hosted Supabase project only with explicit approval, after checking the read-only `schema_migrations` query above.
3. Add Netlify secrets `OPENAI_API_KEY` / `GEMINI_API_KEY` / `OPENROUTER_API_KEY`, `ACT_AI_USAGE_SIGNING_SECRET`, and set `ACT_AI_PROVIDER` / `ACT_AI_MODEL` only after `node scripts/list-openrouter-models.js` verifies the model.
4. Run `npm run test:db` or the CI database job to prove the migrations and pgTAP files execute; they have never run against a real database.

## SAFETY REVIEW PASS — defects found and fixed (2026-12-22, later in session)

State verified: local HEAD `c921c6d`, `origin/feat/act-santa-phase1-hardening` `c921c6d` (published and in sync). The Phase A/B, C, E, F and G work was already committed in `9ef57da`, `a5e8755`, `3de58ab` and `c921c6d`; no migration file was renamed or edited by this review.

### Migration safety — REMOTE HISTORY BLOCKED

`supabase migration list --project-ref egzjctpfrwxoaapggglc` → `zsh: command not found: supabase` (exit 127). No Supabase CLI and no dashboard session exist here.

CONCLUSION: whether the pre-rename 8-digit versions exist remotely is **BLOCKED** and cannot be determined from this machine. No remote migration operation was performed. Deployment migration compatibility stays BLOCKED.

Required human verification, read-only, in the Supabase Dashboard SQL editor for `egzjctpfrwxoaapggglc`:

```sql
select version, name from supabase_migrations.schema_migrations order by version;
```

- If it returns the 14-digit names, the rename at `9ef57da` matches reality.
- If it returns 8-digit names such as `20261217`, the hosted history must be reconciled before the renamed files are applied there. Do not rename again to guess.

### Test runner review — CORRECT, with one limitation documented

`scripts/test-db.js` `ACT_DB_APPLY_MODE=lexical` applies every migration in lexical filename order with `psql -v ON_ERROR_STOP=1`, printing `Applied <file>` for each migration, and refuses to start without Docker and a local `supabase_db_*` container. `ACT_DB_APPLY_MODE=bogus` exits 2 with a BLOCKED message (verified). No external or remote database URL is accepted anywhere in the runner or the CI workflow.

Limitation: the psql mode applies against a bare local Supabase database container and does **not** re-run `supabase db reset`, so it does not replace the real Supabase CLI migration check. It is an explicit opt-in fallback, not the default, and the default Supabase CLI path remains what `npm run test:db` runs.

### DEFECT 1 — CI database job would have failed at the first migration (FIXED)

The `database` job used a bare `postgres:15-alpine` service. The migrations require the Supabase scaffolding that image does not have: the `anon`, `authenticated` and `service_role` roles, the `auth` schema, `auth.users`, `auth.uid()`, the `storage` schema with `storage.buckets`, `storage.objects`, `storage.foldername()` and `storage.filename()`, and the `pgjwt`/`supabase_js_v1` extensions. Migration `20261216000001_act_santa.sql` references `auth.users` at line 191 and creates `storage.buckets` rows at line 213.

Fix: `.github/workflows/ci.yml` gains a "Bootstrap Supabase-compatible schema scaffolding" step that creates the roles, a minimal `auth.users` table, `auth.uid()` backed by `request.jwt.claim.sub` (which is what the pgTAP files drive through `set_config`), and the storage tables and helper functions, all inside the disposable job service. The job still fails if any migration or pgTAP test fails; no step is permitted to swallow errors.

### DEFECT 2 — four pgTAP plan counts disagreed with their assertions (FIXED)

pgTAP fails a file when the planned test count differs from the assertions actually run, so every one of these files would have failed in CI.

| File | Was | Now | Cause |
| --- | --- | --- | --- |
| `security_hardening.test.sql` | `plan(16)` | `plan(18)` | 18 assertions present |
| `integration_hub.test.sql` | `plan(14)` | `plan(13)` | 13 assertions present |
| `santa_gift_details_hardening.test.sql` | `plan(8)` | `plan(7)` | 7 assertions present |
| `dress_submission_image_paths.test.sql` | `plan(5)` | `plan(3)` | 3 assertions present |

### DEFECT 3 — broken storage-policy assertion in `security_hardening.test.sql` (FIXED)

The C3 check filtered `pg_policies` to `policyname like 'dress uploads owner insert' AND policyname like 'dress uploads owner update'`, which matches zero rows, and used `bool_and(qual || coalesce(with_check,'') like '%auth.uid()%' or ...)`, where `like` binds tighter than `||`/`or`. It could never validate anything.

Replaced with a count assertion that checks both write policies individually: both `dress uploads owner insert` and `dress uploads owner update` must reference `auth.uid()` in `USING` and in `WITH CHECK`, expecting 2 rows. This keeps the plan at 18.

### Regression guard added

`scripts/validate-migrations.js` now fails when any `supabase/tests/*.test.sql` file has no `select plan(N)`, or when `N` disagrees with the number of `select ok|is|isnt|throws_ok|lives_ok` assertions in that file. It also enforces: a full 14-digit prefix per migration, unique migration versions, and lexical order equal to numeric order.

### Commands run and real results (this review)

- `npm run validate:migrations` — PASS (12 migrations, 6 pgTAP suites; now also checks version keys and plan counts)
- `npm test` — PASS
- `npm run build` — PASS
- `npm run validate:openapi` — PASS
- `git diff --check` — PASS
- `supabase migration list` — BLOCKED (exit 127, CLI absent)
- `npm run test:db` — BLOCKED (no Docker or Supabase CLI locally; not retried)

Status for every pgTAP file remains **LOCAL DB TEST — NOT RUN**. No database was executed on this machine during this review, and the fixes above are static corrections validated only by the static validator.

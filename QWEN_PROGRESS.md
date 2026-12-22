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

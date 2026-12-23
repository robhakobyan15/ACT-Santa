# ACT Santa project context

ACT Santa is the first ACT OS application and currently lives in this repository as a static HTML application with Supabase Auth/Postgres/Storage integration points and a Netlify AI function. The project is not yet a general-purpose ACT OS Core package.

## Verified checkout

- Repository: `robhakobyan15/ACT-Santa`
- Local branch: `fix/bbcb4d9-confirmed-defects`
- Local HEAD: `52c695744a998d3b3a1c7ef9dfed5c98b6697b1c`
- `origin` points to the repository above; GitHub reports the same development branch and `main` at `bbcb4d935c61d1834b23f224fdbf5731818dbb1e`.
- At the start of this session the working tree was clean.

## Existing structure

- `index.html`: event page, account controls, dress catalog, registration, Secret Santa, AI, launcher, and limited admin actions.
- `supabase/migrations/`: four committed migrations for schema, security, features, and registration privacy, plus uncommitted migrations `20261217_005_admin_management.sql` and `20261218_006_secret_santa_transaction_safety.sql` in the shared working tree. None of their live application status has been verified.
- `supabase/functions/generate-secret-santa/index.ts`: organizer-authorized matching endpoint.
- `netlify/functions/ai-assistant.js`: authenticated server-side OpenAI/Gemini proxy with quota and usage hooks.
- `scripts/`: build, source checks, and mocked provider/security checks.
- `.github/workflows/ci.yml`: build and test workflow.

The shared application manifest contract is in `act-os/application-manifest.schema.json`; its registry and limitations are recorded in `act-os/registry.json` and `INTEGRATIONS.md`.

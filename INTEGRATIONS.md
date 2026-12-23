# Integration status

Updated 2026-12-22. “Connected” means an actual authorized provider call succeeded; configuration presence or a mock is not proof.

Current release evidence: local/remote feature HEAD is `57d1ec3676312384ac16769ba139e571ac39dd6c`; remote `main` remains `bbcb4d935c61d1834b23f224fdbf5731818dbb1e`. No matching PR exists. Exact-HEAD CI run `50811769126` failed in local migration reset before pgTAP because version `20261217` was already recorded while applying `20261217_003_act_santa_features.sql`. Supabase project migration history is not verified: no Supabase MCP/CLI or credentials are available, and the dashboard requires sign-in. Migration renaming is blocked until applied versions are checked.

| Provider | Status | Authentication / permissions observed | Actual check | Remaining work |
| --- | --- | --- | --- | --- |
| GitHub publication | Partially connected | GitHub MCP read access is authenticated; the feature branch is published. No PR-write integration is active. | Feature HEAD `57d1ec3676312384ac16769ba139e571ac39dd6c`; `main` remains `bbcb4d935c61d1834b23f224fdbf5731818dbb1e`; no matching PR. Exact-HEAD CI run `50811769126` failed before pgTAP. | Resolve the migration failure, pass required checks, and obtain an authorized PR-write path plus required review. |
| Supabase | Adapter implemented; live verification unavailable | Netlify forwards the organizer's ACT ID JWT and public anon key to `record-integration-check`. The Edge Function independently checks the session and organizer/admin role, derives actor identity, and uses the service-role key from Supabase Edge secrets only. | Mocked auth/role, payload, actor attribution, timeout, and provider-check tests passed. No live project request, schema, migration, auth-provider, Storage, or RLS state was verified. See official [Auth user](https://supabase.com/docs/reference/javascript/auth-getuser) and [RPC](https://supabase.com/docs/reference/javascript/rpc) contracts. | Validate migration `007` on an isolated database and deploy the Edge Function only after authorized review; then run an authorized live check. |
| Netlify | Adapter implemented; not configured or connected | Backend-only `NETLIFY_AUTH_TOKEN` and explicitly identified `NETLIFY_SITE_ID`. | Mocked `GET /api/v1/sites/{site_id}` and `GET /api/v1/sites/{site_id}/deploys?per_page=5` passed; no live request. See [Netlify API docs](https://docs.netlify.com/api-and-cli-guides/api-guides/get-started-with-api/). | Owner must confirm site ID/domain. Deploy list/state read is implemented; build logs/results, preview triggering, and environment-variable metadata are not. |
| OpenAI | AI adapter implemented; not configured or live-verified | Backend-only `OPENAI_API_KEY`; model list and Responses API requests are server-side. | Mocked inference, authenticated model listing, quota and error tests passed; no provider request. See [model list](https://developers.openai.com/api/reference/resources/models/methods/list). | Configure key and test model discovery plus an authorized request; account-specific model availability is unknown. |
| Google Gemini | AI adapter implemented; not configured or live-verified | Backend-only `GEMINI_API_KEY`; model discovery filters for `generateContent`. | Mocked inference and model-list tests passed; no provider request. See [models API](https://ai.google.dev/api/models). | Configure key and verify account model access plus a minimal request. |
| GitHub API adapter | Read-only administration adapter implemented; not configured or live-verified | Backend-only `GITHUB_TOKEN` plus fixed `GITHUB_REPOSITORY`; intended for a repository-restricted GitHub App installation token. | Mocked repository, default branch/commit status, PR list, Actions runs, and deployment metadata endpoints passed; no live token request. This adapter has no write action. See [repository](https://docs.github.com/en/rest/repos/repos#get-a-repository), [PR](https://docs.github.com/en/rest/pulls/pulls), and [workflow runs](https://docs.github.com/en/rest/actions/workflow-runs) endpoints. | Install/configure a least-privilege GitHub App and test actual permissions. Per-job logs, releases, and richer deployment status are not implemented. |
| ACT Portal | External link only; API unavailable | Public URL `https://portal.actcollege.am/`. | Previously observed HTTP 200; no API or SSO permission. Integration Hub disables API checks. | Owner-authorized API/SSO documentation and permission grant required before an adapter is possible. |
| ACT College | External link only; API unavailable | Public URL `https://actcollege.am/`. | Previously observed redirect to `www.actcollege.am/en`, HTTP 200; no API or SSO permission. Integration Hub disables API checks. | Owner-authorized API/SSO documentation and permission grant required before an adapter is possible. |
| ACT Santa hosting | Runtime health adapter implemented; deployment unverified | Uses Netlify's read-only same-site `URL` runtime setting to call the local `/health` function ([runtime environment docs](https://docs.netlify.com/build/functions/environment-variables/)). | Mocked health response passed; no deployment health call or site identity check. The check only verifies the function runtime, not database/provider dependencies. | Configure/verify the real Netlify site and run the admin check on a preview. |
| ACT Esports | Disabled; identity and API unavailable | No owner-confirmed URL or authorized API. | No request made; adapter rejects testing while disabled. | Owner confirmation and official API documentation required. |

## Database runner status

- `npm run test:db` now requires Supabase CLI plus Docker and creates a random temporary local Supabase project.
- It does not accept `ACT_TEST_DATABASE_URL` or another external database target.
- Current environment: BLOCKED because Supabase CLI and Docker are unavailable.
- GitHub Actions has Supabase CLI setup and the disposable local database runner, but its latest run failed during migration reset; no pgTAP file ran successfully.
- Migration history read status: BLOCKED; no remote applied-version list was obtained. Do not infer that the remote history is empty or rename migration files until verified.

## ACT Santa 5.0 implementation status

- Current local and remote feature HEAD: `57d1ec3676312384ac16769ba139e571ac39dd6c`.
- Exact-HEAD GitHub Actions run `50811769126`: FAIL in migration reset before pgTAP.

- Frontend: responsive navigation, announcements, live status, registration loading/error handling, dress personal/inspiration image fields, pending submission editing and expanded admin surfaces are present in the working tree.
- Backend: migration 008 adds separate `personal_image_path` and `inspiration_image_path` columns and column-level authenticated update grants.
- Remaining runtime verification: migration 008 is unapplied; pgTAP is not run without an isolated PostgreSQL/Supabase runtime.
- Secret Santa, wishlist, event, announcement, catalog and admin operations remain subject to their existing Supabase RPC/RLS contracts and require live database verification.
- Migration 010 hardens legacy and combined gift-detail RPCs, fixes AI quota accounting to a server-controlled limit, routes AI usage through an Edge Function, and constrains the private dress bucket to JPG/PNG/WebP and 10 MB.
- `npm run test:db` is local-stack-only; `ACT_TEST_DATABASE_URL` is not accepted. Real PostgreSQL verification remains blocked until Supabase CLI/Docker are available and the duplicate migration version is resolved safely.

## Database artifact status

- Committed migrations `001` through `004` exist locally. Production history is unknown; they have not been applied or verified during this session.
- Committed migration `20261217_005_admin_management.sql` adds organizer read policies for profiles, Secret Santa participants, and assignments. It has not been applied or tested against a database. Review it and verify existing RLS behavior before any production application; production changes require explicit approval.
- Committed migration `20261218_006_secret_santa_transaction_safety.sql` serializes membership/exclusion/matching operations, rejects implicit overwrites, adds reset and finalization integrity checks, and revokes direct authenticated writes. The pgTAP regression file is present but could not be run without a PostgreSQL/Supabase runtime.
- New local migration `20261218_007_integration_hub.sql` clears misleading seeded “configured/verified” states, makes integration metadata admin-only and read-only to authenticated clients, marks Portal/College/Esports unavailable as APIs, adds admin-only check history, and restricts status writes to a backend service-role RPC that verifies the attributed actor remains an organizer/admin. SQL test `supabase/tests/integration_hub.test.sql` is present but has not been run against PostgreSQL.

## Local credential/tool availability

- Checked environment variable presence without reading or printing values in the previous phase: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `NETLIFY_AUTH_TOKEN`, `ACT_AI_PROVIDER`, and `ACT_AI_MODEL` were absent. This phase adds `GITHUB_TOKEN`, `GITHUB_REPOSITORY`, and `NETLIFY_SITE_ID` as backend names; configure only in Netlify settings. No secret values are recorded here.
- The `supabase` and `netlify` CLIs are not installed on PATH.
- The active MCP tool list includes GitHub but no Supabase or Netlify tools. The official Supabase and Netlify integrations were surfaced previously but remain unconnected. Remote credentials may still exist in their dashboards; this session cannot inspect them until connected.
- GitHub MCP repository metadata is readable, and shell publishing succeeded through the existing credential. The remote feature branch is at `b2ddfa70583b3414be46005b184b54f1a508b4e2`; integration commit `663a80f` is included. GitHub Actions run `50777641158` passed. No PR exists remotely.

## Secret inventory from current code

| Variable | Use | Destination |
| --- | --- | --- |
| `SUPABASE_URL` | Public Supabase client config, AI proxy, and Secret Santa Edge Function | Netlify build/server config and Supabase Edge Function environment |
| `SUPABASE_ANON_KEY` | Public browser client and authenticated server-side user operations | Netlify environment; build emits only the public anon key into `dist`; Supabase Edge Function environment |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase Edge Function organizer lookup; Supabase Edge Function audit RPC | Backend-only secret in Supabase Edge Function scope; never in Netlify, browser, or build variables |
| `ACT_APP_ORIGINS` | Exact origin allowlist for Secret Santa Edge Function CORS | Supabase Edge Function secret/config, comma-separated HTTPS origins |
| `OPENAI_API_KEY` | OpenAI Responses API from Netlify Function | Netlify server environment |
| `GEMINI_API_KEY` | Gemini GenerateContent API from Netlify Function | Netlify server environment |
| `ACT_AI_PROVIDER`, `ACT_AI_MODEL`, `ACT_AI_FALLBACK_MODEL`, `ACT_AI_MAX_OUTPUT_TOKENS`, `ACT_AI_TIMEOUT_MS` | AI routing and limits | Netlify environment |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Not read by app; OAuth is delegated to Supabase Auth | Configure only in official Supabase/provider OAuth screens if enabled |
| `APPLE_SERVICE_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | Not read by app; OAuth is delegated to Supabase Auth | Configure only in official provider screens if enabled |
| `GITHUB_TOKEN` | GitHub repository metadata read in `integration-hub.js` | Netlify Function runtime only; prefer a repository-restricted GitHub App installation token with repository metadata read permission |
| `GITHUB_REPOSITORY` | Fixed owner/repository path for GitHub metadata requests | Netlify Function runtime; currently `robhakobyan15/ACT-Santa` in `.env.example` |
| `NETLIFY_AUTH_TOKEN` | Netlify site and deploy-list read in `integration-hub.js` | Netlify Function runtime only; least-privilege read token |
| `NETLIFY_SITE_ID` | Explicit owner-confirmed site identifier for Netlify API requests | Netlify Function runtime; never infer from a guessed deployment URL |
| Netlify `URL` | Same-site ACT Santa health request | Read-only Netlify runtime value; no custom secret |
| `RESEND_API_KEY` | Not referenced by current tracked code | Not currently required |

## ACT OS Integration Hub API

- OpenAPI contract: `act-os/openapi.yaml`.
- `GET /.netlify/functions/integration-hub`: requires an ACT ID bearer session and organizer/admin role; returns fixed provider metadata and credential-name presence only. It does not contact providers.
- `POST /.netlify/functions/integration-hub` with `{"action":"test-connection","provider":"..."}` allows only fixed provider adapters and one read-only request. It is not an arbitrary URL proxy.
- Live-check adapters: Supabase `/auth/v1/user`, OpenAI `GET /v1/models`, Gemini `GET /v1beta/models`, GitHub repository/branch/commit-status/pull-request/Actions-run/deployment-metadata reads, Netlify `GET /api/v1/sites/{site_id}` plus `GET /api/v1/sites/{site_id}/deploys`, and ACT Santa same-site `/.netlify/functions/health`. Gemini model metadata is filtered for `generateContent` support.
- Provider credentials are never returned. Normalized status, duration, and HTTP status are sent to the authenticated `record-integration-check` Supabase Edge Function and recorded through `record_act_integration_check`; provider bodies and secret values are not persisted. A live check surfaces a 503 if the audit record cannot be saved.
- `GITHUB_TOKEN`, `GITHUB_REPOSITORY`, `NETLIFY_AUTH_TOKEN`, and `NETLIFY_SITE_ID` are Netlify Function environment variables. `SUPABASE_SERVICE_ROLE_KEY` belongs only in Supabase Edge Function scope.
- Tests are mocked only; no provider is `CONNECTED` or `LIVE VERIFIED` in the target accounts.
- Netlify calls the audit Edge Function using the caller session and public anon key. The service-role key stays in Supabase Edge Function secrets.
- `record-integration-check` validates the caller's ACT ID session and organizer/admin role server-side. It does not accept an actor ID from the client. `record_act_integration_check` is executable only by Supabase `service_role`, and verifies the actor's role before writing. Authenticated users cannot write audit rows or integration registry metadata directly.

## GitHub Actions status

- CI runs on pushes to `main`, `fix/**`, and `feat/**`, and on pull requests to `main`.
- It installs locked dependencies, builds, runs the project suite, lints `act-os/openapi.yaml` with pinned Redocly CLI, and syntax-checks JavaScript under Netlify and Supabase Functions.
- Remote `ACT Santa CI` workflow is active and runs `50758905393`, `50759154468`, and `50759340315` passed for the published feature branch. Branch protection is unverified because its API returned 403, while repository rulesets returned an empty list.

No secret values are recorded here.

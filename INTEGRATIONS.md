# Integration status

Updated 2026-12-18. “Connected” means an actual authorized provider call succeeded; configuration presence or a mock is not proof.

| Provider | Status | Authentication / permissions observed | Actual check | Remaining work |
| --- | --- | --- | --- | --- |
| GitHub | Read connected; writes blocked | Repository metadata reports push permission. | Read repository/branches/commit successfully. Local `git push` failed because no shell credential is configured; GitHub MCP create-tree and create-branch calls returned HTTP 403 `Resource not accessible by integration`. No remote branch or PR was created. | Authenticate Git in the shell or connect a GitHub integration with Git refs/tree write access, then push this branch and open the PR. |
| Supabase | Adapter implemented; live verification unavailable | Uses caller ACT ID JWT plus public anon key; organizer/admin authorization is checked through `is_admin`. | Mocked auth/role and provider-check tests passed. No live project request, schema, migration, auth-provider, Storage, or RLS state was verified. See official [Auth user](https://supabase.com/docs/reference/javascript/auth-getuser) and [RPC](https://supabase.com/docs/reference/javascript/rpc) contracts. | Validate migration `007`, configure public Supabase values in Netlify, then run an authorized live check. |
| Netlify | Adapter implemented; not configured or connected | Backend-only `NETLIFY_AUTH_TOKEN` and explicitly identified `NETLIFY_SITE_ID`. | Mocked `GET /api/v1/sites/{site_id}` and `GET /api/v1/sites/{site_id}/deploys?per_page=5` passed; no live request. See [Netlify API docs](https://docs.netlify.com/api-and-cli-guides/api-guides/get-started-with-api/). | Owner must confirm site ID/domain. Deploy list/state read is implemented; build logs/results, preview triggering, and environment-variable metadata are not. |
| OpenAI | AI adapter implemented; not configured or live-verified | Backend-only `OPENAI_API_KEY`; model list and Responses API requests are server-side. | Mocked inference, authenticated model listing, quota and error tests passed; no provider request. See [model list](https://developers.openai.com/api/reference/resources/models/methods/list). | Configure key and test model discovery plus an authorized request; account-specific model availability is unknown. |
| Google Gemini | AI adapter implemented; not configured or live-verified | Backend-only `GEMINI_API_KEY`; model discovery filters for `generateContent`. | Mocked inference and model-list tests passed; no provider request. See [models API](https://ai.google.dev/api/models). | Configure key and verify account model access plus a minimal request. |
| GitHub | Read-only metadata adapter implemented; not configured or live-verified | Backend-only `GITHUB_TOKEN` plus fixed `GITHUB_REPOSITORY`; intended for a repository-restricted GitHub App installation token. | Mocked `GET /repos/{owner}/{repo}` passed; no live token request. The test reports actual push permission if available; this adapter has no write action. See [repository endpoint](https://docs.github.com/en/rest/repos/repos#get-a-repository). | Install/configure a least-privilege GitHub App and test actual permissions. CI, PR, workflow, and deployment reads are not implemented. |
| ACT Portal | External link only; API unavailable | Public URL `https://portal.actcollege.am/`. | Previously observed HTTP 200; no API or SSO permission. Integration Hub disables API checks. | Owner-authorized API/SSO documentation and permission grant required before an adapter is possible. |
| ACT College | External link only; API unavailable | Public URL `https://actcollege.am/`. | Previously observed redirect to `www.actcollege.am/en`, HTTP 200; no API or SSO permission. Integration Hub disables API checks. | Owner-authorized API/SSO documentation and permission grant required before an adapter is possible. |
| ACT Santa hosting | Runtime health adapter implemented; deployment unverified | Uses Netlify's read-only same-site `URL` runtime setting to call the local `/health` function ([runtime environment docs](https://docs.netlify.com/build/functions/environment-variables/)). | Mocked health response passed; no deployment health call or site identity check. The check only verifies the function runtime, not database/provider dependencies. | Configure/verify the real Netlify site and run the admin check on a preview. |
| ACT Esports | Disabled; identity and API unavailable | No owner-confirmed URL or authorized API. | No request made; adapter rejects testing while disabled. | Owner confirmation and official API documentation required. |

## Database artifact status

- Committed migrations `001` through `004` exist locally. Production history is unknown; they have not been applied or verified during this session.
- Committed migration `20261217_005_admin_management.sql` adds organizer read policies for profiles, Secret Santa participants, and assignments. It has not been applied or tested against a database. Review it and verify existing RLS behavior before any production application; production changes require explicit approval.
- Committed migration `20261218_006_secret_santa_transaction_safety.sql` serializes membership/exclusion/matching operations, rejects implicit overwrites, adds reset and finalization integrity checks, and revokes direct authenticated writes. The pgTAP regression file is present but could not be run without a PostgreSQL/Supabase runtime.
- New local migration `20261218_007_integration_hub.sql` clears misleading seeded “configured/verified” states, makes integration metadata admin-only, marks Portal/College/Esports unavailable as APIs, adds administrator-only integration-check history, and adds a fixed-search-path RPC for recording non-secret outcomes. SQL test `supabase/tests/integration_hub.test.sql` is present but has not been run against PostgreSQL.

## Local credential/tool availability

- Checked environment variable presence without reading or printing values in the previous phase: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `NETLIFY_AUTH_TOKEN`, `ACT_AI_PROVIDER`, and `ACT_AI_MODEL` were absent. This phase adds `GITHUB_TOKEN`, `GITHUB_REPOSITORY`, and `NETLIFY_SITE_ID` as backend names; configure only in Netlify settings. No secret values are recorded here.
- The `supabase` and `netlify` CLIs are not installed on PATH.
- The active MCP tool list includes GitHub but no Supabase or Netlify tools. The official Supabase and Netlify integrations were surfaced previously but remain unconnected. Remote credentials may still exist in their dashboards; this session cannot inspect them until connected.

## Secret inventory from current code

| Variable | Use | Destination |
| --- | --- | --- |
| `SUPABASE_URL` | Public Supabase client config, AI proxy, and Secret Santa Edge Function | Netlify build/server config and Supabase Edge Function environment |
| `SUPABASE_ANON_KEY` | Public browser client and authenticated server-side user operations | Netlify environment; build emits only the public anon key into `dist`; Supabase Edge Function environment |
| `SUPABASE_SERVICE_ROLE_KEY` | Organizer role lookup in the Secret Santa Edge Function | Supabase Edge Function secret only; never place in Netlify build variables or browser config |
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
- Live-check adapters: Supabase `/auth/v1/user`, OpenAI `GET /v1/models`, Gemini `GET /v1beta/models`, GitHub `GET /repos/{owner}/{repo}`, Netlify `GET /api/v1/sites/{site_id}` plus `GET /api/v1/sites/{site_id}/deploys`, and ACT Santa same-site `/.netlify/functions/health`. Gemini model metadata is filtered for `generateContent` support.
- Provider credentials are never returned. Normalized status, duration, and HTTP status are recorded through `record_act_integration_check`; provider bodies and secret values are not persisted. A live check surfaces a 503 if the audit record cannot be saved.
- `GITHUB_TOKEN`, `GITHUB_REPOSITORY`, `NETLIFY_AUTH_TOKEN`, and `NETLIFY_SITE_ID` are backend environment variables. Configure them in Netlify, not browser/build variables or source control.
- Tests are mocked only; no provider is `CONNECTED` or `LIVE VERIFIED` in the target accounts.

No secret values are recorded here.

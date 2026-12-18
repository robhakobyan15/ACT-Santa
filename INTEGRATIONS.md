# Integration status

Updated 2026-12-17. “Connected” means an actual authorized call succeeded; source configuration or a mock is not proof.

| Provider | Status | Authentication / permissions observed | Actual check | Remaining work |
| --- | --- | --- | --- | --- |
| GitHub | Read connected; writes blocked | Repository metadata reports push permission. | Read repository/branches/commit successfully. Local `git push` failed because no shell credential is configured; GitHub MCP create-tree and create-branch calls returned HTTP 403 `Resource not accessible by integration`. No remote branch or PR was created. | Authenticate Git in the shell or connect a GitHub integration with Git refs/tree write access, then push this branch and open the PR. |
| Supabase | Not connected to an admin MCP | Project URL/reference appears in source; no credential was read or shown. | No live schema, migration, auth, storage, or RLS check. | Connect the official Supabase project tool or use its authorized dashboard; verify migration history before any production operation. |
| Netlify | Not connected | No site token/account access available. | Public URLs only; no site ID, repo binding, environment, preview, or deployment check. | Connect Netlify and identify the ACT Santa site/domain securely. |
| OpenAI | Not live-verified | Function reads `OPENAI_API_KEY` server-side if configured. Local credential absent. | Mocked inference and authenticated `GET /v1/models` tests passed; no provider request. Official docs list `gpt-6.2-sol` and `gpt-6.3-astra`, but account access is unverified ([model list](https://developers.openai.com/api/reference/resources/models/methods/list)). | Configure key in Netlify securely, call authenticated model discovery, and verify a minimal live Responses API request. |
| Google Gemini | Not live-verified | Function reads `GEMINI_API_KEY` server-side if configured. Local credential absent. | Mocked inference/model-list tests passed; no provider request. Discovery filters `supportedGenerationMethods` for `generateContent` ([models API](https://ai.google.dev/api/models)). | Configure key securely and verify account model access and a minimal live request. |
| ACT Portal | Public site reachable | No API/SSO permission. | HTTP 200, page title `Portal`. | Owner-authorized API/SSO details if integration is desired. |
| ACT College | Public site reachable | No API/SSO permission. | Redirect to `www.actcollege.am/en`, HTTP 200, title `ACT College`. | Owner-authorized API/SSO details if integration is desired. |
| ACT Esports | Identity conflict | None. | Supplied Netlify URL returns title `Christmas Party — Costume Party, Dec 30`. | Ask site owner to confirm the correct Esports URL and whether the observed host is actually ACT Santa. |
| ACT Santa hosting | Unverified | No Netlify account/site metadata. | No production site ownership or deploy check. | Netlify account/site access and confirmation of production domain. |

## Database artifact status

- Committed migrations `001` through `004` exist locally. Production history is unknown; they have not been applied or verified during this session.
- Committed migration `20261217_005_admin_management.sql` adds organizer read policies for profiles, Secret Santa participants, and assignments. It has not been applied or tested against a database. Review it and verify existing RLS behavior before any production application; production changes require explicit approval.
- Committed migration `20261218_006_secret_santa_transaction_safety.sql` serializes membership/exclusion/matching operations, rejects implicit overwrites, adds reset and finalization integrity checks, and revokes direct authenticated writes. The pgTAP regression file is present but could not be run without a PostgreSQL/Supabase runtime.

## Local credential/tool availability

- Checked environment variable presence without reading or printing values: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `NETLIFY_AUTH_TOKEN`, `ACT_AI_PROVIDER`, and `ACT_AI_MODEL` are all absent from this shell environment.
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
| `NETLIFY_AUTH_TOKEN`, `RESEND_API_KEY` | Not referenced by current tracked code | Not currently required |

No secret values are recorded here.

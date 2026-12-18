# ACT Santa (Christmas Party)

First application in the ACT OS ecosystem.

## Status
- `index.html`: enhanced ACT Santa experience (dress catalog, ranked choices, custom ideas, ACT ID controls, Secret Santa actions, ACT AI and dynamic app launcher).
- `supabase/migrations/`: versioned identity, registry, event, Secret Santa, dress-code, notification, quota and security schema.
- `supabase/functions/generate-secret-santa/index.ts`: organizer-authorized backend matching function.
- `netlify/functions/ai-assistant.js`: authenticated server-side AI proxy with persistent quota accounting and usage records.

## Rules
- Never commit secret keys. Use environment variables. Only the Supabase anon key may appear in the frontend.
- Admin roles are assigned only by trusted backend code, never by the browser.
- Do not recreate portal.actcollege.am or actcollege.am; link to them.

## Run locally
Open `index.html` in a browser.

## Supabase configuration
1. Apply the migration in `supabase/migrations/` to project `egzjctpfrwxoaapggglc`.
2. Deploy `supabase/functions/generate-secret-santa` with the Supabase CLI.
3. Configure `SUPABASE_URL` and `SUPABASE_ANON_KEY` as Netlify build environment variables; the build generates public browser configuration.
4. Configure Google and Apple providers in Supabase Auth and add the Supabase callback URL to each provider.
5. Assign organizer/admin roles only through trusted database administration. Never publish a service-role key.

## Netlify configuration
- Set `ACT_AI_PROVIDER=openai` or `gemini`.
- Set `OPENAI_API_KEY` or `GEMINI_API_KEY` for the selected provider.
- Set `ACT_AI_MODEL` only to an account-enabled model returned by the provider's authenticated model discovery/list operation.
- Optionally set `ACT_AI_FALLBACK_MODEL`, `ACT_AI_MAX_OUTPUT_TOKENS` (max 600), and `ACT_AI_TIMEOUT_MS` (250–30000).
- The build and tests are `npm run build` and `npm test`. The CI workflow runs both for pushes and pull requests.
- Deploy previews without changing the current production domain.

## Secret Santa Edge Function

Configure these as Supabase Edge Function secrets: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `ACT_APP_ORIGINS`. Set `ACT_APP_ORIGINS` to an exact comma-separated list of HTTPS origins, without paths (for example the real ACT Santa preview and production origins). HTTP is accepted only for localhost development. Keep the service-role key in Supabase secrets; never put it in Netlify's public build variables or browser configuration.

Migration `20261218_006_secret_santa_transaction_safety.sql` replaces the unsafe matching lifecycle functions. Apply it only to a local/isolated database first, run `supabase/tests/secret_santa_hardening.test.sql`, and review production migration history and backup before requesting production approval.

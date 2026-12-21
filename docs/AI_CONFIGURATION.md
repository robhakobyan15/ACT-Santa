# ACT AI configuration

ACT AI provider credentials remain backend-only:

- `OPENAI_API_KEY`
- `GEMINI_API_KEY`
- `ACT_AI_PROVIDER`
- `ACT_AI_MODEL`
- `ACT_AI_FALLBACK_MODEL`
- `ACT_AI_MAX_OUTPUT_TOKENS`
- `ACT_AI_TIMEOUT_MS`

The Netlify AI function validates the Supabase ACT ID session, consumes a server-controlled per-user quota, calls only the configured provider, and sends authoritative usage records to the Supabase `record-ai-usage` Edge Function.

The Edge Function derives the user ID from the verified JWT and calls a service-role-only database RPC. Browser clients and authenticated database users cannot directly forge the usage RPC.

Model identifiers are not activated without provider account verification.

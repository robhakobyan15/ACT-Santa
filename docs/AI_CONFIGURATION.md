# ACT AI configuration

ACT AI provider credentials remain backend-only:

- `OPENAI_API_KEY`
- `GEMINI_API_KEY`
- `ACT_AI_PROVIDER`
- `ACT_AI_MODEL`
- `ACT_AI_FALLBACK_MODEL`
- `ACT_AI_MAX_OUTPUT_TOKENS`
- `ACT_AI_TIMEOUT_MS`
- `ACT_AI_USAGE_SIGNING_SECRET`

The Netlify AI function validates the Supabase ACT ID session, consumes a database-enforced per-user and global request quota, calls only the configured provider, and sends a signed usage record to the Supabase `record-ai-usage` Edge Function. The signing secret must be a random value with at least 32 characters and must be configured with the same value in the Netlify function environment and Supabase Edge Function secrets. Keep it server-side; never add its value to Git, browser configuration, logs, or chat.

The Edge Function verifies a short-lived HMAC over the exact request body, validates the caller's ACT ID session, requires the signed user ID to match that session, and calls a service-role-only database RPC. Request IDs make usage inserts idempotent if a signed request is replayed. Browser clients and authenticated database users cannot directly forge the usage RPC or usage Edge requests.

Current database limits are 10 requests per user per minute and 300 requests globally per minute. Provider output is capped at 600 tokens and reported token counts are bounded in the usage RPC. These are request/token limits, not a currency-denominated spend cap.

Model identifiers are not activated without provider account verification.

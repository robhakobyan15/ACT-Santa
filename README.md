# ACT Santa (Christmas Party)

First application in the ACT OS ecosystem.

## Status
- `index.html`: enhanced ACT Santa experience (dress catalog, ranked choices, custom ideas, ACT ID controls, Secret Santa actions, ACT AI and dynamic app launcher).
- `supabase/migrations/20261216_001_act_santa.sql`: versioned identity, registry, event, Secret Santa, dress-code, notification and audit schema.
- `supabase/functions/generate-secret-santa/index.ts`: organizer-authorized backend matching function.
- `netlify/functions/ai-assistant.js`: server-side AI proxy; API key is read only from Netlify environment variables.

## Rules
- Never commit secret keys. Use environment variables. Only the Supabase anon key may appear in the frontend.
- Admin roles are assigned only by trusted backend code, never by the browser.
- Do not recreate portal.actcollege.am or actcollege.am; link to them.

## Run locally
Open `index.html` in a browser.

## Supabase configuration
1. Apply the migration in `supabase/migrations/` to project `egzjctpfrwxoaapggglc`.
2. Copy `act-config.example.js` to `act-config.js`.
3. Set the public Supabase URL and anon key in `act-config.js`.
4. Deploy `supabase/functions/generate-secret-santa` with the Supabase CLI.
5. Use the Supabase dashboard only for provider setup and trusted role assignment. Never publish a service-role key.

## Netlify configuration
- Set `OPENAI_API_KEY` in Netlify environment variables for ACT AI.
- Optionally set `ACT_AI_MODEL` (default: `gpt-4o-mini`).
- Deploy previews without changing the current production domain.

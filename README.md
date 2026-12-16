# ACT Santa (Christmas Party)

First application in the ACT OS ecosystem.

## Status
- `index.html`: enhanced front-end prototype (dress code catalog, ranked choices, idea submissions, registration preview, ACT app launcher). Demo data only; nothing is saved.
- Next: connect to the existing Supabase project, add ACT ID (Supabase Auth), Secret Santa matching in backend functions, admin center with RLS.

## Rules
- Never commit secret keys. Use environment variables. Only the Supabase anon key may appear in the frontend.
- Admin roles are assigned only by trusted backend code, never by the browser.
- Do not recreate portal.actcollege.am or actcollege.am; link to them.

## Run locally
Open `index.html` in a browser.

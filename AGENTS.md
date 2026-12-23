# Repository working agreement

- Read `STATE.md`, `DECISIONS.md`, and `INTEGRATIONS.md` before changing architecture or production configuration.
- Treat this repository as the ACT Santa app within ACT OS. Keep other ACT websites independently deployed and linked only through verified URLs.
- Never commit credentials. Browser code may receive only the Supabase URL and public anon key. Admin roles and private operations stay server controlled.
- Do not apply production database migrations or publish a production deployment without the explicit approval described in `MASTER-PROMPT.md`.
- Record verified work, test evidence, blockers, and integration status in `STATE.md` and `INTEGRATIONS.md`.
- Keep changes on the existing branch unless the user requests a branch change. Do not force push.

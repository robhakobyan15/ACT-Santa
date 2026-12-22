# Decision log

## 2026-12-17 — Treat the esports Netlify URL as unresolved

The supplied `https://actesportsru.netlify.app/` is reachable but its page title identifies a Christmas Party page. It cannot safely identify ACT Esports or ACT Santa production ownership. Keep the existing launcher entry disabled and do not reuse this URL until the owner confirms the mapping.

## 2026-12-17 — Record contracts without claiming a deployed ACT OS Core

Add a versioned application manifest schema and registry status record as groundwork. ACT Santa remains a standalone HTML app; shared identity, component package, notifications, and other ecosystem services require separate implementation and verification.

## 2026-12-17 — Keep production state unknown without provider access

No Supabase or Netlify administrative integration was available in this session. Local SQL files are not evidence of applied production migrations; document those statuses as unverified.

## 2026-12-18 — Integration checks use fixed backend adapters

The Integration Hub exposes only documented, fixed read-only provider checks through a Netlify function. Browser requests cannot select arbitrary URLs. The function validates the ACT ID session and organizer/admin role server-side. Credential presence and live connection health stay separate. Portal and College remain external links until owners authorize documented APIs.

The Integration Hub's status-write RPC is restricted to the Supabase service role. The backend revalidates the administrator identity before attributing a check, preventing authenticated clients from forging provider health. The service-role key is used only in backend runtime and never returned to clients.
## 2026-12-22 — Migration version keys use full 14-digit timestamps
The Supabase CLI derives `schema_migrations.version` from the leading digits of a migration filename, so two files that share a shorter prefix collide with `duplicate key value violates unique constraint "schema_migrations_pkey"`. Every migration now carries a full 14-digit timestamp prefix, which also makes lexical filename order equal execution order. `scripts/validate-migrations.js` fails on a non-14-digit prefix, on a duplicate version, and on lexical order that disagrees with numeric order.
## 2026-12-22 — Lexical migration application is an explicit opt-in fallback
`scripts/test-db.js` keeps the isolated Supabase CLI stack as the default application path because it provisions the auth, storage and PostgREST schemas the migrations and pgTAP tests rely on. `ACT_DB_APPLY_MODE=lexical` applies the migration SQL files to an existing local Supabase database container in filename order with `psql -v ON_ERROR_STOP=1`, bypassing `schema_migrations`. It refuses to run without Docker or a local `supabase_db_*` container, never accepts an external database URL, and never touches the hosted project. No migration was renamed and no remote migration history was assumed.

# Decision log

## 2026-12-17 — Treat the esports Netlify URL as unresolved

The supplied `https://actesportsru.netlify.app/` is reachable but its page title identifies a Christmas Party page. It cannot safely identify ACT Esports or ACT Santa production ownership. Keep the existing launcher entry disabled and do not reuse this URL until the owner confirms the mapping.

## 2026-12-17 — Record contracts without claiming a deployed ACT OS Core

Add a versioned application manifest schema and registry status record as groundwork. ACT Santa remains a standalone HTML app; shared identity, component package, notifications, and other ecosystem services require separate implementation and verification.

## 2026-12-17 — Keep production state unknown without provider access

No Supabase or Netlify administrative integration was available in this session. Local SQL files are not evidence of applied production migrations; document those statuses as unverified.

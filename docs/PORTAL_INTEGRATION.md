# ACT Portal integration contract

ACT Portal remains independent. ACT Santa does not merge into or impersonate ACT Portal.

For an officially approved integration:

1. Portal uses the Supabase/ACT ID OAuth or SSO contract owner-approved by ACT College.
2. Portal launches ACT Santa through an HTTPS deep link or approved embedded route.
3. ACT Santa receives only a normal authenticated ACT ID session.
4. ACT Santa returns user data only through existing owner-authorized RPC/RLS contracts.
5. Secret Santa assignments are never exposed through public Portal routes.
6. Owner-confirmed callback origins are added to `ACT_APP_ORIGINS` for Edge Function CORS.

Until an owner-authorized API/SSO contract is confirmed, ACT Portal and ACT College remain external links and ACT Santa's Secret Santa module is integration-ready only.

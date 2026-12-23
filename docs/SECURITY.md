# ACT Santa security notes

- Organizer/admin roles are stored in `public.user_roles` and checked by backend functions and RLS helpers.
- Browser clients cannot directly write role records or Secret Santa assignments.
- Matching, reset, exclusion, registration review and gift detail writes use protected SQL RPCs.
- Dress submission moderation fields are protected by RLS and column privileges.
- Private dress storage paths are owner-prefixed and restricted to private bucket access.
- AI provider keys remain in server environments.
- AI usage recording uses a verified Supabase user identity and a service-role-only database RPC.
- Production database migrations and deployments require separate explicit owner approval.

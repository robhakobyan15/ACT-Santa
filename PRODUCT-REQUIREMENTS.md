# Product requirements and observed scope

This document records the intended direction and the implementation visible in the repository. It is not a claim of production readiness.

## ACT Santa

- Provide ACT ID controls for email signup, email/password sign-in, recovery, Google OAuth, and Apple OAuth through configured Supabase Auth providers.
- Save event registration through the `register_for_event` database function and keep approval backend-controlled.
- Keep Secret Santa matching organizer-only and recipient information behind a server-side database function.
- Persist dress submissions, favorites, ranked preferences, and Secret Santa participation through Supabase.
- Route AI requests through a server-side function; never expose provider API keys to the browser.
- Provide admin actions only where real backend operations exist. Avoid decorative controls that imply unsupported tools.

## ACT OS direction

- Keep apps independently deployed and describe them with the shared manifest contract.
- Build shared identity, permissions, navigation, notifications, integrations, AI, monitoring, and reusable UI incrementally behind documented APIs.
- Do not claim a shared identity or SSO connection to Portal/College until an official authorized integration exists.
- Show integrations as unverified or missing when credentials and a real health check are unavailable.

## Current gaps to track

- Live Supabase schema/migration history, RLS behavior, Auth providers, and Storage rules remain unverified.
- Netlify site identity, domains, environment variable presence, and preview deployment remain unverified.
- OpenAI/Gemini calls have mocked tests only; no provider credentials or live model access were verified.
- The shared working tree now includes participant review, dress-submission moderation, matching, application listing, and integration status views. Announcements, complete user/permission management, AI monitoring, audit-log review, and broader health controls remain incomplete or unverified.
- Notifications, user/permission management, file-management UI, feature flags, version management, and reusable component package are not established as shared ACT OS services.

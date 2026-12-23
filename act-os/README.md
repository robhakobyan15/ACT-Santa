# ACT OS application registry

`application-manifest.schema.json` is the canonical manifest contract, version `1.0`, using JSON Schema draft 2020-12. `manifest.schema.json` is a compatibility copy for early ACT OS tooling. Every app manifest describes identity, version compatibility, route, auth method, permissions, navigation, modules, API endpoints, event subscriptions, health endpoint, capabilities, and deployment status. `act-santa.manifest.json` is the standalone ACT Santa manifest.

`registry.json` records known ACT applications. Deployment status is intentionally separate from URL reachability: a public page response does not establish ownership, supported SSO, or API permissions. Apps with unresolved identity stay disabled/unlinked in the ACT Santa UI.

## Validate

Run `npm ci` and `npm test`, or run `npm run validate:registry`. Ajv validates every registry app, the standalone ACT Santa manifest, and the future app sample against the canonical schema; duplicate `appId` values in the registry are rejected.

## Add an app

1. Copy `examples/future-app.json` and use a unique lowercase `appId`.
2. Fill in real route, authentication, scopes, permissions, APIs, events, and health endpoint only when the owner has provided them.
3. Set deployment status to `verified` only after checking the owner-controlled provider dashboard and a real health endpoint.
4. Add the manifest to `registry.json` and run `npm run validate:registry`.
5. Ask an ACT OS maintainer to review app identity and requested permissions before publication.

The example uses reserved `.invalid` domains and is not an operational service.

## Integration Hub API

The authenticated backend contract is in `openapi.yaml`. `GET /.netlify/functions/integration-hub` reports configuration presence without contacting external services. `POST` supports only `action: test-connection` for fixed adapters and performs one harmless, read-only request. Both operations require an ACT ID organizer/admin role verified server-side. Provider credentials remain in Netlify backend environment. Mock tests do not count as live provider verification.

Run `npm run validate:openapi` to lint the contract. This check runs in GitHub Actions. Audit writes use the backend-only Supabase service-role key and accept a recorded actor only while that account retains an organizer/admin role.

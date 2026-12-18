# ACT sites and integration examples

The following URL checks were made on 2026-12-17 with an unauthenticated HTTP GET. A successful response confirms reachability and page identity only; it does not prove account ownership, deployment control, SSO support, or API authorization.

| Application | Candidate URL | Observed result | Registry treatment |
| --- | --- | --- | --- |
| ACT Portal | `https://portal.actcollege.am/` | HTTP 200; title `Portal` | External link; no integration claimed |
| ACT College | `https://actcollege.am/` | Redirects to `https://www.actcollege.am/en`; HTTP 200; title `ACT College` | External link; no integration claimed |
| ACT Esports | `https://actesportsru.netlify.app/` | HTTP 200; title `Christmas Party — Costume Party, Dec 30` | Identity mismatch; do not list as Esports until owner verifies the correct URL |
| ACT Santa | No production URL confirmed | No Netlify account/site metadata available in this session | Local app only; do not infer a production URL from the Esports candidate |

## Examples

- `act-os/examples/future-app.json` is a sample manifest for a future independently deployed application. Its URLs are reserved example values, not live services.
- Use `act-os/application-manifest.schema.json` to validate application manifests before registry publication.
- ACT Portal and ACT College are external sites. Link to them; do not clone or replace them. No API or SSO integration has been verified.

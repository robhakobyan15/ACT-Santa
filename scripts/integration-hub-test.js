import assert from "node:assert/strict";
import { createIntegrationHubHandler, integrationAdapters } from "../netlify/functions/integration-hub.js";

const baseEnv = {
  SUPABASE_URL: "https://project.supabase.co", SUPABASE_ANON_KEY: "public-anon",
  SUPABASE_SERVICE_ROLE_KEY: "supabase-service-secret",
  OPENAI_API_KEY: "openai-secret", GEMINI_API_KEY: "gemini-secret",
  GITHUB_TOKEN: "github-secret", GITHUB_REPOSITORY: "robhakobyan15/ACT-Santa",
  NETLIFY_AUTH_TOKEN: "netlify-secret", NETLIFY_SITE_ID: "site_123456",
  URL: "https://act-santa-test.netlify.app"
};
const recorded = [];
const calls = [];
const fetchMock = async (url, options = {}) => {
  calls.push({ url: String(url), options });
  if (String(url).endsWith("/auth/v1/user")) return response({ id: "user-1" });
  if (String(url).endsWith("/rest/v1/rpc/is_admin")) return response(true);
  if (String(url).includes("/rest/v1/integration_registry?")) return response([{ provider_id: "github", health_status: "unknown", last_checked_at: null }]);
  if (String(url).includes("/rest/v1/integration_checks?")) return response([
    { provider_id: "github", health_status: "healthy", duration_ms: 12, http_status: 200, checked_at: "2026-12-18T12:00:00.000Z" },
    { provider_id: "github", health_status: "authentication_expired", duration_ms: 8, http_status: 401, checked_at: "2026-12-18T11:00:00.000Z" }
  ]);
  if (String(url).endsWith("/rest/v1/rpc/record_act_integration_check")) {
    assert.equal(options.headers.apikey, baseEnv.SUPABASE_SERVICE_ROLE_KEY, "Audit RPC must use backend-only service-role auth.");
    assert.equal(options.headers.Authorization, `Bearer ${baseEnv.SUPABASE_SERVICE_ROLE_KEY}`);
    recorded.push(JSON.parse(options.body));
    return response(null);
  }
  if (String(url) === "https://api.openai.com/v1/models") return response({ data: [{ id: "model-a" }, { id: "model-b" }] });
  if (String(url) === "https://generativelanguage.googleapis.com/v1beta/models") return response({ models: [
    { name: "models/generate", supportedGenerationMethods: ["generateContent"] },
    { name: "models/embed", supportedGenerationMethods: ["embedContent"] }
  ] });
  if (String(url) === "https://api.github.com/repos/robhakobyan15/ACT-Santa") return response({ full_name: "robhakobyan15/ACT-Santa", default_branch: "main", visibility: "public", permissions: { pull: true, push: false, admin: false } });
  if (String(url) === "https://api.github.com/repos/robhakobyan15/ACT-Santa/branches/main") return response({
    commit: { sha: "commit-1", commit: { message: "Latest change", committer: { date: "2026-12-18T11:00:00Z" } } }
  });
  if (String(url) === "https://api.github.com/repos/robhakobyan15/ACT-Santa/commits/commit-1/status") return response({ state: "success", total_count: 1 });
  if (String(url) === "https://api.github.com/repos/robhakobyan15/ACT-Santa/pulls?state=all&per_page=10") return response([
    { number: 3, title: "Draft integration work", state: "open", draft: true, head: { ref: "feat/integrations" }, updated_at: "2026-12-18T11:00:00Z" }
  ]);
  if (String(url) === "https://api.github.com/repos/robhakobyan15/ACT-Santa/actions/runs?per_page=10") return response({
    workflow_runs: [{ name: "ACT Santa CI", head_branch: "main", status: "completed", conclusion: "success", html_url: "https://github.com/robhakobyan15/ACT-Santa/actions/runs/123", updated_at: "2026-12-18T11:00:00Z" }]
  });
  if (String(url) === "https://api.github.com/repos/robhakobyan15/ACT-Santa/deployments?per_page=5") return response([
    { id: 8, environment: "production", ref: "main", created_at: "2026-12-18T11:00:00Z" }
  ]);
  if (String(url) === "https://api.netlify.com/api/v1/sites/site_123456") return response({ id: "site_123456", name: "act-santa-preview", ssl_url: "https://preview.example.net" });
  if (String(url) === "https://api.netlify.com/api/v1/sites/site_123456/deploys?per_page=5") return response([
    { id: "deploy-1", state: "ready", context: "deploy-preview", created_at: "2026-12-18T11:00:00Z", deploy_ssl_url: "https://deploy-preview.example.net" }
  ]);
  if (String(url) === "https://act-santa-test.netlify.app/.netlify/functions/health") return response({ service: "act-santa", status: "ok" });
  throw new Error(`Unexpected outbound URL: ${url}`);
};
const handler = createIntegrationHubHandler({ env: baseEnv, fetchImpl: fetchMock, now: () => new Date("2026-12-18T12:00:00Z") });
const event = (method, body, authorization = "Bearer user-jwt") => ({ httpMethod: method, body, headers: { authorization } });
const read = async result => ({ ...result, data: JSON.parse(result.body) });

const inventory = await read(await handler(event("GET")));
assert.equal(inventory.statusCode, 200);
assert.equal(inventory.data.integrations.length, integrationAdapters.length);
assert.equal(inventory.data.auditRecordingConfigured, true);
assert.ok(!JSON.stringify(inventory.data).includes(baseEnv.SUPABASE_SERVICE_ROLE_KEY), "Inventory must not reveal the Supabase service role key.");
for (const integration of inventory.data.integrations) assert.ok(
  ["not_configured", "awaiting_authorization", "connected", "healthy", "degraded", "rate_limited", "permission_denied", "authentication_expired", "error", "disabled"].includes(integration.status),
  `Unexpected status for ${integration.id}: ${integration.status}`
);
assert.equal(inventory.data.integrations.find(item => item.id === "github").status, "healthy");
assert.equal(inventory.data.integrations.find(item => item.id === "github").lastSuccessfulCheckAt, "2026-12-18T12:00:00.000Z");
assert.equal(inventory.data.integrations.find(item => item.id === "github").lastFailedCheckAt, "2026-12-18T11:00:00.000Z");
assert.deepEqual(inventory.data.integrations.find(item => item.id === "act-portal").missingConfiguration, ["owner-authorized API documentation"]);
assert.ok(!JSON.stringify(inventory.data).includes("openai-secret"), "Inventory must not reveal credentials.");

for (const provider of ["supabase", "openai", "gemini", "github", "netlify", "act-santa"]) {
  const result = await read(await handler(event("POST", JSON.stringify({ action: "test-connection", provider }))));
  assert.equal(result.statusCode, 200, `${provider} live check should succeed`);
  assert.equal(result.data.check.status, "healthy");
  assert.equal(result.data.check.checkedAt, "2026-12-18T12:00:00.000Z");
}
assert.equal(recorded.length, 6, "Each live check should record its non-sensitive outcome.");
assert.equal(recorded[2].p_provider_id, "gemini");
assert.equal(recorded[2].p_health_status, "healthy");
assert.equal(recorded[2].p_http_status, 200);
assert.equal(recorded[0].p_checked_by, "user-1");
assert.ok(!JSON.stringify(recorded).includes("secret"), "Audit payload must never contain credentials.");
assert.ok(calls.some(call => call.url.includes("api.github.com/repos/robhakobyan15/ACT-Santa")));
const githubResult = await read(await handler(event("POST", JSON.stringify({ action: "test-connection", provider: "github" }))));
assert.equal(githubResult.data.check.details.latestCommit.sha, "commit-1");
assert.equal(githubResult.data.check.details.combinedCommitStatus.state, "success");
assert.equal(githubResult.data.check.details.pullRequests[0].draft, true);
assert.equal(githubResult.data.check.details.workflowRuns[0].conclusion, "success");
assert.equal(githubResult.data.check.details.deployments[0].environment, "production");
assert.ok(calls.some(call => call.url.includes("api.netlify.com/api/v1/sites/site_123456")));
const netlifyResult = await read(await handler(event("POST", JSON.stringify({ action: "test-connection", provider: "netlify" }))));
assert.equal(netlifyResult.data.check.details.recentDeploys[0].state, "ready");
assert.equal(netlifyResult.data.check.details.recentDeploys[0].context, "deploy-preview");

const unauthorized = createIntegrationHubHandler({ env: baseEnv, fetchImpl: async () => response({ id: "user-1" }) });
assert.equal((await unauthorized(event("GET", undefined, ""))).statusCode, 401);
const denied = createIntegrationHubHandler({ env: baseEnv, fetchImpl: async url => String(url).endsWith("/auth/v1/user") ? response({ id: "user-1" }) : response(false) });
assert.equal((await denied(event("GET"))).statusCode, 403);
assert.equal((await handler(event("POST", JSON.stringify({ action: "test-connection", provider: "unknown" })))).statusCode, 404);
assert.equal((await handler(event("POST", JSON.stringify({ action: "fetch-url", provider: "openai", url: "https://evil.example" })))).statusCode, 400);
assert.equal((await handler(event("POST", JSON.stringify({ action: "test-connection", provider: "act-portal" })))).statusCode, 409);
assert.equal((await handler(event("POST", JSON.stringify({ action: "test-connection", provider: "act-esports" })))).statusCode, 409);

const missing = createIntegrationHubHandler({ env: { ...baseEnv, OPENAI_API_KEY: "" }, fetchImpl: fetchMock });
const missingResult = await read(await missing(event("POST", JSON.stringify({ action: "test-connection", provider: "openai" }))));
assert.equal(missingResult.statusCode, 200);
assert.equal(missingResult.data.check.status, "not_configured");

const noAuditKey = createIntegrationHubHandler({ env: { ...baseEnv, SUPABASE_SERVICE_ROLE_KEY: "" }, fetchImpl: fetchMock });
const noAuditInventory = await read(await noAuditKey(event("GET")));
assert.equal(noAuditInventory.data.auditRecordingConfigured, false);
const noAuditCheck = await read(await noAuditKey(event("POST", JSON.stringify({ action: "test-connection", provider: "openai" }))));
assert.equal(noAuditCheck.statusCode, 503);
assert.match(noAuditCheck.data.error, /audit is not configured/);

const rateLimitedFetch = async (url, options) => {
  if (String(url).endsWith("/auth/v1/user")) return response({ id: "user-1" });
  if (String(url).endsWith("/rest/v1/rpc/is_admin")) return response(true);
  if (String(url).includes("api.openai.com/v1/models")) return response({ error: { message: "secret provider response" } }, 429);
  if (String(url).endsWith("record_act_integration_check")) { recorded.push(JSON.parse(options.body)); return response(null); }
  throw new Error(`Unexpected URL: ${url}`);
};
const limited = createIntegrationHubHandler({ env: baseEnv, fetchImpl: rateLimitedFetch });
const limitedResult = await read(await limited(event("POST", JSON.stringify({ action: "test-connection", provider: "openai" }))));
assert.equal(limitedResult.statusCode, 429);
assert.equal(limitedResult.data.check.status, "rate_limited");
assert.ok(!JSON.stringify(limitedResult.data).includes("secret provider response"));

for (const [httpStatus, expectedStatus, expectedCode] of [[401, "authentication_expired", 401], [403, "permission_denied", 403]]) {
  const failureFetch = async url => {
    if (String(url).endsWith("/auth/v1/user")) return response({ id: "user-1" });
    if (String(url).endsWith("/rest/v1/rpc/is_admin")) return response(true);
    if (String(url).includes("api.openai.com/v1/models")) return response({ error: { message: "private detail" } }, httpStatus);
    if (String(url).endsWith("record_act_integration_check")) return response(null);
    throw new Error(`Unexpected URL: ${url}`);
  };
  const failure = createIntegrationHubHandler({ env: baseEnv, fetchImpl: failureFetch });
  const failureResult = await read(await failure(event("POST", JSON.stringify({ action: "test-connection", provider: "openai" }))));
  assert.equal(failureResult.statusCode, expectedCode);
  assert.equal(failureResult.data.check.status, expectedStatus);
  assert.ok(!JSON.stringify(failureResult.data).includes("private detail"));
}

const timeoutFetch = (url, options = {}) => {
  if (String(url).endsWith("/auth/v1/user")) return Promise.resolve(response({ id: "user-1" }));
  if (String(url).endsWith("/rest/v1/rpc/is_admin")) return Promise.resolve(response(true));
  if (String(url).includes("api.openai.com/v1/models")) {
    return new Promise((_, reject) => options.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })), { once: true }));
  }
  if (String(url).endsWith("record_act_integration_check")) return Promise.resolve(response(null));
  throw new Error(`Unexpected URL: ${url}`);
};
const timedOut = createIntegrationHubHandler({ env: baseEnv, fetchImpl: timeoutFetch, timeoutMs: 5 });
const timeoutResult = await read(await timedOut(event("POST", JSON.stringify({ action: "test-connection", provider: "openai" }))));
assert.equal(timeoutResult.statusCode, 504);
assert.equal(timeoutResult.data.check.status, "error");

const unauditedFetch = async url => {
  if (String(url).endsWith("/auth/v1/user")) return response({ id: "user-1" });
  if (String(url).endsWith("/rest/v1/rpc/is_admin")) return response(true);
  if (String(url).includes("api.openai.com/v1/models")) return response({ data: [{ id: "model-a" }] });
  if (String(url).endsWith("record_act_integration_check")) return response({ message: "function missing" }, 404);
  throw new Error(`Unexpected URL: ${url}`);
};
const unaudited = createIntegrationHubHandler({ env: baseEnv, fetchImpl: unauditedFetch });
const unauditedResult = await read(await unaudited(event("POST", JSON.stringify({ action: "test-connection", provider: "openai" }))));
assert.equal(unauditedResult.statusCode, 503);
assert.match(unauditedResult.data.error, /could not save the audit record/);
assert.equal(unauditedResult.data.check.status, "healthy", "Report the provider response while flagging missing audit persistence.");

console.log("ACT OS integration hub authorization, provider checks, status mapping, and secret-redaction tests passed.");

function response(body, status = 200) {
  return new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const DEFAULT_TIMEOUT_MS = 8000;
const VALID_STATUSES = new Set([
  "not_configured", "awaiting_authorization", "connected", "healthy", "degraded",
  "rate_limited", "permission_denied", "authentication_expired", "error", "disabled"
]);

/**
 * Server-side ACT OS integration adapter contract.
 * Each adapter declares governance metadata and implements configuration + a harmless test.
 * No credential values are returned, persisted, or logged.
 * @typedef {object} IntegrationAdapter
 * @property {string} id
 * @property {string} name
 * @property {string} apiVersion
 * @property {string} documentation
 * @property {string[]} credentials
 * @property {string[]} capabilities
 * @property {string[]} scopes
 * @property {string} authentication
 * @property {string} dataClassification
 * @property {string} owner
 * @property {boolean} enabled
 * @property {(env: NodeJS.ProcessEnv) => {configured:boolean, missing:string[]}} validateConfiguration
 * @property {(context: {env:NodeJS.ProcessEnv, fetchImpl:typeof fetch}) => Promise<object>} testConnection
 */

const configured = (...names) => env => {
  const missing = names.filter(name => !String(env[name] || "").trim());
  return { configured: missing.length === 0, missing };
};

export const integrationAdapters = [
  {
    id: "supabase", name: "Supabase", apiVersion: "REST/Auth v1", documentation: "https://supabase.com/docs/reference",
    credentials: ["SUPABASE_URL", "SUPABASE_ANON_KEY"], authentication: "ACT ID bearer session + public anon key",
    scopes: ["authenticated user identity"], capabilities: ["auth.user.read", "database.rpc.authenticated"],
    dataClassification: "account identity; application data", owner: "ACT Santa backend", enabled: true,
    validateConfiguration: configured("SUPABASE_URL", "SUPABASE_ANON_KEY"),
    async testConnection({ env, fetchImpl }) {
      const result = await request(fetchImpl, `${trimSlash(env.SUPABASE_URL)}/auth/v1/user`, {
        headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: env.__ACT_USER_AUTH }
      });
      if (!result.ok) throw providerError(result.status);
      return { account: "authenticated ACT ID session", capabilities: ["auth.user.read"] };
    }
  },
  {
    id: "openai", name: "OpenAI", apiVersion: "v1", documentation: "https://platform.openai.com/docs/api-reference/models/list",
    credentials: ["OPENAI_API_KEY"], authentication: "server-side API key", scopes: ["models.read"],
    capabilities: ["models.list", "responses.create"], dataClassification: "user prompts; event content", owner: "ACT AI", enabled: true,
    validateConfiguration: configured("OPENAI_API_KEY"),
    async testConnection({ env, fetchImpl }) {
      const result = await request(fetchImpl, "https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` } });
      if (!result.ok) throw providerError(result.status);
      const models = Array.isArray(result.data?.data) ? result.data.data : [];
      const available = models.filter(model => !model.shutdown_date || (Number.isFinite(Date.parse(model.shutdown_date)) && Date.parse(model.shutdown_date) > Date.now()));
      return { modelCount: available.length, models: available.map(model => model.id).filter(Boolean).slice(0, 50), capabilities: ["models.list", "responses.create"] };
    }
  },
  {
    id: "gemini", name: "Google Gemini", apiVersion: "v1beta", documentation: "https://ai.google.dev/api/models",
    credentials: ["GEMINI_API_KEY"], authentication: "server-side API key", scopes: ["models.list", "generateContent"],
    capabilities: ["models.list", "generateContent"], dataClassification: "user prompts; event content", owner: "ACT AI", enabled: true,
    validateConfiguration: configured("GEMINI_API_KEY"),
    async testConnection({ env, fetchImpl }) {
      const result = await request(fetchImpl, "https://generativelanguage.googleapis.com/v1beta/models", { headers: { "x-goog-api-key": env.GEMINI_API_KEY } });
      if (!result.ok) throw providerError(result.status);
      const models = Array.isArray(result.data?.models) ? result.data.models : [];
      const supported = models.filter(model => (model.supportedGenerationMethods || []).includes("generateContent"));
      return {
        modelCount: models.length,
        generateContentModelCount: supported.length,
        models: supported.slice(0, 50).map(model => ({ id: model.baseModelId || String(model.name || "").replace(/^models\//, ""), supportedMethods: ["generateContent"] })),
        capabilities: ["models.list", ...(supported.length ? ["generateContent"] : [])]
      };
    }
  },
  {
    id: "github", name: "GitHub", apiVersion: "REST 2026-03-10", documentation: "https://docs.github.com/en/rest/repos/repos#get-a-repository",
    credentials: ["GITHUB_TOKEN", "GITHUB_REPOSITORY"], authentication: "GitHub App installation token or scoped fine-grained token",
    scopes: ["repository metadata read"], capabilities: ["repository.read"],
    dataClassification: "repository metadata", owner: "ACT OS engineering", enabled: true,
    validateConfiguration: configured("GITHUB_TOKEN", "GITHUB_REPOSITORY"),
    async testConnection({ env, fetchImpl }) {
      const slug = String(env.GITHUB_REPOSITORY || "");
      if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(slug)) throw providerError(400);
      const result = await request(fetchImpl, `https://api.github.com/repos/${slug.split("/").map(encodeURIComponent).join("/")}`, {
        headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2026-03-10" }
      });
      if (!result.ok) throw providerError(result.status);
      return { repository: result.data.full_name, defaultBranch: result.data.default_branch, permissions: safePermissions(result.data.permissions), capabilities: ["repository.read"] };
    }
  },
  {
    id: "netlify", name: "Netlify", apiVersion: "v1", documentation: "https://docs.netlify.com/api-and-cli-guides/api-guides/get-started-with-api/",
    credentials: ["NETLIFY_AUTH_TOKEN", "NETLIFY_SITE_ID"], authentication: "server-side OAuth2 personal or installation token",
    scopes: ["site metadata read", "deploy metadata read"], capabilities: ["site.read", "deploys.read"], dataClassification: "deployment metadata", owner: "ACT Santa hosting", enabled: true,
    validateConfiguration: configured("NETLIFY_AUTH_TOKEN", "NETLIFY_SITE_ID"),
    async testConnection({ env, fetchImpl }) {
      const id = String(env.NETLIFY_SITE_ID || "");
      if (!/^[A-Za-z0-9_-]{6,100}$/.test(id)) throw providerError(400);
      const headers = { Authorization: `Bearer ${env.NETLIFY_AUTH_TOKEN}` };
      const result = await request(fetchImpl, `https://api.netlify.com/api/v1/sites/${encodeURIComponent(id)}`, {
        headers
      });
      if (!result.ok) throw providerError(result.status);
      const deploys = await request(fetchImpl, `https://api.netlify.com/api/v1/sites/${encodeURIComponent(id)}/deploys?per_page=5`, { headers });
      if (!deploys.ok) throw providerError(deploys.status);
      const recentDeploys = (Array.isArray(deploys.data) ? deploys.data : []).slice(0, 5).map(deploy => ({
        id: typeof deploy.id === "string" ? deploy.id : null,
        state: typeof deploy.state === "string" ? deploy.state : "unknown",
        context: typeof deploy.context === "string" ? deploy.context : null,
        createdAt: typeof deploy.created_at === "string" ? deploy.created_at : null,
        url: safeHttps(deploy.deploy_ssl_url || deploy.deploy_url)
      }));
      return {
        siteId: result.data.id, siteName: result.data.name, url: safeHttps(result.data.ssl_url || result.data.url),
        recentDeploys, capabilities: ["site.read", "deploys.read"]
      };
    }
  },
  {
    id: "act-santa", name: "ACT Santa", apiVersion: "health-v1", documentation: "https://docs.netlify.com/api-and-cli-guides/api-guides/get-started-with-api/",
    credentials: ["Netlify system URL"], authentication: "same-site HTTPS health request", scopes: [],
    capabilities: ["service.health"], dataClassification: "public service health", owner: "ACT Santa", enabled: true,
    validateConfiguration: configured("URL"),
    async testConnection({ env, fetchImpl }) {
      const origin = safeHttps(env.URL);
      if (!origin) throw providerError(400);
      const result = await request(fetchImpl, `${trimSlash(origin)}/.netlify/functions/health`, {});
      if (!result.ok || result.data?.service !== "act-santa" || result.data?.status !== "ok") throw providerError(result.status || 502);
      return { service: result.data.service, status: result.data.status, capabilities: ["service.health"] };
    }
  },
  {
    id: "act-portal", name: "ACT Portal", apiVersion: "none", documentation: "https://portal.actcollege.am/",
    credentials: [], authentication: "external website session", scopes: [], capabilities: ["external-link"],
    dataClassification: "external application; no API data access", owner: "ACT College", enabled: false,
    validateConfiguration: () => ({ configured: false, missing: ["owner-authorized API documentation"] }),
    async testConnection() { throw Object.assign(new Error("No authorized API is available."), { status: 404 }); }
  },
  {
    id: "act-college", name: "ACT College website", apiVersion: "none", documentation: "https://actcollege.am/",
    credentials: [], authentication: "public website", scopes: [], capabilities: ["external-link"],
    dataClassification: "public website; no API data access", owner: "ACT College", enabled: false,
    validateConfiguration: () => ({ configured: false, missing: ["owner-authorized API documentation"] }),
    async testConnection() { throw Object.assign(new Error("No authorized API is available."), { status: 404 }); }
  },
  {
    id: "act-esports", name: "ACT Esports", apiVersion: "none", documentation: "https://actcollege.am/",
    credentials: [], authentication: "owner-confirmed application URL required", scopes: [], capabilities: [],
    dataClassification: "unknown; integration not enabled", owner: "ACT College application owner", enabled: false,
    validateConfiguration: () => ({ configured: false, missing: ["owner-confirmed application identity and API documentation"] }),
    async testConnection() { throw Object.assign(new Error("ACT Esports identity and API are not verified."), { status: 404 }); }
  }
];

export function createIntegrationHubHandler({ env = process.env, fetchImpl = fetch, now = () => new Date(), timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return async function handler(event) {
    if (!new Set(["GET", "POST"]).has(event.httpMethod)) return json(405, { error: "Method not allowed." });
    const authorization = event.headers?.authorization || event.headers?.Authorization;
    if (!/^Bearer\s+\S+$/i.test(authorization || "")) return json(401, { error: "Sign in with an organizer account." });
    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return json(503, { error: "ACT ID authorization is not configured." });

    const identity = await safeRequest(fetchImpl, `${trimSlash(env.SUPABASE_URL)}/auth/v1/user`, {
      headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: authorization }
    }, timeoutMs);
    if (identity.error || !identity.result.ok || !identity.result.data?.id) return json(401, { error: "Session validation failed." });
    const admin = await safeRequest(fetchImpl, `${trimSlash(env.SUPABASE_URL)}/rest/v1/rpc/is_admin`, {
      method: "POST", headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: authorization, "Content-Type": "application/json" }, body: "{}"
    }, timeoutMs);
    if (admin.error || !admin.result.ok) return json(503, { error: "ACT ID role verification is unavailable." });
    if (admin.result.data !== true) return json(403, { error: "Organizer or administrator access is required." });

    if (event.httpMethod === "GET") {
      const records = await loadRecordedChecks(fetchImpl, env, authorization, timeoutMs);
      return json(200, { integrations: integrationAdapters.map(adapter => describe(adapter, env, records[adapter.id])) });
    }

    if (!event.body || event.body.length > 1024) return json(400, { error: "Request body is missing or too large." });
    let body;
    try { body = JSON.parse(event.body); } catch { return json(400, { error: "Request body must be valid JSON." }); }
    if (body?.action !== "test-connection" || typeof body.provider !== "string" || Object.keys(body).some(key => !["action", "provider"].includes(key))) {
      return json(400, { error: "Only the documented test-connection action is supported." });
    }
    const adapter = integrationAdapters.find(item => item.id === body.provider);
    if (!adapter) return json(404, { error: "Integration provider not found." });
    if (!adapter.enabled) return json(409, { error: "This provider is disabled until an authorized API is available." });
    const config = adapter.validateConfiguration(env);
    if (!config.configured) {
      const checkedAt = now().toISOString();
      const saved = await recordCheck(fetchImpl, env, authorization, { provider: adapter.id, status: "not_configured", durationMs: 0, httpStatus: null, checkedAt }, timeoutMs);
      const check = { provider: adapter.id, status: "not_configured", checkedAt, durationMs: 0, message: `Missing backend configuration: ${config.missing.join(", ")}.` };
      if (!saved) return json(503, { error: "Configuration was checked, but ACT OS could not save the check record. Apply migration 007 and retry.", check });
      return json(200, { integration: describe(adapter, env, { ...check, health_status: check.status, last_checked_at: checkedAt }), check });
    }

    const started = Date.now();
    const contextEnv = { ...env, __ACT_USER_AUTH: authorization };
    const outcome = await safeAdapterTest(adapter, { env: contextEnv, fetchImpl }, timeoutMs);
    const durationMs = Date.now() - started;
    const checkedAt = now().toISOString();
    const state = outcome.error ? mapFailure(outcome.error.status) : "healthy";
    const result = {
      provider: adapter.id,
      status: state,
      checkedAt,
      durationMs,
      message: outcome.error ? failureMessage(state) : "Connection verified with a live provider request.",
      details: outcome.error ? undefined : outcome.data
    };
    const saved = await recordCheck(fetchImpl, env, authorization, { provider: adapter.id, status: state, durationMs, httpStatus: outcome.error?.status ?? 200, checkedAt }, timeoutMs);
    if (!saved) return json(503, { error: "Provider check completed, but ACT OS could not save the audit record. Apply migration 007 and retry.", check: result });
    return json(outcome.error ? statusCode(state) : 200, { integration: describe(adapter, env, { ...result, health_status: state, last_checked_at: checkedAt }), check: result });
  };
}

function describe(adapter, env, record) {
  const config = adapter.validateConfiguration(env);
  const recordedStatus = record?.status || record?.health_status;
  return {
    id: adapter.id, name: adapter.name, enabled: adapter.enabled,
    status: !adapter.enabled ? "disabled" : !config.configured ? "not_configured" : VALID_STATUSES.has(recordedStatus) ? recordedStatus : "awaiting_authorization",
    configured: config.configured, missingConfiguration: config.missing,
    credentials: adapter.credentials, authentication: adapter.authentication, scopes: adapter.scopes,
    capabilities: adapter.capabilities, apiVersion: adapter.apiVersion, documentation: adapter.documentation,
    dataClassification: adapter.dataClassification, owner: adapter.owner,
    lastCheckedAt: record?.checkedAt || record?.last_checked_at || null
  };
}

async function safeAdapterTest(adapter, context, timeoutMs) {
  const controller = new AbortController();
  const fetchImpl = (url, options = {}) => context.fetchImpl(url, { ...options, signal: controller.signal });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try { return { data: await adapter.testConnection({ ...context, fetchImpl }) }; }
  catch (error) { return { error: { status: error.status || (error.name === "AbortError" ? 408 : 502) } }; }
  finally { clearTimeout(timer); }
}

async function request(fetchImpl, url, options = {}) {
  const response = await fetchImpl(url, { ...options, method: options.method || "GET", redirect: "error" });
  let data = null;
  try { data = await response.json(); } catch { /* no response body is needed for status */ }
  return { ok: response.ok, status: response.status, data };
}

async function safeRequest(fetchImpl, url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try { return { result: await request((target, init) => fetchImpl(target, { ...init, signal: controller.signal }), url, options) }; }
  catch (error) { return { error }; }
  finally { clearTimeout(timer); }
}

async function loadRecordedChecks(fetchImpl, env, authorization, timeoutMs) {
  const url = `${trimSlash(env.SUPABASE_URL)}/rest/v1/integration_registry?select=provider_id,health_status,last_checked_at`;
  const result = await safeRequest(fetchImpl, url, { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: authorization } }, timeoutMs);
  if (result.error || !result.result.ok || !Array.isArray(result.result.data)) return {};
  return Object.fromEntries(result.result.data.map(row => [row.provider_id, { health_status: row.health_status, last_checked_at: row.last_checked_at }]));
}

async function recordCheck(fetchImpl, env, authorization, check, timeoutMs) {
  const result = await safeRequest(fetchImpl, `${trimSlash(env.SUPABASE_URL)}/rest/v1/rpc/record_act_integration_check`, {
    method: "POST", headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: authorization, "Content-Type": "application/json" },
    body: JSON.stringify({ p_provider_id: check.provider, p_health_status: check.status, p_duration_ms: check.durationMs, p_http_status: check.httpStatus })
  }, timeoutMs);
  return Boolean(result.result?.ok);
}

function providerError(status) { return Object.assign(new Error("Provider request failed"), { status }); }
function mapFailure(status) {
  if (status === 401) return "authentication_expired";
  if (status === 403) return "permission_denied";
  if (status === 429) return "rate_limited";
  if (status === 408) return "error";
  return "degraded";
}
function statusCode(status) { return status === "authentication_expired" ? 401 : status === "permission_denied" ? 403 : status === "rate_limited" ? 429 : status === "error" ? 504 : 502; }
function failureMessage(status) {
  return ({ authentication_expired: "Provider credentials were rejected.", permission_denied: "Provider denied the required read permission.", rate_limited: "Provider rate limit reached.", error: "Provider request timed out.", degraded: "Provider request failed." })[status] || "Provider request failed.";
}
function safePermissions(value) {
  if (!value || typeof value !== "object") return null;
  return { pull: value.pull === true, push: value.push === true, admin: value.admin === true };
}
function safeHttps(value) {
  try { const url = new URL(value); return url.protocol === "https:" ? url.toString() : null; } catch { return null; }
}
function trimSlash(value) { return String(value || "").replace(/\/+$/, ""); }
function json(statusCode, body) { return { statusCode, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(body) }; }

export const handler = createIntegrationHubHandler();

const VALID_PROVIDERS = new Set(["supabase", "openai", "gemini", "github", "netlify", "act-santa", "act-portal", "act-college", "act-esports"]);
const VALID_STATUSES = new Set(["not_configured", "awaiting_authorization", "connected", "healthy", "degraded", "rate_limited", "permission_denied", "authentication_expired", "error", "disabled"]);

export function createIntegrationAuditHandler({ env = key => Deno.env.get(key), fetchImpl = fetch } = {}) {
  return async request => {
    if (request.method !== "POST") return json(405, { error: "Method not allowed." });
    const authorization = request.headers.get("authorization") || "";
    if (!/^Bearer\s+\S+$/i.test(authorization)) return json(401, { error: "A valid ACT ID session is required." });
    let body;
    try {
      const raw = await request.text();
      if (raw.length > 1024) return json(400, { error: "Request body is too large." });
      body = JSON.parse(raw);
    } catch { return json(400, { error: "Request body must be valid JSON." }); }
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => !["provider", "status", "duration_ms", "http_status"].includes(key)) ||
      !VALID_PROVIDERS.has(body.provider) || !VALID_STATUSES.has(body.status) || !Number.isInteger(body.duration_ms) || body.duration_ms < 0 || body.duration_ms > 60000 ||
      !(body.http_status === null || Number.isInteger(body.http_status) && body.http_status >= 100 && body.http_status <= 599)) {
      return json(400, { error: "Invalid integration check record." });
    }
    const url = String(env("SUPABASE_URL") || "").replace(/\/+$/, "");
    const anon = env("SUPABASE_ANON_KEY");
    const service = env("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !service) return json(503, { error: "Integration audit service is not configured." });
    try {
      const userResponse = await fetchImpl(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: authorization }, redirect: "error" });
      if (!userResponse.ok) return json(401, { error: "Session validation failed." });
      const user = await userResponse.json();
      if (!user?.id || typeof user.id !== "string") return json(401, { error: "Session validation failed." });
      const roleResponse = await fetchImpl(`${url}/rest/v1/user_roles?select=role&user_id=eq.${encodeURIComponent(user.id)}`, {
        headers: { apikey: service, Authorization: `Bearer ${service}` }, redirect: "error"
      });
      if (!roleResponse.ok) return json(503, { error: "ACT ID role verification is unavailable." });
      const roles = await roleResponse.json();
      if (!Array.isArray(roles) || !roles.some(row => ["admin", "organizer"].includes(row?.role))) return json(403, { error: "Organizer or administrator access is required." });
      const saved = await fetchImpl(`${url}/rest/v1/rpc/record_act_integration_check`, {
        method: "POST", headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json" },
        body: JSON.stringify({ p_provider_id: body.provider, p_health_status: body.status, p_duration_ms: body.duration_ms, p_http_status: body.http_status, p_checked_by: user.id }), redirect: "error"
      });
      if (!saved.ok) return json(503, { error: "Audit record could not be saved." });
      return json(200, { recorded: true });
    } catch { return json(503, { error: "Integration audit service is unavailable." }); }
  };
}

function json(status, value) {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

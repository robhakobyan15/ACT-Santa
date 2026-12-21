const MAX_BODY_BYTES = 4096;
const PROVIDERS = new Set(["openai", "gemini"]);
const STATUSES = new Set(["success", "provider_error", "timeout"]);

export function createAIUsageHandler({ env, fetchImpl = fetch }) {
  return async function handler(request) {
    if (request.method !== "POST") return json(405, { code: "method_not_allowed", message: "Use POST." });
    const authorization = request.headers.get("authorization") || "";
    if (!/^Bearer\s+\S+$/i.test(authorization)) return json(401, { code: "unauthorized", message: "Authentication is required." });

    const supabaseUrl = String(env("SUPABASE_URL") || "").replace(/\/+$/, "");
    const anonKey = String(env("SUPABASE_ANON_KEY") || "");
    const serviceRoleKey = String(env("SUPABASE_SERVICE_ROLE_KEY") || "");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json(503, { code: "misconfigured", message: "AI usage recording is not configured." });
    }
    let url;
    try {
      url = new URL(supabaseUrl);
    } catch {
      return json(503, { code: "misconfigured", message: "AI usage recording is not configured." });
    }
    if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
      return json(503, { code: "misconfigured", message: "AI usage recording is not configured." });
    }

    const body = await readBody(request);
    if (body.error) return json(body.status, body.error);
    const payload = body.payload;
    if (!PROVIDERS.has(payload.provider)) return json(400, { code: "invalid_provider", message: "Unsupported AI provider." });
    if (!STATUSES.has(payload.status)) return json(400, { code: "invalid_status", message: "Invalid usage status." });
    if (typeof payload.model !== "string" || payload.model.length > 128) {
      return json(400, { code: "invalid_model", message: "Invalid model name." });
    }
    if (payload.prompt_tokens !== null && (!Number.isInteger(payload.prompt_tokens) || payload.prompt_tokens < 0)) {
      return json(400, { code: "invalid_usage", message: "Invalid prompt token count." });
    }
    if (payload.completion_tokens !== null && (!Number.isInteger(payload.completion_tokens) || payload.completion_tokens < 0)) {
      return json(400, { code: "invalid_usage", message: "Invalid completion token count." });
    }

    const authResponse = await safeFetch(fetchImpl, `${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: authorization }
    });
    if (!authResponse.ok || !authResponse.data?.id) {
      return json(401, { code: "unauthorized", message: "Session validation failed." });
    }

    const rpcResponse = await safeFetch(fetchImpl, `${supabaseUrl}/rest/v1/rpc/record_act_ai_usage_server`, {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        p_user_id: authResponse.data.id,
        p_provider: payload.provider,
        p_model: payload.model,
        p_status: payload.status,
        p_prompt_tokens: payload.prompt_tokens,
        p_completion_tokens: payload.completion_tokens
      })
    });
    if (!rpcResponse.ok) return json(503, { code: "usage_record_failed", message: "AI usage could not be recorded." });
    return json(200, { recorded: true });
  };
}

async function readBody(request) {
  const contentType = request.headers.get("content-type") || "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    return { status: 415, error: { code: "unsupported_media_type", message: "Content-Type must be application/json." } };
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return { status: 413, error: { code: "request_too_large", message: "Request body is too large." } };
  }
  let payload;
  try { payload = JSON.parse(text); } catch {
    return { status: 400, error: { code: "invalid_json", message: "Request body must be valid JSON." } };
  }
  const allowed = ["provider", "model", "status", "prompt_tokens", "completion_tokens"];
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || Object.keys(payload).some(key => !allowed.includes(key))) {
    return { status: 400, error: { code: "invalid_body", message: "Invalid usage payload." } };
  }
  for (const key of ["provider", "model", "status"]) if (!(key in payload)) {
    return { status: 400, error: { code: "invalid_body", message: "Usage payload is incomplete." } };
  }
  payload.prompt_tokens = payload.prompt_tokens ?? null;
  payload.completion_tokens = payload.completion_tokens ?? null;
  return { payload };
}

async function safeFetch(fetchImpl, url, options) {
  try {
    const response = await fetchImpl(url, options);
    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = null; }
    }
    return { ok: response.ok, data };
  } catch {
    return { ok: false, data: null };
  }
}

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

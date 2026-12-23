const MAX_BODY_BYTES = 4096;
const SIGNATURE_WINDOW_MS = 60_000;
const PROVIDERS = new Set(["openai", "gemini", "openrouter", "nvidia"]);
const STATUSES = new Set(["success", "provider_error", "timeout"]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createAIUsageHandler({ env, fetchImpl = fetch, now = () => Date.now() }) {
  return async function handler(request) {
    if (request.method !== "POST") return json(405, { code: "method_not_allowed", message: "Use POST." });
    const authorization = request.headers.get("authorization") || "";
    if (!/^Bearer\s+\S+$/i.test(authorization)) return json(401, { code: "unauthorized", message: "Authentication is required." });

    const supabaseUrl = String(env("SUPABASE_URL") || "").replace(/\/+$/, "");
    const anonKey = String(env("SUPABASE_ANON_KEY") || "");
    const serviceRoleKey = String(env("SUPABASE_SERVICE_ROLE_KEY") || "");
    const signingSecret = String(env("ACT_AI_USAGE_SIGNING_SECRET") || "");
    if (!supabaseUrl || !anonKey || !serviceRoleKey || signingSecret.length < 32) {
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
    const timestamp = request.headers.get("x-act-ai-timestamp") || "";
    const signature = request.headers.get("x-act-ai-signature") || "";
    if (!/^\d{10}$/.test(timestamp) || !/^[0-9a-f]{64}$/i.test(signature)
      || Math.abs(now() - Number(timestamp) * 1000) > SIGNATURE_WINDOW_MS
      || !await verifySignature(signingSecret, `${timestamp}.${body.raw}`, signature)) {
      return json(401, { code: "unauthorized", message: "Internal usage signature is missing or invalid." });
    }

    const payload = body.payload;
    if (!UUID_PATTERN.test(payload.request_id || "") || !UUID_PATTERN.test(payload.user_id || "")) {
      return json(400, { code: "invalid_identity", message: "Invalid usage identity." });
    }
    if (!PROVIDERS.has(payload.provider)) return json(400, { code: "invalid_provider", message: "Unsupported AI provider." });
    if (!STATUSES.has(payload.status)) return json(400, { code: "invalid_status", message: "Invalid usage status." });
    if (typeof payload.model !== "string" || !payload.model.trim() || payload.model.length > 128) {
      return json(400, { code: "invalid_model", message: "Invalid model name." });
    }
    if (payload.prompt_tokens !== null && (!Number.isInteger(payload.prompt_tokens) || payload.prompt_tokens < 0 || payload.prompt_tokens > 10000)) {
      return json(400, { code: "invalid_usage", message: "Invalid prompt token count." });
    }
    if (payload.completion_tokens !== null && (!Number.isInteger(payload.completion_tokens) || payload.completion_tokens < 0 || payload.completion_tokens > 600)) {
      return json(400, { code: "invalid_usage", message: "Invalid completion token count." });
    }

    const authResponse = await safeFetch(fetchImpl, `${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: authorization }
    });
    if (!authResponse.ok || !authResponse.data?.id) {
      return json(401, { code: "unauthorized", message: "Session validation failed." });
    }
    if (authResponse.data.id !== payload.user_id) {
      return json(403, { code: "identity_mismatch", message: "Usage identity does not match the ACT ID session." });
    }

    const rpcResponse = await safeFetch(fetchImpl, `${supabaseUrl}/rest/v1/rpc/record_act_ai_usage_server`, {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        p_request_id: payload.request_id,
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
  const reader = request.body?.getReader();
  if (!reader) return { status: 400, error: { code: "invalid_body", message: "Request body is required." } };
  const chunks = [];
  let byteLength = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    byteLength += value.byteLength;
    if (byteLength > MAX_BODY_BYTES) {
      await reader.cancel();
      return { status: 413, error: { code: "request_too_large", message: "Request body is too large." } };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const raw = new TextDecoder().decode(bytes);
  let payload;
  try { payload = JSON.parse(raw); } catch {
    return { status: 400, error: { code: "invalid_json", message: "Request body must be valid JSON." } };
  }
  const allowed = ["request_id", "user_id", "provider", "model", "status", "prompt_tokens", "completion_tokens"];
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || Object.keys(payload).some(key => !allowed.includes(key))) {
    return { status: 400, error: { code: "invalid_body", message: "Invalid usage payload." } };
  }
  for (const key of allowed) if (!(key in payload)) {
    return { status: 400, error: { code: "invalid_body", message: "Usage payload is incomplete." } };
  }
  return { raw, payload };
}

async function verifySignature(secret, message, supplied) {
  try {
    const key = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
    );
    const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
    let expected = "";
    for (const byte of bytes) expected += byte.toString(16).padStart(2, "0");
    let difference = 0;
    for (let i = 0; i < expected.length; i += 1) difference |= expected.charCodeAt(i) ^ supplied.toLowerCase().charCodeAt(i);
    return difference === 0;
  } catch {
    return false;
  }
}

async function safeFetch(fetchImpl, url, options) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetchImpl(url, { ...options, signal: controller.signal, redirect: "error" });
    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = null; }
    }
    return { ok: response.ok, data };
  } catch {
    return { ok: false, data: null };
  } finally {
    clearTimeout(timeout);
  }
}

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

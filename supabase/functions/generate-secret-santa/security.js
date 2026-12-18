const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_REQUEST_BYTES = 4096;

export function parseAllowedOrigins(raw) {
  if (!raw || !raw.trim()) throw new Error("ACT_APP_ORIGINS is not configured");
  const origins = new Set();
  for (const item of raw.split(",")) {
    const value = item.trim();
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error("ACT_APP_ORIGINS contains an invalid URL");
    }
    const localHttp = parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname);
    if ((!localHttp && parsed.protocol !== "https:") || parsed.origin !== value || parsed.username || parsed.password) {
      throw new Error("ACT_APP_ORIGINS must contain exact HTTPS origins (HTTP is allowed for localhost)");
    }
    origins.add(parsed.origin);
  }
  return origins;
}

export function corsHeaders(requestOrigin, allowedOrigins) {
  const headers = { "Vary": "Origin" };
  if (requestOrigin && allowedOrigins.has(requestOrigin)) {
    headers["Access-Control-Allow-Origin"] = requestOrigin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type, apikey";
    headers["Access-Control-Max-Age"] = "600";
  }
  return headers;
}

export async function parseRequestPayload(request) {
  const contentType = request.headers.get("content-type") || "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    throw Object.assign(new Error("Content-Type must be application/json"), { status: 415, code: "unsupported_media_type" });
  }

  const declaredSize = Number(request.headers.get("content-length") || 0);
  if (!Number.isFinite(declaredSize) || declaredSize < 0 || declaredSize > MAX_REQUEST_BYTES) {
    throw Object.assign(new Error("Request body is too large"), { status: 413, code: "request_too_large" });
  }
  const reader = request.body?.getReader();
  let text = "";
  if (reader) {
    const decoder = new TextDecoder();
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw Object.assign(new Error("Request body is too large"), { status: 413, code: "request_too_large" });
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  }

  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw Object.assign(new Error("Request body must be valid JSON"), { status: 400, code: "invalid_json" });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(new Error("Request body must be a JSON object"), { status: 400, code: "invalid_body" });
  }

  const allowedKeys = new Set(["eventId", "restart", "finalize", "reset"]);
  if (Object.keys(body).some(key => !allowedKeys.has(key))) {
    throw Object.assign(new Error("Request body contains an unsupported field"), { status: 400, code: "invalid_body" });
  }
  if (typeof body.eventId !== "string" || !UUID_PATTERN.test(body.eventId)) {
    throw Object.assign(new Error("eventId must be a valid UUID"), { status: 400, code: "invalid_event_id" });
  }
  for (const field of ["restart", "finalize", "reset"]) {
    if (field in body && typeof body[field] !== "boolean") {
      throw Object.assign(new Error(`${field} must be a boolean`), { status: 400, code: "invalid_action" });
    }
  }
  const actions = [body.restart === true, body.finalize === true, body.reset === true].filter(Boolean).length;
  if (actions > 1) {
    throw Object.assign(new Error("Choose only one of restart, finalize, or reset"), { status: 400, code: "conflicting_actions" });
  }
  return {
    eventId: body.eventId,
    restart: body.restart ?? false,
    finalize: body.finalize ?? false,
    reset: body.reset ?? false
  };
}

export function jsonResponse(status, payload, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

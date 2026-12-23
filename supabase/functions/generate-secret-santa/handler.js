import { corsHeaders, jsonResponse, parseAllowedOrigins, parseRequestPayload } from "./security.js";

const safeRpcMessages = [
  "Matching already exists; set restart=true to replace it",
  "Matching is finalized and cannot be changed",
  "Matching is already finalized",
  "Matching does not cover the active participant set",
  "An active participant is missing a giver assignment",
  "Matching contains an inactive giver",
  "Matching contains an inactive recipient",
  "Matching contains a self-assignment",
  "Matching violates an exclusion",
  "Generate assignments before finalizing",
  "At least two participants are required",
  "No valid matching exists for the current exclusions",
  "Finalized matching cannot be reset",
  "Matching exists; an organizer must reset it before participation can change",
  "Matching exists; an organizer must reset it before exclusions can change",
  "Both exclusion participants must be active",
  "A participant cannot exclude themselves",
  "An active participant is missing a recipient assignment",
  "Matching does not contain unique giver and recipient assignments",
  "Event is not open"
];

function safeRpcError(error) {
  const message = typeof error?.message === "string" ? error.message : "";
  if (/^Unauthorized$/.test(message)) return { status: 401, code: "unauthorized", message: "Authentication is required." };
  if (/^Forbidden$/.test(message)) return { status: 403, code: "forbidden", message: "Organizer access is required." };
  const known = safeRpcMessages.find(candidate => message.includes(candidate));
  if (known) return { status: 409, code: "matching_conflict", message: known };
  if (/^Invalid /.test(message) || /^Restart and finalize/.test(message)) {
    return { status: 400, code: "invalid_request", message };
  }
  return { status: 500, code: "operation_failed", message: "The Secret Santa operation failed." };
}

export function createHandler({ createClient, env }) {
  return async function handleSecretSanta(request) {
    let allowedOrigins = new Set();
    let originError = null;
    try {
      allowedOrigins = parseAllowedOrigins(env.get("ACT_APP_ORIGINS") || "");
    } catch (error) {
      originError = error;
    }
    const origin = request.headers.get("origin");
    const headers = corsHeaders(origin, allowedOrigins);

    if (request.method === "OPTIONS") {
      if (originError) return jsonResponse(503, { error: { code: "misconfigured", message: "CORS allowlist is not configured." } }, headers);
      if (!origin || !allowedOrigins.has(origin)) return jsonResponse(403, { error: { code: "origin_denied", message: "Origin is not allowed." } }, headers);
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== "POST") {
      return jsonResponse(405, { error: { code: "method_not_allowed", message: "Use POST." } }, headers);
    }
    if (origin && !allowedOrigins.has(origin)) {
      return jsonResponse(403, { error: { code: "origin_denied", message: "Origin is not allowed." } }, headers);
    }
    if (originError) {
      return jsonResponse(503, { error: { code: "misconfigured", message: "CORS allowlist is not configured." } }, headers);
    }

    try {
      const payload = await parseRequestPayload(request);
      const authorization = request.headers.get("authorization") || "";
      if (!/^Bearer\s+\S+$/i.test(authorization)) {
        return jsonResponse(401, { error: { code: "unauthorized", message: "Authentication is required." } }, headers);
      }

      const supabaseUrl = env.get("SUPABASE_URL");
      const anonKey = env.get("SUPABASE_ANON_KEY");
      const serviceRoleKey = env.get("SUPABASE_SERVICE_ROLE_KEY");
      if (!supabaseUrl || !anonKey || !serviceRoleKey) {
        return jsonResponse(503, { error: { code: "misconfigured", message: "Secret Santa service is not configured." } }, headers);
      }
      let endpoint;
      try {
        endpoint = new URL(supabaseUrl);
      } catch {
        return jsonResponse(503, { error: { code: "misconfigured", message: "Secret Santa service is not configured." } }, headers);
      }
      if (endpoint.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(endpoint.hostname)) {
        return jsonResponse(503, { error: { code: "misconfigured", message: "Secret Santa service is not configured." } }, headers);
      }

      const authClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authorization } } });
      const { data: userResult, error: authError } = await authClient.auth.getUser();
      if (authError || !userResult?.user) {
        return jsonResponse(401, { error: { code: "unauthorized", message: "Authentication is required." } }, headers);
      }

      const service = createClient(supabaseUrl, serviceRoleKey);
      const { data: role, error: roleError } = await service
        .from("user_roles").select("role").eq("user_id", userResult.user.id).maybeSingle();
      if (roleError) return jsonResponse(503, { error: { code: "authorization_unavailable", message: "Organizer authorization could not be checked." } }, headers);
      if (!role || !["organizer", "admin"].includes(role.role)) {
        return jsonResponse(403, { error: { code: "forbidden", message: "Organizer access is required." } }, headers);
      }

      const result = payload.reset
        ? await authClient.rpc("reset_secret_santa", { p_event_id: payload.eventId })
        : await authClient.rpc("generate_secret_santa", {
            p_event_id: payload.eventId,
            p_restart: payload.restart,
            p_finalize: payload.finalize
          });
      if (result.error) {
        const safe = safeRpcError(result.error);
        return jsonResponse(safe.status, { error: { code: safe.code, message: safe.message } }, headers);
      }
      return jsonResponse(200, { data: result.data }, headers);
    } catch (error) {
      if (Number.isInteger(error?.status) && error.status >= 400 && error.status < 500) {
        return jsonResponse(error.status, { error: { code: error.code || "invalid_request", message: error.message } }, headers);
      }
      return jsonResponse(500, { error: { code: "internal_error", message: "The Secret Santa request failed." } }, headers);
    }
  };
}

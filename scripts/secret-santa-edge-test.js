import assert from "node:assert/strict";
import { createHandler } from "../supabase/functions/generate-secret-santa/handler.js";

const eventId = "123e4567-e89b-42d3-a456-426614174000";
const allowedOrigin = "https://santa.actcollege.am";
const envValues = {
  ACT_APP_ORIGINS: `${allowedOrigin},http://localhost:8888`,
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "public-test-key",
  SUPABASE_SERVICE_ROLE_KEY: "server-only-test-key"
};

function makeHandler(overrides = {}) {
  const calls = [];
  const options = {
    user: { id: "user-1" },
    role: { role: "organizer" },
    roleError: null,
    authError: null,
    rpcResult: { data: { assignmentsCreated: 2 }, error: null },
    ...overrides
  };
  const createClient = (url, key, config) => {
    calls.push({ kind: key === envValues.SUPABASE_SERVICE_ROLE_KEY ? "service" : "user", config });
    if (key === envValues.SUPABASE_SERVICE_ROLE_KEY) {
      return {
        from(table) {
          assert.equal(table, "user_roles");
          return {
            select(columns) {
              assert.equal(columns, "role");
              return {
                eq(column, userId) {
                  assert.equal(column, "user_id");
                  assert.equal(userId, options.user?.id || "user-1");
                  return { maybeSingle: async () => ({ data: options.role, error: options.roleError }) };
                }
              };
            }
          };
        }
      };
    }
    return {
      auth: { getUser: async () => ({ data: { user: options.user }, error: options.authError }) },
      rpc: async (name, args) => {
        calls.push({ kind: "rpc", name, args });
        return options.rpcResult;
      }
    };
  };
  const env = { get: name => overrides.missingConfig?.includes(name) ? undefined : envValues[name] };
  return { handler: createHandler({ createClient, env }), calls };
}

function request({ method = "POST", body = { eventId }, origin = allowedOrigin, headers = {} } = {}) {
  const requestHeaders = { "Content-Type": "application/json", ...headers };
  if (origin) requestHeaders.Origin = origin;
  if (method !== "OPTIONS" && !("Authorization" in requestHeaders)) requestHeaders.Authorization = "Bearer user-session";
  return new Request("https://edge.example.test/generate-secret-santa", {
    method,
    headers: requestHeaders,
    body: method === "GET" || method === "OPTIONS" ? undefined : typeof body === "string" ? body : JSON.stringify(body)
  });
}

async function json(response) {
  return response.json();
}

{
  const { handler } = makeHandler();
  const preflight = await handler(request({ method: "OPTIONS" }));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), allowedOrigin);
  assert.match(preflight.headers.get("Access-Control-Allow-Headers"), /Authorization/);

  const deniedOrigin = await handler(request({ method: "OPTIONS", origin: "https://evil.example" }));
  assert.equal(deniedOrigin.status, 403);
  assert.equal(deniedOrigin.headers.get("Access-Control-Allow-Origin"), null);

  const method = await handler(request({ method: "GET" }));
  assert.equal(method.status, 405);
  assert.equal(method.headers.get("Access-Control-Allow-Origin"), allowedOrigin);
}

for (const [body, status] of [
  ["{", 400],
  [{ eventId: "not-a-uuid" }, 400],
  [{ eventId, restart: "true" }, 400],
  [{ eventId, restart: true, finalize: true }, 400],
  [{ eventId, ignored: true }, 400],
  ["x".repeat(4097), 413]
]) {
  const { handler, calls } = makeHandler();
  const response = await handler(request({ body }));
  assert.equal(response.status, status);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), allowedOrigin);
  assert.equal(calls.length, 0, "invalid payloads must not create provider clients");
}

{
  const { handler, calls } = makeHandler({ user: null });
  const response = await handler(request());
  assert.equal(response.status, 401);
  assert.equal(calls.length, 1);
}

{
  const { handler, calls } = makeHandler({ role: { role: "student" } });
  const response = await handler(request());
  assert.equal(response.status, 403);
  assert.equal(calls.some(call => call.kind === "rpc"), false);
}

{
  const { handler } = makeHandler({ roleError: { message: "database unavailable" } });
  const response = await handler(request());
  assert.equal(response.status, 503);
}

{
  const { handler, calls } = makeHandler();
  const response = await handler(request({ body: { eventId, restart: true } }));
  assert.equal(response.status, 200);
  const rpc = calls.find(call => call.kind === "rpc");
  assert.equal(rpc.name, "generate_secret_santa");
  assert.deepEqual(rpc.args, { p_event_id: eventId, p_restart: true, p_finalize: false });
  assert.equal(JSON.stringify(await json(response)).includes("server-only-test-key"), false);
}

{
  const { handler, calls } = makeHandler();
  const response = await handler(request({ body: { eventId, reset: true } }));
  assert.equal(response.status, 200);
  const rpc = calls.find(call => call.kind === "rpc");
  assert.equal(rpc.name, "reset_secret_santa");
  assert.deepEqual(rpc.args, { p_event_id: eventId });
}

{
  const { handler } = makeHandler({ rpcResult: { data: null, error: { message: "secret key leaked?" } } });
  const response = await handler(request());
  assert.equal(response.status, 500);
  const body = await json(response);
  assert.equal(JSON.stringify(body).includes("secret key"), false);
}

{
  const { handler } = makeHandler({ missingConfig: ["SUPABASE_SERVICE_ROLE_KEY"] });
  const response = await handler(request());
  assert.equal(response.status, 503);
}

console.log("Secret Santa Edge Function validation, CORS, auth, role, and RPC tests passed.");

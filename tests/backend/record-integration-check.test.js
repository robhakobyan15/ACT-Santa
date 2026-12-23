import assert from "node:assert/strict";
import { createIntegrationAuditHandler } from "../../supabase/functions/record-integration-check/handler.js";

const config = { SUPABASE_URL: "https://project.supabase.co", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "server-secret" };
const response = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status });
const request = () => new Request("https://project.supabase.co/functions/v1/record-integration-check", {
  method: "POST", headers: { authorization: "Bearer user-jwt" },
  body: JSON.stringify({ provider: "openai", status: "healthy", duration_ms: 20, http_status: 200 })
});

const handler = createIntegrationAuditHandler({ env: name => config[name], timeoutMs: 10, fetchImpl: async (url, options) => {
  assert.ok(options.signal instanceof AbortSignal, "Every Supabase call must have a cancellation deadline.");
  if (String(url).endsWith("/auth/v1/user")) return response({ id: "organizer-id" });
  if (String(url).includes("/rest/v1/user_roles?")) return response([{ role: "organizer" }]);
  if (String(url).endsWith("/rest/v1/rpc/record_act_integration_check")) return response(null);
  throw new Error("Unexpected request");
} });
assert.equal((await handler(request())).status, 200);

const hangingHandler = createIntegrationAuditHandler({ env: name => config[name], timeoutMs: 1, fetchImpl: (_url, options) => new Promise((_, reject) => {
  options.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })), { once: true });
}) });
const timedOut = await hangingHandler(request());
assert.equal(timedOut.status, 503);
assert.deepEqual(await timedOut.json(), { error: "Integration audit service is unavailable." });
console.log("Backend integration audit request deadlines and safe timeout response passed.");

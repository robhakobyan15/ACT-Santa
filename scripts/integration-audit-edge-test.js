import assert from "node:assert/strict";
import { createIntegrationAuditHandler } from "../supabase/functions/record-integration-check/handler.js";

const envValues = { SUPABASE_URL: "https://project.supabase.co", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service-secret" };
const calls = [];
let role = "organizer";
const fetchImpl = async (url, options = {}) => {
  calls.push({ url: String(url), options });
  if (String(url).endsWith("/auth/v1/user")) {
    assert.equal(options.headers.apikey, "anon");
    assert.equal(options.headers.Authorization, "Bearer organizer-jwt");
    return response({ id: "verified-user" });
  }
  if (String(url).includes("/rest/v1/user_roles?")) {
    assert.ok(String(url).includes("verified-user"));
    assert.equal(options.headers.apikey, "service-secret");
    return response([{ role }]);
  }
  if (String(url).endsWith("/rest/v1/rpc/record_act_integration_check")) {
    assert.deepEqual(JSON.parse(options.body), {
      p_provider_id: "openai", p_health_status: "healthy", p_duration_ms: 15,
      p_http_status: 200, p_checked_by: "verified-user"
    });
    return response(null);
  }
  throw new Error(`Unexpected URL ${url}`);
};
const handler = createIntegrationAuditHandler({ env: name => envValues[name], fetchImpl });
const request = (body, authorization = "Bearer organizer-jwt", method = "POST") => new Request("https://project.supabase.co/functions/v1/record-integration-check", {
  method, headers: { authorization, "content-type": "application/json" }, body: method === "POST" ? JSON.stringify(body) : undefined
});
const result = await handler(request({ provider: "openai", status: "healthy", duration_ms: 15, http_status: 200 }));
assert.equal(result.status, 200);
const resultBody = await result.json();
assert.deepEqual(resultBody, { recorded: true });
assert.equal((await handler(request({ provider: "openai", status: "healthy", duration_ms: 15, http_status: 200 }, ""))).status, 401);
assert.equal((await handler(request({ provider: "openai", status: "healthy", duration_ms: 15, http_status: 200, checked_by: "attacker" }))).status, 400);
role = "student";
assert.equal((await handler(request({ provider: "openai", status: "healthy", duration_ms: 15, http_status: 200 }))).status, 403);
assert.ok(!JSON.stringify(resultBody).includes("service-secret"), "Privileged keys must not appear in response data.");
console.log("ACT OS integration audit Edge Function identity, role, input, and actor-attribution checks passed.");

function response(body, status = 200) {
  return new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

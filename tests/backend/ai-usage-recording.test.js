import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createAIUsageHandler } from "../../supabase/functions/record-ai-usage/handler.js";

const signingSecret = "test-only-ai-usage-signing-secret-32-bytes-minimum";
const currentTime = Date.now();
const env = name => ({
  SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_ANON_KEY: "public-anon",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-test",
  ACT_AI_USAGE_SIGNING_SECRET: signingSecret
}[name]);

function payload(overrides = {}) {
  return {
    request_id: "62000000-0000-4000-8000-000000000001",
    user_id: "61000000-0000-4000-8000-000000000001",
    provider: "openai",
    model: "test-model",
    status: "success",
    prompt_tokens: 12,
    completion_tokens: 4,
    ...overrides
  };
}

function request(value = payload(), { authorization = "Bearer user-jwt", timestamp = Math.floor(currentTime / 1000), sign = true } = {}) {
  const body = typeof value === "string" ? value : JSON.stringify(value);
  const signature = sign
    ? createHmac("sha256", signingSecret).update(`${timestamp}.${body}`).digest("hex")
    : "0".repeat(64);
  return new Request("https://project.supabase.co/functions/v1/record-ai-usage", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: authorization,
      "x-act-ai-timestamp": String(timestamp),
      "x-act-ai-signature": signature
    },
    body
  });
}

function mockHandler({ userId = "61000000-0000-4000-8000-000000000001", onRpc = () => new Response(null, { status: 204 }) } = {}) {
  const calls = [];
  const handler = createAIUsageHandler({
    env,
    now: () => currentTime,
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      if (String(url).endsWith("/auth/v1/user")) {
        return new Response(JSON.stringify({ id: userId }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (String(url).endsWith("/rest/v1/rpc/record_act_ai_usage_server")) return onRpc(url, options);
      throw new Error(`Unexpected URL: ${url}`);
    }
  });
  return { handler, calls };
}

{
  const { handler, calls } = mockHandler();
  const response = await handler(request());
  assert.equal(response.status, 200);
  const responseBody = await response.text();
  assert.equal(JSON.parse(responseBody).recorded, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.headers.Authorization, "Bearer service-role-test");
  assert.equal(JSON.parse(calls[1].options.body).p_user_id, payload().user_id);
  assert.equal(JSON.parse(calls[1].options.body).p_request_id, payload().request_id);
  assert.equal(responseBody.includes("service-role-test"), false);
}

{
  const { handler, calls } = mockHandler();
  const response = await handler(request(payload(), { sign: false }));
  assert.equal(response.status, 401);
  assert.equal(calls.length, 0, "Unsigned direct callers must not reach identity or service-role RPCs.");
}

{
  const { handler, calls } = mockHandler();
  const response = await handler(request(payload({ user_id: "61000000-0000-4000-8000-000000000002" })));
  assert.equal(response.status, 403);
  assert.equal(calls.length, 1, "Identity mismatch must be rejected before the service-role RPC.");
}

{
  const { handler, calls } = mockHandler();
  const response = await handler(request(payload(), { timestamp: Math.floor(currentTime / 1000) - 120 }));
  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
}

for (const invalid of [
  payload({ provider: "unknown" }),
  payload({ status: "forged" }),
  payload({ prompt_tokens: -1 }),
  payload({ completion_tokens: 601 }),
  payload({ model: "" }),
  payload({ request_id: "not-a-uuid" })
]) {
  const { handler, calls } = mockHandler();
  const response = await handler(request(invalid));
  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
}

{
  const { handler } = mockHandler();
  const response = await handler(request(payload(), { authorization: "" }));
  assert.equal(response.status, 401);
}

console.log("AI usage recording HMAC, identity, payload, and service-role isolation tests passed.");

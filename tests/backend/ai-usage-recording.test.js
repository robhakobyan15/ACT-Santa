import assert from "node:assert/strict";
import { createAIUsageHandler } from "../../supabase/functions/record-ai-usage/handler.js";

const env = name => ({
  SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_ANON_KEY: "public-anon",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-test"
}[name]);

function request(body, authorization = "Bearer user-jwt") {
  return new Request("https://project.supabase.co/functions/v1/record-ai-usage", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: authorization },
    body: typeof body === "string" ? body : JSON.stringify(body)
  });
}

async function json(response) {
  return response.json();
}

{
  const calls = [];
  const handler = createAIUsageHandler({
    env,
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      if (String(url).endsWith("/auth/v1/user")) {
        return new Response(JSON.stringify({ id: "user-1" }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (String(url).endsWith("/rest/v1/rpc/record_act_ai_usage_server")) {
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }
  });
  const response = await handler(request({
    provider: "openai",
    model: "test-model",
    status: "success",
    prompt_tokens: 12,
    completion_tokens: 4
  }));
  assert.equal(response.status, 200);
  assert.equal((await json(response)).recorded, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.headers.Authorization, "Bearer service-role-test");
  assert.equal(JSON.parse(calls[1].options.body).p_user_id, "user-1");
  assert.equal(JSON.parse(calls[1].options.body).p_status, "success");
}

for (const payload of [
  { provider: "unknown", model: "test", status: "success", prompt_tokens: 1, completion_tokens: 1 },
  { provider: "openai", model: "test", status: "forged", prompt_tokens: 1, completion_tokens: 1 },
  { provider: "openai", model: "test", status: "success", prompt_tokens: -1, completion_tokens: 1 },
  { provider: "openai", model: "test", status: "success", prompt_tokens: null, completion_tokens: "many" }
]) {
  const handler = createAIUsageHandler({
    env,
    fetchImpl: async () => { throw new Error("Provider calls must not occur for invalid usage"); }
  });
  const response = await handler(request(payload));
  assert.equal(response.status, 400);
}

{
  const handler = createAIUsageHandler({
    env,
    fetchImpl: async () => new Response(JSON.stringify({}), { status: 401, headers: { "Content-Type": "application/json" } })
  });
  const response = await handler(request({
    provider: "gemini",
    model: "test-model",
    status: "success",
    prompt_tokens: null,
    completion_tokens: null
  }));
  assert.equal(response.status, 401);
}

console.log("AI usage recording Edge authorization and payload tests passed.");

import assert from "node:assert/strict";
import { handler } from "../netlify/functions/ai-models.js";

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };

function configure(provider = "openai") {
  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_ANON_KEY = "public-test-key";
  process.env.ACT_AI_PROVIDER = provider;
  process.env.OPENAI_API_KEY = "openai-private-test-key";
  process.env.GEMINI_API_KEY = "gemini-private-test-key";
  process.env.OPENROUTER_API_KEY = "openrouter-private-test-key";
}

function event(method = "GET") {
  return { httpMethod: method, headers: { authorization: "Bearer user-session-token" } };
}

try {
  configure();
  assert.equal((await handler(event("POST"))).statusCode, 405);
  assert.equal((await handler({ httpMethod: "GET", headers: {} })).statusCode, 401);

  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith("/auth/v1/user")) {
      assert.equal(options.headers.Authorization, "Bearer user-session-token");
      return new Response(JSON.stringify({ id: "test-user" }), { status: 200 });
    }
    assert.equal(String(url), "https://api.openai.com/v1/models");
    assert.equal(options.headers.Authorization, "Bearer openai-private-test-key");
    return new Response(JSON.stringify({ data: [
      { id: "gpt-account-model", owned_by: "test-org" },
      { id: "retired-model", shutdown_date: "2026-10-23" }
    ] }), { status: 200 });
  };
  const openai = await handler(event());
  assert.equal(openai.statusCode, 200);
  assert.deepEqual(JSON.parse(openai.body).models, [{ id: "gpt-account-model", name: "gpt-account-model", ownedBy: "test-org" }]);
  assert.equal(openai.body.includes("openai-private-test-key"), false);

  configure("gemini");
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "test-user" }), { status: 200 });
    assert.equal(String(url), "https://generativelanguage.googleapis.com/v1beta/models");
    assert.equal(options.headers["x-goog-api-key"], "gemini-private-test-key");
    return new Response(JSON.stringify({ models: [
      { name: "models/gemini-text", baseModelId: "gemini-text", displayName: "Gemini Text", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1000 },
      { name: "models/gemini-audio", supportedGenerationMethods: ["bidiGenerateContent"] }
    ] }), { status: 200 });
  };
  const gemini = await handler(event());
  assert.equal(gemini.statusCode, 200);
  assert.deepEqual(JSON.parse(gemini.body).models, [{
    id: "gemini-text", name: "Gemini Text", inputTokenLimit: 1000, outputTokenLimit: null,
    supportedMethods: ["generateContent"]
  }]);

  configure();
  delete process.env.OPENAI_API_KEY;
  assert.equal((await handler(event())).statusCode, 503);

  configure("openrouter");
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "test-user" }), { status: 200 });
    assert.equal(String(url), "https://openrouter.ai/api/v1/models");
    assert.equal(options.headers.Authorization, "Bearer openrouter-private-test-key");
    return new Response(JSON.stringify({ data: [
      { id: "test-vendor/test-model", name: "Test Model", context_length: 32768, pricing: { prompt: "0.000001", completion: "0.000002" } },
      { id: 123 }
    ] }), { status: 200 });
  };
  const openrouter = await handler(event());
  assert.equal(openrouter.statusCode, 200);
  assert.deepEqual(JSON.parse(openrouter.body).models, [{
    id: "test-vendor/test-model", name: "Test Model", contextLength: 32768,
    pricing: { prompt: "0.000001", completion: "0.000002" }
  }]);
  assert.equal(openrouter.body.includes("openrouter-private-test-key"), false);

  configure("openrouter");
  delete process.env.OPENROUTER_API_KEY;
  assert.equal((await handler(event())).statusCode, 503);

  console.log("ACT AI authenticated model-discovery tests passed.");
} finally {
  globalThis.fetch = originalFetch;
  for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
  Object.assign(process.env, originalEnv);
}

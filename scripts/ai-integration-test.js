import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { handler } from "../netlify/functions/ai-assistant.js";

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
const calls = [];

function response(data, status = 200) {
  return new Response(data === null ? null : JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function configure(provider = "openai") {
  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_ANON_KEY = "public-test-key";
  process.env.ACT_AI_USAGE_SIGNING_SECRET = "test-only-ai-usage-signing-secret-32-bytes-minimum";
  process.env.ACT_AI_PROVIDER = provider;
  process.env.ACT_AI_MODEL = provider === "openai" ? "test-openai-model" : provider === "gemini" ? "test-gemini-model" : provider === "openrouter" ? "test-openrouter-model" : "test-nvidia-model";
  process.env.ACT_AI_TIMEOUT_MS = "250";
  process.env.OPENAI_API_KEY = "private-openai-test-key";
  process.env.GEMINI_API_KEY = "private-gemini-test-key";
  process.env.OPENROUTER_API_KEY = "private-openrouter-test-key";
  process.env.NVIDIA_API_KEY = "private-nvidia-test-key";
  delete process.env.ACT_AI_FALLBACK_MODEL;
  calls.length = 0;
}

function event(message = "Suggest a safe costume", headers = {}) {
  return {
    httpMethod: "POST",
    headers: { authorization: "Bearer user-session-token", ...headers },
    body: JSON.stringify({ message })
  };
}

function installFetch(providerHandler) {
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith("/auth/v1/user")) return response({ id: "user-123" });
    if (url.endsWith("/rpc/consume_act_ai_quota")) return response(true);
    if (url.endsWith("/functions/v1/record-ai-usage")) return response({ recorded: true });
    return providerHandler(url, init);
  };
}

try {
  configure();
  globalThis.fetch = originalFetch;
  const unauthenticated = await handler({ httpMethod: "POST", headers: {}, body: "{}" });
  assert.equal(unauthenticated.statusCode, 401);

  configure();
  delete process.env.ACT_AI_MODEL;
  const unverifiedModel = await handler(event());
  assert.equal(unverifiedModel.statusCode, 503);

  configure();
  installFetch((url) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const requestBody = JSON.parse(calls.at(-1).init.body);
    assert.equal(requestBody.model, "test-openai-model");
    assert.equal(requestBody.store, false);
    return response({
      output_text: "Try a handmade snowman costume.",
      usage: { input_tokens: 31, output_tokens: 12 }
    });
  });
  const openai = await handler(event());
  assert.equal(openai.statusCode, 200);
  assert.match(openai.body, /handmade snowman/);
  const openaiRequest = calls.find(call => call.url.includes("api.openai.com"));
  assert.equal(openaiRequest.init.headers.Authorization, "Bearer private-openai-test-key");
  assert.equal(JSON.stringify(openai).includes("private-openai-test-key"), false);
  const openaiUsage = calls.find(call => call.url.endsWith("/functions/v1/record-ai-usage"));
  const openaiUsageBody = JSON.parse(openaiUsage.init.body);
  assert.deepEqual({
    user_id: openaiUsageBody.user_id,
    provider: openaiUsageBody.provider,
    model: openaiUsageBody.model,
    status: openaiUsageBody.status,
    prompt_tokens: openaiUsageBody.prompt_tokens,
    completion_tokens: openaiUsageBody.completion_tokens
  }, {
    user_id: "user-123",
    provider: "openai",
    model: "test-openai-model",
    status: "success",
    prompt_tokens: 31,
    completion_tokens: 12
  });
  assert.match(openaiUsageBody.request_id, /^[0-9a-f-]{36}$/i);
  const timestamp = openaiUsage.init.headers["x-act-ai-timestamp"];
  assert.equal(openaiUsage.init.headers["x-act-ai-signature"], createHmac("sha256", process.env.ACT_AI_USAGE_SIGNING_SECRET)
    .update(`${timestamp}.${openaiUsage.init.body}`).digest("hex"));
  const quotaCall = calls.find(call => call.url.endsWith("/rpc/consume_act_ai_quota"));
  assert.deepEqual(JSON.parse(quotaCall.init.body), {}, "The database owns quota limits; callers cannot provide a limit.");

  configure("gemini");
  installFetch((url) => {
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/models/test-gemini-model:generateContent");
    assert.equal(calls.at(-1).init.headers["x-goog-api-key"], "private-gemini-test-key");
    assert.equal(url.includes("private-gemini-test-key"), false);
    return response({
      candidates: [{ content: { parts: [{ text: "A festive elf look." }] } }],
      usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 8 }
    });
  });
  const gemini = await handler(event());
  assert.equal(gemini.statusCode, 200);
  assert.match(gemini.body, /festive elf/);

  configure("openrouter");
  installFetch((url, init) => {
    assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(init.headers.Authorization, "Bearer private-openrouter-test-key");
    const requestBody = JSON.parse(init.body);
    assert.equal(requestBody.model, "test-openrouter-model");
    assert.equal(requestBody.messages[0].role, "system");
    assert.equal(requestBody.messages[1].content, "Suggest a safe costume");
    assert.equal(typeof requestBody.max_tokens, "number");
    return response({
      model: "test-openrouter-model:actual-reported",
      choices: [{ message: { content: "A reindeer costume works well." } }],
      usage: { prompt_tokens: 15, completion_tokens: 9 }
    });
  });
  const openrouter = await handler(event());
  assert.equal(openrouter.statusCode, 200);
  assert.match(openrouter.body, /reindeer/);
  assert.match(openrouter.body, /test-openrouter-model:actual-reported/, "Usage must record the provider-reported model.");
  assert.equal(JSON.stringify(openrouter).includes("private-openrouter-test-key"), false);
  const openrouterUsage = calls.find(call => call.url.endsWith("/functions/v1/record-ai-usage"));
  assert.deepEqual({
    provider: openrouterUsage && JSON.parse(openrouterUsage.init.body).provider,
    model: openrouterUsage && JSON.parse(openrouterUsage.init.body).model,
    prompt_tokens: openrouterUsage && JSON.parse(openrouterUsage.init.body).prompt_tokens,
    completion_tokens: openrouterUsage && JSON.parse(openrouterUsage.init.body).completion_tokens
  }, {
    provider: "openrouter",
    model: "test-openrouter-model:actual-reported",
    prompt_tokens: 15,
    completion_tokens: 9
  });

  configure("nvidia");
  installFetch((url, init) => {
    assert.equal(url, "https://integrate.api.nvidia.com/v1/chat/completions");
    assert.equal(init.headers.Authorization, "Bearer private-nvidia-test-key");
    const requestBody = JSON.parse(init.body);
    assert.equal(requestBody.model, "test-nvidia-model");
    assert.equal(requestBody.messages[0].role, "system");
    assert.equal(requestBody.messages[1].content, "Suggest a safe costume");
    assert.equal(typeof requestBody.max_tokens, "number");
    return response({
      model: "test-nvidia-model:actual-reported",
      choices: [{ message: { content: "A NVIDIA-themed costume." } }],
      usage: { prompt_tokens: 18, completion_tokens: 11 }
    });
  });
  const nvidia = await handler(event());
  assert.equal(nvidia.statusCode, 200);
  assert.match(nvidia.body, /NVIDIA-themed/);
  assert.match(nvidia.body, /test-nvidia-model:actual-reported/, "Usage must record the provider-reported model.");
  assert.equal(JSON.stringify(nvidia).includes("private-nvidia-test-key"), false);
  const nvidiaUsage = calls.find(call => call.url.endsWith("/functions/v1/record-ai-usage"));
  assert.deepEqual({
    provider: nvidiaUsage && JSON.parse(nvidiaUsage.init.body).provider,
    model: nvidiaUsage && JSON.parse(nvidiaUsage.init.body).model,
    prompt_tokens: nvidiaUsage && JSON.parse(nvidiaUsage.init.body).prompt_tokens,
    completion_tokens: nvidiaUsage && JSON.parse(nvidiaUsage.init.body).completion_tokens
  }, {
    provider: "nvidia",
    model: "test-nvidia-model:actual-reported",
    prompt_tokens: 18,
    completion_tokens: 11
  });

  configure("openrouter");
  installFetch((url, init) => {
    assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
    return response({ error: { message: "insufficient credits" } }, 402);
  });
  const creditFailure = await handler(event());
  assert.equal(creditFailure.statusCode, 502);
  const failureUsage = calls.find(call => call.url.endsWith("/functions/v1/record-ai-usage"));
  assert.equal(JSON.parse(failureUsage.init.body).status, "provider_error");

  configure();
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith("/auth/v1/user")) return response({ id: "user-123" });
    if (url.endsWith("/rpc/consume_act_ai_quota")) return response(false);
    if (url.endsWith("/functions/v1/record-ai-usage")) return response({ recorded: true });
    throw new Error(`Provider must not be called: ${url}`);
  };
  const rateLimited = await handler(event());
  assert.equal(rateLimited.statusCode, 429);
  assert.equal(calls.some(call => call.url.includes("api.openai.com")), false);

  configure();
  let aborted = false;
  installFetch((url, init) => {
    if (!url.includes("api.openai.com")) throw new Error(`Unexpected request: ${url}`);
    return new Promise((resolve, reject) => {
      init.signal.addEventListener("abort", () => {
        aborted = true;
        reject(new DOMException("Aborted", "AbortError"));
      }, { once: true });
    });
  });
  const timeout = await handler(event());
  assert.equal(timeout.statusCode, 504);
  assert.equal(aborted, true);
  const timeoutUsage = calls.find(call => call.url.endsWith("/functions/v1/record-ai-usage"));
  assert.equal(JSON.parse(timeoutUsage.init.body).status, "timeout");

  configure();
  process.env.ACT_AI_FALLBACK_MODEL = "test-fallback-model";
  let modelAttempts = 0;
  installFetch((url, init) => {
    if (!url.includes("api.openai.com")) throw new Error(`Unexpected request: ${url}`);
    modelAttempts += 1;
    const requestBody = JSON.parse(init.body);
    if (modelAttempts === 1) {
      assert.equal(requestBody.model, "test-openai-model");
      return response({ error: "model unavailable" }, 404);
    }
    assert.equal(requestBody.model, "test-fallback-model");
    return response({ output_text: "Fallback response", usage: { input_tokens: 4, output_tokens: 6 } });
  });
  const fallback = await handler(event());
  assert.equal(fallback.statusCode, 200);
  assert.equal(modelAttempts, 2);

  configure("openai");
  process.env.ACT_AI_FALLBACK_PROVIDER = "gemini";
  process.env.ACT_AI_FALLBACK_MODEL = "test-gemini-fallback";
  installFetch((url, init) => {
    if (url.includes("api.openai.com")) return response({ error: "model unavailable" }, 404);
    if (url.includes("generativelanguage.googleapis.com")) {
      assert.equal(init.headers["x-goog-api-key"], "private-gemini-test-key");
      const requestBody = JSON.parse(init.body);
      assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/models/test-gemini-fallback:generateContent");
      assert.equal(requestBody.contents[0].parts[0].text, "Suggest a safe costume");
      return response({
        candidates: [{ content: { parts: [{ text: "Explicit fallback reply." }] } }],
        usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 4 }
      });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  const crossFallback = await handler(event());
  assert.equal(crossFallback.statusCode, 200);
  assert.match(crossFallback.body, /Explicit fallback reply/);

  configure("openai");
  process.env.ACT_AI_FALLBACK_PROVIDER = "gemini";
  delete process.env.GEMINI_API_KEY;
  const unconfiguredFallback = await handler(event());
  assert.equal(unconfiguredFallback.statusCode, 503);
  assert.equal(calls.some(call => call.url.includes("api.openai.com")), false, "An unconfigured fallback must not trigger paid provider calls.");

  console.log("ACT AI mocked integration/security tests passed.");
} finally {
  globalThis.fetch = originalFetch;
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
}

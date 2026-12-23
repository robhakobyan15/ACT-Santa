// Verifies configured ACT AI model identifiers against the provider account.
// Read-only. Never prints a key, and never claims a model is available unless the
// provider actually returned it. Without a key this reports BLOCKED and exits 0.
const provider = (process.env.ACT_AI_PROVIDER || "").toLowerCase();

const providers = {
  openai: {
    envKey: "OPENAI_API_KEY",
    modelEnv: ["ACT_AI_MODEL", "ACT_AI_FALLBACK_MODEL"],
    endpoint: "https://api.openai.com/v1/models",
    headers: apiKey => ({ Authorization: `Bearer ${apiKey}` }),
    ids: data => (Array.isArray(data?.data) ? data.data : []).map(model => model?.id)
  },
  gemini: {
    envKey: "GEMINI_API_KEY",
    modelEnv: ["ACT_AI_MODEL", "ACT_AI_FALLBACK_MODEL"],
    endpoint: "https://generativelanguage.googleapis.com/v1beta/models",
    headers: apiKey => ({ "x-goog-api-key": apiKey }),
    ids: data => (Array.isArray(data?.models) ? data.models : [])
      .map(model => {
        const base = typeof model?.baseModelId === "string" && model.baseModelId
          ? model.baseModelId
          : String(model?.name || "").replace(/^models\//, "");
        const methods = Array.isArray(model?.supportedGenerationMethods) ? model.supportedGenerationMethods : [];
        return methods.includes("generateContent") && base ? base : null;
      })
      .filter(Boolean)
  },
  openrouter: {
    envKey: "OPENROUTER_API_KEY",
    modelEnv: ["OPENROUTER_MODEL", "OPENROUTER_FALLBACK_MODEL", "ACT_AI_MODEL", "ACT_AI_FALLBACK_MODEL"],
    endpoint: "https://openrouter.ai/api/v1/models",
    headers: apiKey => ({ Authorization: `Bearer ${apiKey}` }),
    ids: data => (Array.isArray(data?.data) ? data.data : []).map(model => model?.id)
  },
  nvidia: {
    envKey: "NVIDIA_API_KEY",
    modelEnv: ["NVIDIA_MODEL", "NVIDIA_FALLBACK_MODEL", "ACT_AI_MODEL", "ACT_AI_FALLBACK_MODEL"],
    endpoint: "https://integrate.api.nvidia.com/v1/models",
    headers: apiKey => ({ Authorization: `Bearer ${apiKey}` }),
    ids: data => (Array.isArray(data?.data) ? data.data : []).map(model => model?.id)
  }
};

if (!provider) {
  console.log("BLOCKED: ACT_AI_PROVIDER is not set, so no provider account was queried.");
  process.exit(0);
}
const config = providers[provider];
if (!config) {
  console.log(`BLOCKED: unsupported ACT_AI_PROVIDER "${provider}".`);
  process.exit(0);
}

const apiKey = process.env[config.envKey];
if (!apiKey) {
  console.log(`BLOCKED: no key. Set ${config.envKey} in the server environment, then rerun this script.`);
  process.exit(0);
}

const configured = config.modelEnv
  .map(name => ({ name, value: process.env[name]?.trim() || "" }))
  .filter(entry => entry.value);
if (!configured.length) {
  console.log(`BLOCKED: no model configured for ${provider}. Set one of ${config.modelEnv.join(", ")}.`);
  process.exit(0);
}

const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(), 15_000);
try {
  const response = await fetch(config.endpoint, {
    method: "GET",
    headers: config.headers(apiKey),
    signal: controller.signal,
    redirect: "error"
  });
  if (!response.ok) {
    console.log(`BLOCKED: ${provider} model list returned HTTP ${response.status}. No model availability was verified.`);
    process.exit(0);
  }
  const available = new Set(config.ids(await response.json()));
  if (!available.size) {
    console.log(`BLOCKED: ${provider} returned an empty model list. No model availability was verified.`);
    process.exit(0);
  }
  let verified = 0;
  for (const entry of configured) {
    const found = available.has(entry.value);
    if (found) verified += 1;
    console.log(`${found ? "VERIFIED" : "MISSING"}: ${provider} ${entry.name}=${entry.value}`);
  }
  console.log(
    verified === configured.length
      ? `PASS: all ${configured.length} configured ${provider} model IDs exist in the account model list.`
      : `FAIL: ${configured.length - verified} of ${configured.length} configured ${provider} model IDs are unavailable.`
  );
} catch (error) {
  console.log(`BLOCKED: ${provider} model list request failed (${error?.name || "error"}).`);
} finally {
  clearTimeout(timeout);
}

export async function handler(event) {
  if (event.httpMethod !== "GET") return json(405, { error: "Method not allowed." });
  const authorization = event.headers?.authorization || event.headers?.Authorization;
  if (!/^Bearer\s+\S+$/i.test(authorization || "")) return json(401, { error: "Sign in to inspect ACT AI models." });
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) {
    return json(503, { error: "ACT AI authentication is not configured." });
  }

  const auth = await request(`${process.env.SUPABASE_URL}/auth/v1/user`, {
    method: "GET",
    headers: { apikey: process.env.SUPABASE_ANON_KEY, Authorization: authorization }
  });
  if (!auth.ok || !auth.data?.id) return json(401, { error: "Session validation failed." });

  const provider = (process.env.ACT_AI_PROVIDER || "openai").toLowerCase();
  if (!new Set(["openai", "gemini", "openrouter", "nvidia"]).has(provider)) return json(503, { error: "Unsupported ACT AI provider." });
  const apiKey = process.env[
    provider === "openai" ? "OPENAI_API_KEY" : provider === "gemini" ? "GEMINI_API_KEY" : provider === "openrouter" ? "OPENROUTER_API_KEY" : "NVIDIA_API_KEY"
  ];
  if (!apiKey) return json(503, { error: "The selected ACT AI provider is not configured." });

  const models = provider === "openai"
    ? await request("https://api.openai.com/v1/models", {
        method: "GET",
        headers: { Authorization: `Bearer ${apiKey}` }
      })
    : provider === "gemini"
      ? await request("https://generativelanguage.googleapis.com/v1beta/models", {
          method: "GET",
          headers: { "x-goog-api-key": apiKey }
        })
      : provider === "openrouter"
        ? await request("https://openrouter.ai/api/v1/models", {
            method: "GET",
            headers: { Authorization: `Bearer ${apiKey}` }
          })
        : await request("https://integrate.api.nvidia.com/v1/models", {
            method: "GET",
            headers: { Authorization: `Bearer ${apiKey}` }
          });
  if (!models.ok) return json(502, { error: "ACT AI model discovery failed." });

  const available = provider === "openai"
    ? (models.data?.data || []).filter(model => isActiveOpenAIModel(model)).map(model => ({
        id: model.id,
        name: model.id,
        ownedBy: typeof model.owned_by === "string" ? model.owned_by : null
      }))
    : provider === "openrouter"
      ? (Array.isArray(models.data?.data) ? models.data.data : [])
          .filter(model => typeof model?.id === "string" && model.id)
          .map(model => ({
            id: model.id,
            name: typeof model.name === "string" && model.name ? model.name : model.id,
            contextLength: Number.isInteger(model.context_length) ? model.context_length : null,
            pricing: model.pricing && typeof model.pricing === "object"
              ? {
                  prompt: typeof model.pricing.prompt === "string" ? model.pricing.prompt : null,
                  completion: typeof model.pricing.completion === "string" ? model.pricing.completion : null
                }
              : null
          }))
      : provider === "nvidia"
        ? (Array.isArray(models.data?.data) ? models.data.data : [])
            .filter(model => typeof model?.id === "string" && model.id)
            .map(model => ({
              id: model.id,
              name: typeof model.name === "string" && model.name ? model.name : model.id,
              contextLength: Number.isInteger(model.context_length) ? model.context_length : null,
              pricing: model.pricing && typeof model.pricing === "object"
                ? {
                    prompt: typeof model.pricing.prompt === "string" ? model.pricing.prompt : null,
                    completion: typeof model.pricing.completion === "string" ? model.pricing.completion : null
                  }
                : null
            }))
        : (models.data?.models || [])
          .filter(model => Array.isArray(model.supportedGenerationMethods)
            && model.supportedGenerationMethods.includes("generateContent"))
          .map(model => ({
            id: typeof model.baseModelId === "string" && model.baseModelId
              ? model.baseModelId
              : String(model.name || "").replace(/^models\//, ""),
            name: typeof model.displayName === "string" ? model.displayName : model.name,
            inputTokenLimit: Number.isInteger(model.inputTokenLimit) ? model.inputTokenLimit : null,
            outputTokenLimit: Number.isInteger(model.outputTokenLimit) ? model.outputTokenLimit : null,
            supportedMethods: model.supportedGenerationMethods
          }))
          .filter(model => model.id);

  return json(200, { provider, models: available });
}

function isActiveOpenAIModel(model) {
  if (typeof model?.id !== "string") return false;
  if (!model.shutdown_date) return true;
  const shutdownTime = Date.parse(model.shutdown_date);
  return Number.isFinite(shutdownTime) && shutdownTime > Date.now();
}

async function request(url, options) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    return { ok: response.ok, data };
  } catch {
    return { ok: false, data: null };
  } finally {
    clearTimeout(timeout);
  }
}

function json(statusCode, payload) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: JSON.stringify(payload)
  };
}

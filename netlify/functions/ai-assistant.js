const usageWindow = new Map();

export async function handler(event) {
  if (event.httpMethod !== "POST") {
    return json(405, { error: "Method not allowed" });
  }

  const authorization = event.headers?.authorization;
  if (!authorization) return json(401, { error: "Sign in to use ACT AI." });
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) {
    return json(503, { error: "Authentication service is not configured." });
  }

  const authResponse = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: authorization, apikey: process.env.SUPABASE_ANON_KEY }
  });
  if (!authResponse.ok) return json(401, { error: "Invalid session." });
  const user = await authResponse.json();
  if (!user?.id) return json(401, { error: "Invalid session." });

  const now = Date.now();
  const usage = usageWindow.get(user.id) || { count: 0, resetAt: now + 60_000 };
  if (now >= usage.resetAt) {
    usage.count = 0;
    usage.resetAt = now + 60_000;
  }
  if (usage.count >= 10) return json(429, { error: "ACT AI usage limit reached. Try again shortly." });
  usage.count += 1;
  usageWindow.set(user.id, usage);

  const provider = (process.env.ACT_AI_PROVIDER || "openai").toLowerCase();
  const apiKey = provider === "gemini" ? process.env.GEMINI_API_KEY : process.env.OPENAI_API_KEY;
  if (!apiKey) return json(503, { error: "ACT AI is not configured yet." });

  try {
    const { message } = JSON.parse(event.body || "{}");
    if (!message || typeof message !== "string" || message.length > 500) {
      return json(400, { error: "Invalid message." });
    }

    const rules = "ACT Christmas Party rules: costume required; no real weapons; no full face coverings; no costumes that mock or offend people.";
    let reply;
    if (provider === "gemini") {
      const model = process.env.ACT_AI_MODEL || "gemini-1.5-flash";
      const response = await withTimeout(fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: `You are ACT AI. ${rules} Evaluate concepts, never bodies or physical appearance.` }] },
            contents: [{ role: "user", parts: [{ text: message }] }],
            generationConfig: { maxOutputTokens: 300 }
          })
        }
      ));
      if (!response.ok) return json(502, { error: "The AI provider is unavailable." });
      const payload = await response.json();
      reply = payload.candidates?.[0]?.content?.parts?.[0]?.text;
    } else {
      const response = await withTimeout(fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: process.env.ACT_AI_MODEL || "gpt-4o-mini",
          messages: [
            { role: "system", content: `You are ACT AI. ${rules} Evaluate concepts, never bodies or physical appearance.` },
            { role: "user", content: message }
          ],
          max_tokens: 300
        })
      }));
      if (!response.ok) return json(502, { error: "The AI provider is unavailable." });
      const payload = await response.json();
      reply = payload.choices?.[0]?.message?.content;
    }
    return json(200, { reply: reply || "I could not prepare a response." });
  } catch (_) {
    return json(400, { error: "The request could not be completed." });
  }
}

function json(statusCode, body) {
  return { statusCode, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(body) };
}

async function withTimeout(promise) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("AI provider timeout")), 20_000);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

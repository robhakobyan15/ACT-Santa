exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ error: "Method not allowed" }) };
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return { statusCode: 503, body: JSON.stringify({ error: "ACT AI is not configured yet." }) };
  }

  try {
    const { message } = JSON.parse(event.body || "{}");
    if (!message || typeof message !== "string" || message.length > 500) {
      return { statusCode: 400, body: JSON.stringify({ error: "Invalid message." }) };
    }

    const rules = `ACT Christmas Party dress-code rules: costume required; no real weapons; no full face coverings; no costumes that mock or offend people. Secret Santa assignments are private.`;
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.ACT_AI_MODEL || "gpt-4o-mini",
        messages: [
          { role: "system", content: `You are ACT AI. Answer only from event facts and published dress-code rules. ${rules}` },
          { role: "user", content: message }
        ],
        max_tokens: 300
      })
    });
    if (!response.ok) {
      return { statusCode: 502, body: JSON.stringify({ error: "The AI provider is unavailable." }) };
    }
    const payload = await response.json();
    return {
      statusCode: 200,
      body: JSON.stringify({ reply: payload.choices?.[0]?.message?.content || "I could not prepare a response." })
    };
  } catch (_) {
    return { statusCode: 400, body: JSON.stringify({ error: "Invalid request." }) };
  }
};

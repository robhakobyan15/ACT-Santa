export async function handler() {
  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: JSON.stringify({
      service: "act-santa",
      status: "ok",
      timestamp: new Date().toISOString()
    })
  };
}

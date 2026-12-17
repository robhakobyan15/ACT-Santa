import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile("index.html", "utf8");
for (const section of ["secret-santa", "ai-assistant", "dress", "application-launcher", "admin"]) {
  assert.ok(html.includes(section), `Missing section or id: ${section}`);
}
assert.ok(!/SUPABASE_SERVICE_ROLE_KEY\s*=|OPENAI_API_KEY\s*=/.test(html), "Secret key assigned in frontend");

const migration = await readFile("supabase/migrations/20261216_001_act_santa.sql", "utf8");
assert.ok(migration.includes("enable row level security"));
assert.ok(migration.includes("check (giver_id <> recipient_id)"));
assert.ok(migration.includes("unique(event_id, recipient_id)"));
assert.ok(migration.includes("dress-submissions"));

const hardening = await readFile("supabase/migrations/20261217_002_security_hardening.sql", "utf8");
assert.ok(hardening.includes("dress submissions owner edit pending"));
assert.ok(hardening.includes("Matching is finalized and cannot be restarted"));
assert.ok(hardening.includes("revoke insert, update, delete on public.user_roles"));

const features = await readFile("supabase/migrations/20261217_003_act_santa_features.sql", "utf8");
assert.ok(features.includes("secret santa recipient wishlists"));
assert.ok(features.includes("secret santa recipient profile"));
assert.ok(features.includes("integration_registry"));

const functionSource = await readFile("supabase/functions/generate-secret-santa/index.ts", "utf8");
assert.ok(functionSource.includes("generate_secret_santa"));
assert.ok(functionSource.includes('p_finalize'));

const aiSource = await readFile("netlify/functions/ai-assistant.js", "utf8");
assert.ok(aiSource.includes("export async function handler"));
assert.ok(aiSource.includes("authorization"));
assert.ok(aiSource.includes("10"));

console.log("ACT Santa source tests passed.");

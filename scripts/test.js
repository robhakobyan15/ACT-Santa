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

const functionSource = await readFile("supabase/functions/generate-secret-santa/index.ts", "utf8");
assert.ok(functionSource.includes('["organizer", "admin"].includes(role.role)'));

console.log("ACT Santa source tests passed.");

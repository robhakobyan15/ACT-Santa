import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import vm from "node:vm";

execFileSync(process.execPath, ["scripts/build.js"], {
  env: {
    ...process.env,
    ACT_BUILD_OUTPUT: "test",
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_ANON_KEY: "test-anon-key"
  }
});
const generatedConfig = await readFile(".act-build-test/act-config.js", "utf8");
assert.ok(generatedConfig.includes("\n"), "generated ACT config must contain real newlines");
assert.ok(!generatedConfig.includes("\\n"), "generated ACT config must not contain escaped newline text");
const generatedWindow = {};
vm.runInNewContext(generatedConfig, { window: generatedWindow });
assert.deepEqual(JSON.parse(JSON.stringify(generatedWindow.ACT_CONFIG)), {
  supabaseUrl: "https://example.supabase.co",
  supabaseAnonKey: "test-anon-key"
});
execFileSync(process.execPath, ["--check", ".act-build-test/act-config.js"]);
await rm(".act-build-test", { recursive: true, force: true });

const html = await readFile("index.html", "utf8");
for (const section of ["secret-santa", "ai-assistant", "dress", "application-launcher", "admin"]) {
  assert.ok(html.includes(section), `Missing section or id: ${section}`);
}
assert.ok(!/SUPABASE_SERVICE_ROLE_KEY\s*=|OPENAI_API_KEY\s*=/.test(html), "Secret key assigned in frontend");
for (const [, script] of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
  if (script.trim()) assert.doesNotThrow(() => new Function(script), "Inline browser script must parse");
}
const rankingClient = html.slice(html.indexOf("async function persistPicks"), html.indexOf("function toggleFav"));
assert.ok(rankingClient.includes("window.ACT_SUPABASE.rpc(\"save_dress_priorities\""));
assert.ok(!/\bsupabase\b/.test(rankingClient), "Ranking persistence must use its initialized Supabase client");
assert.ok(
  (html.includes('image_path: imagePath') || html.includes("personal_image_path: paths.personal_image_path"))
  && html.includes("personal_image_path: paths.personal_image_path")
  && html.includes("inspiration_image_path: paths.inspiration_image_path"),
  "Dress submissions must persist legacy and separated personal/inspiration image paths"
);
assert.ok(html.includes('client.from("dress_favorites").insert'), "Catalog favorites must persist");
assert.ok(html.includes('supabase.rpc("get_my_santa_recipient"'));
assert.ok(!html.includes('.from("santa_assignments")'), "Browser must not read assignment rows");
assert.ok(!html.includes("actesportsru.netlify.app"), "Do not assign the identity-conflicting Netlify URL to ACT Esports");
assert.ok(html.includes("data-action=\"submissions\""), "Dress moderation workspace must be present");
assert.ok(html.includes("data-action=\"participants\""), "Participant workspace must be present");

const migration = await readFile("supabase/migrations/20261216000001_act_santa.sql", "utf8");
assert.ok(migration.includes("enable row level security"));
assert.ok(migration.includes("check (giver_id <> recipient_id)"));
assert.ok(migration.includes("unique(event_id, recipient_id)"));
assert.ok(migration.includes("dress-submissions"));

const hardening = await readFile("supabase/migrations/20261217000002_security_hardening.sql", "utf8");
assert.ok(hardening.includes("dress submissions owner edit pending"));
assert.ok(hardening.includes("Matching is finalized and cannot be restarted"));
assert.ok(hardening.includes("revoke insert, update, delete on public.user_roles"));

const features = await readFile("supabase/migrations/20261217000003_act_santa_features.sql", "utf8");
assert.ok(features.includes("secret santa recipient wishlists"));
assert.ok(features.includes("secret santa recipient profile"));
assert.ok(features.includes("integration_registry"));

const defects = await readFile("supabase/migrations/20261217000004_registration_privacy_preferences.sql", "utf8");
assert.ok(defects.includes("revoke insert, update, delete on public.event_registrations from authenticated"));
assert.ok(defects.includes("register_for_event"));
assert.ok(defects.includes("review_event_registration"));
assert.ok(defects.includes("get_my_santa_recipient"));
assert.ok(defects.includes("save_dress_priorities"));
assert.ok(defects.includes("consume_act_ai_quota"));
assert.ok(defects.includes("record_act_ai_usage"));
assert.ok(!defects.includes("create policy \"secret santa recipient profile\""));
assert.ok(defects.includes("drop policy if exists \"secret santa recipient profile\""));
assert.ok(!defects.includes('create policy "registrations owner write"'));
assert.ok(defects.includes("v_user_id uuid := auth.uid()"));
assert.ok(defects.includes("nullif(trim(p_comment), ''), 'pending'"));
assert.ok(defects.includes("registration.full_name is distinct from excluded.full_name"));
assert.ok(defects.includes("then 'pending'"));
assert.ok(!/on conflict[\s\S]*?status\s*=\s*excluded\.status/i.test(defects));
assert.ok(defects.includes("if auth.uid() is null or not public.is_admin()"));
assert.ok(defects.includes("'full_name', coalesce(profile.full_name"));

const dressImageMigration = await readFile("supabase/migrations/20261221000008_dress_submission_image_paths.sql", "utf8");
assert.ok(dressImageMigration.includes("personal_image_path"));
assert.ok(dressImageMigration.includes("inspiration_image_path"));
assert.ok(dressImageMigration.includes("grant update (title, description, collection, image_path, personal_image_path, inspiration_image_path)"));

const giftHardeningMigration = await readFile("supabase/migrations/20261221000010_santa_gift_details_hardening.sql", "utf8");
assert.ok(giftHardeningMigration.includes("status = 'published'"));
assert.ok(giftHardeningMigration.includes("Gift details cannot change after matching finalization"));
assert.ok(giftHardeningMigration.includes("v_server_limit integer := 10"));
assert.ok(giftHardeningMigration.includes("record_act_ai_usage_server"));
assert.ok(giftHardeningMigration.includes("revoke all on function public.record_act_ai_usage(text, text, text, integer, integer)"));
assert.ok(giftHardeningMigration.includes("allowed_mime_types"));
assert.ok(giftHardeningMigration.includes("10485760"));

const aiQuotaStorageMigration = await readFile("supabase/migrations/20261221000011_ai_quota_and_storage_hardening.sql", "utf8");
assert.ok(aiQuotaStorageMigration.includes("create or replace function public.consume_act_ai_quota()"));
assert.ok(aiQuotaStorageMigration.includes("v_user_count <= 10 and v_global_count <= 300"));
assert.ok(aiQuotaStorageMigration.includes("revoke all on public.dress_priorities from public, anon, authenticated"));
assert.ok(aiQuotaStorageMigration.includes("event_registrations_user_created_idx"));
assert.ok(aiQuotaStorageMigration.includes("storage.filename(name)"));

const adminMigration = await readFile("supabase/migrations/20261217000005_admin_management.sql", "utf8");
assert.ok(adminMigration.includes("profiles organizer read"));
assert.ok(adminMigration.includes("santa participant organizer read"));
assert.ok(adminMigration.includes("public.is_admin()"));

const healthSource = await readFile("netlify/functions/health.js", "utf8");
assert.ok(healthSource.includes("statusCode: 200"));
assert.ok(healthSource.includes("act-santa"));

const functionSource = await readFile("supabase/functions/generate-secret-santa/handler.js", "utf8");
assert.ok(functionSource.includes('"generate_secret_santa"'));
assert.ok(functionSource.includes("p_finalize"));

const aiSource = await readFile("netlify/functions/ai-assistant.js", "utf8");
assert.ok(aiSource.includes("export async function handler"));
assert.ok(aiSource.includes("/v1/responses"));
assert.ok(aiSource.includes("x-goog-api-key"));
assert.ok(aiSource.includes("consume_act_ai_quota"));
assert.ok(aiSource.includes("AbortController"));
assert.ok(!aiSource.includes("?key="));

console.log("ACT Santa source tests passed.");

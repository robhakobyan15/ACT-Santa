import { readdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";

const migrations = readdirSync("supabase/migrations")
  .filter(file => /^\d.*\.sql$/.test(file))
  .sort();
assert.ok(migrations.length >= 11, "Expected the numbered migration set");

// Every migration must carry a unique full 14-digit timestamp prefix. The Supabase CLI keys
// schema_migrations.version from the leading digits, so two files sharing a shorter prefix
// collide with "duplicate key value violates unique constraint schema_migrations_pkey".
// A 14-digit prefix also guarantees lexical filename order equals migration order.
const versions = new Map();
for (const file of migrations) {
  const version = /^(\d{14})_/.exec(file)?.[1];
  assert.ok(version, `${file} must start with a full 14-digit timestamp prefix`);
  const existing = versions.get(version);
  assert.equal(existing, undefined, `Migration version ${version} is used by both ${existing} and ${file}`);
  versions.set(version, file);
}
assert.deepEqual(
  migrations.map(file => /^\d{14}/.exec(file)[0]),
  migrations.map(file => /^\d{14}/.exec(file)[0]).sort(),
  "Migration filenames must sort into the intended execution order"
);

const destructive = /\b(drop\s+table\b|truncate\s+table\b|delete\s+from\s+\w+\s*;)/i;
for (const file of migrations) {
  const sql = readFileSync(`supabase/migrations/${file}`, "utf8");
  assert.doesNotMatch(sql, destructive, `${file} contains an unsafe broad destructive statement`);
  assert.doesNotMatch(sql, /supabase\.co\/[^;]*service[_-]?role/i, `${file} contains a live service-role URL`);
}

const latest = readFileSync("supabase/migrations/20261221000010_santa_gift_details_hardening.sql", "utf8");
assert.match(latest, /Event is not open for gift details/);
assert.match(latest, /Gift details cannot change after matching finalization/);
assert.match(latest, /record_act_ai_usage_server/);
assert.match(latest, /allowed_mime_types/);
assert.match(latest, /10485760/);

const quotaAndStorage = readFileSync("supabase/migrations/20261221000011_ai_quota_and_storage_hardening.sql", "utf8");
assert.match(quotaAndStorage, /create or replace function public\.consume_act_ai_quota\(\)/);
assert.match(quotaAndStorage, /v_user_count <= 10 and v_global_count <= 300/);
assert.match(quotaAndStorage, /ai_usage_request_id_unique/);
assert.match(quotaAndStorage, /event_registrations_user_created_idx/);
assert.match(quotaAndStorage, /storage\.filename\(name\)/);

const matchingHardening = readFileSync(
  "supabase/migrations/20261217000002_security_hardening.sql",
  "utf8"
);
assert.doesNotMatch(
  matchingHardening,
  /jsonb_build_object\('finalized', true\);\s*end;/,
  "Migration 002 must close its PL/pgSQL IF block with END IF"
);
assert.match(quotaAndStorage, /drop function if exists public\.consume_act_ai_quota\(integer\)/);
assert.doesNotMatch(
  quotaAndStorage,
  /create or replace function public\.consume_act_ai_quota\(p_limit integer/,
  "Migration 011 must not restore the caller-controlled quota overload"
);

const giftHardeningTest = readFileSync(
  "supabase/tests/santa_gift_details_hardening.test.sql",
  "utf8"
);
assert.doesNotMatch(
  giftHardeningTest,
  /consume_act_ai_quota\(integer\)|record_act_ai_usage_server\(uuid,text,text,text,integer,integer\)/,
  "Legacy pgTAP assertions must not remain after migration 011 supersedes the integer quota and legacy usage signatures"
);

// A pgTAP plan that disagrees with the assertions in its file fails the suite at runtime, so
// the count is checked here instead of only when a database is available to execute it.
const tests = readdirSync("supabase/tests")
  .filter(file => file.endsWith(".test.sql"));
assert.ok(tests.length > 0, "Expected pgTAP test files");
for (const file of tests) {
  const sql = readFileSync(`supabase/tests/${file}`, "utf8");
  const planned = /^\s*select plan\((\d+)\)/m.exec(sql);
  assert.ok(planned, `${file} must declare a pgTAP plan`);
  const assertions = sql.match(/^select\s+(?:ok|is|isnt|throws_ok|lives_ok|throws_like)\s*\(/gm) || [];
  assert.equal(
    assertions.length,
    Number(planned[1]),
    `${file} plans ${planned[1]} tests but contains ${assertions.length} assertions`
  );
}

console.log(`Validated ${migrations.length} migration files and ${tests.length} pgTAP suites: no broad destructive SQL, embedded live service-role URL, duplicate migration version or pgTAP plan mismatch found.`);

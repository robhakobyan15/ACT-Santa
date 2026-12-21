import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const databaseUrl = process.env.ACT_TEST_DATABASE_URL?.trim();
if (!databaseUrl) {
  console.error("BLOCKED: ACT_TEST_DATABASE_URL is required for isolated database tests.");
  process.exit(2);
}

const psql = process.env.PSQL_BIN || "psql";
const probe = spawnSync(psql, ["--version"], { encoding: "utf8" });
if (probe.error || probe.status !== 0) {
  console.error("BLOCKED: psql is unavailable or cannot start.");
  process.exit(2);
}

const migrations = readdirSync("supabase/migrations")
  .filter(file => /^\d.*\.sql$/.test(file))
  .sort();

for (const file of migrations) {
  const result = spawnSync(psql, [databaseUrl, "-v", "ON_ERROR_STOP=1", "-f", join("supabase/migrations", file)], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  });
  if (result.status !== 0) {
    console.error(`FAIL: migration ${file} failed.`);
    if (result.stderr) console.error(result.stderr.slice(0, 4000));
    process.exit(1);
  }
}

const testFiles = readdirSync("supabase/tests")
  .filter(file => file.endsWith(".sql"))
  .sort();
for (const file of testFiles) {
  const result = spawnSync(psql, [databaseUrl, "-v", "ON_ERROR_STOP=1", "-f", join("supabase/tests", file)], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  });
  if (result.status !== 0) {
    console.error(`FAIL: SQL test ${file} failed.`);
    if (result.stderr) console.error(result.stderr.slice(0, 4000));
    process.exit(1);
  }
  process.stdout.write(`PASS: ${file}\n`);
}

console.log(`PASS: applied ${migrations.length} migrations and ran ${testFiles.length} SQL test files on the isolated ACT_TEST_DATABASE_URL.`);

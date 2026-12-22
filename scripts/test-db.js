import { randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { mkdtemp, mkdir, cp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
// Migration application mode. The default stays on the isolated Supabase CLI stack, which also
// provisions the auth, storage and PostgREST schemas the migrations and pgTAP tests depend on.
// "lexical" applies the migration SQL files in filename order directly to a disposable local
// database with psql, bypassing schema_migrations.version. It exists because the Supabase CLI
// derives that version from the leading digits of a filename, so any two migrations sharing a
// shorter prefix collide. New migrations use full 14-digit timestamps, so the default path is
// safe for them; this mode is the documented fallback for databases whose history is already
// keyed differently.
const applyMode = process.env.ACT_DB_APPLY_MODE || "supabase";
if (!new Set(["supabase", "lexical"]).has(applyMode)) {
  console.error(`BLOCKED: unknown ACT_DB_APPLY_MODE "${applyMode}"; expected "supabase" or "lexical".`);
  process.exit(2);
}
const supabaseCli = process.env.SUPABASE_BIN || "supabase";
const cliProbe = spawnSync(supabaseCli, ["--version"], { encoding: "utf8", stdio: "ignore" });
if (applyMode === "supabase" && (cliProbe.error || cliProbe.status !== 0)) {
  console.error("BLOCKED: Supabase CLI is unavailable. Install it locally before running isolated database tests.");
  process.exit(2);
}
const dockerProbe = spawnSync("docker", ["info"], { encoding: "utf8", stdio: "ignore" });
if (dockerProbe.error || dockerProbe.status !== 0) {
  console.error("BLOCKED: Docker is unavailable or its daemon is not running; no database was started.");
  process.exit(2);
}
const postgresContainer = applyMode === "lexical"
  ? spawnSync("docker", ["ps", "--format", "{{.Names}}"], { encoding: "utf8" })
  : null;
if (applyMode === "lexical" && postgresContainer.error) {
  console.error("BLOCKED: Docker is unavailable, so no disposable Postgres container was started.");
  process.exit(2);
}
const existingPostgresContainer = (postgresContainer?.stdout || "")
  .split("\n")
  .map(name => name.trim())
  .find(name => name.startsWith("supabase_db_"));
if (applyMode === "lexical" && !existingPostgresContainer) {
  console.error("BLOCKED: no isolated local Supabase database container is running; start the local stack before lexical mode.");
  process.exit(2);
}

const projectId = `acttest${randomBytes(6).toString("hex")}`;
const tempRoot = await mkdtemp(join(tmpdir(), "act-santa-db-test-"));
const workdir = join(tempRoot, "project");
const tempSupabase = join(workdir, "supabase");
let startAttempted = false;
let testSucceeded = false;
let cleanupSucceeded = true;

function run(args, label, { showOutput = false } = {}) {
  const result = spawnSync(supabaseCli, ["--workdir", workdir, ...args], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, SUPABASE_STACK: projectId },
    maxBuffer: 16 * 1024 * 1024
  });
  if (result.error) {
    console.error(`FAIL: ${label} could not start (${result.error.code || "process error"}).`);
    return false;
  }
  if (result.status !== 0) {
    console.error(`FAIL: ${label} exited with status ${result.status ?? "unknown"}.`);
    if (result.stdout) console.error(result.stdout.slice(-8000));
    if (result.stderr) console.error(result.stderr.slice(-8000));
    return false;
  }
  if (showOutput && result.stdout) process.stdout.write(result.stdout);
  if (showOutput && result.stderr) process.stdout.write(result.stderr);
  return true;
}

function psql(sql, { showOutput = false } = {}) {
  if (!existingPostgresContainer) throw new Error("Lexical mode requires a local Supabase database container.");
  const result = spawnSync("docker", [
    "exec", "-i", existingPostgresContainer,
    "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q"
  ], {
    cwd: repoRoot,
    input: sql,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024
  });
  if (result.error) {
    console.error(`FAIL: psql could not start (${result.error.code || "process error"}).`);
    return false;
  }
  if (result.status !== 0) {
    console.error(`FAIL: psql exited with status ${result.status ?? "unknown"}.`);
    if (result.stderr) console.error(result.stderr.slice(-8000));
    return false;
  }
  if (showOutput && result.stdout) process.stdout.write(result.stdout);
  return true;
}

function migrationFiles() {
  return readdirSync(join(repoRoot, "supabase/migrations"))
    .filter(file => /^\d{14}.*\.sql$/.test(file))
    .sort();
}

function lexicalApply() {
  const files = migrationFiles();
  if (!files.length) throw new Error("No 14-digit migration files were found.");
  const statements = [
    "begin;",
    "drop schema if exists public cascade;",
    "create schema public;",
    "grant usage on schema public to postgres, anon, authenticated, service_role;",
    "commit;"
  ];
  if (!psql(statements.join("\n"))) {
    console.error("FAIL: the public schema could not be reset for lexical application.");
    return false;
  }
  for (const file of files) {
    const sql = readFileSync(join(repoRoot, "supabase/migrations", file), "utf8");
    if (!psql(`${sql}\n`)) {
      console.error(`FAIL: migration ${file} could not be applied.`);
      return false;
    }
    console.log(`Applied ${file}`);
  }
  return true;
}

function pgTapSuite() {
  const files = readdirSync(join(repoRoot, "supabase/tests"))
    .filter(file => file.endsWith(".test.sql"))
    .sort();
  let passed = 0;
  for (const file of files) {
    const sql = readFileSync(join(repoRoot, "supabase/tests", file), "utf8");
    if (!psql(sql, { showOutput: true })) {
      console.error(`FAIL: pgTAP file ${file} did not pass.`);
      return false;
    }
    console.log(`PASS ${file}`);
    passed += 1;
  }
  return passed > 0;
}

try {
  if (applyMode === "lexical") {
    startAttempted = true;
    if (lexicalApply() && pgTapSuite()) {
      testSucceeded = true;
      console.log("PASS: every migration applied in lexical filename order and every pgTAP file passed.");
    } else {
      process.exitCode = 1;
    }
  } else {
  await mkdir(tempSupabase, { recursive: true });
  const originalConfig = await readFile(join(repoRoot, "supabase/config.toml"), "utf8");
  const config = originalConfig.replace(/^project_id\s*=\s*"[^"]+"/m, `project_id = "${projectId}"`);
  if (config === originalConfig) throw new Error("Supabase config is missing a replaceable project_id.");
  if (/^\[db\]/m.test(config)) throw new Error("Temporary database port override needs review because config already defines [db].");
  const dbPort = 40000 + randomBytes(2).readUInt16BE(0) % 18000;
  const isolatedConfig = `${config.trimEnd()}\n\n[db]\nport = ${dbPort}\nshadow_port = ${dbPort + 1}\n`;
  await writeFile(join(tempSupabase, "config.toml"), isolatedConfig, { mode: 0o600 });
  await cp(join(repoRoot, "supabase/tests"), join(tempSupabase, "tests"), { recursive: true });
  await mkdir(join(tempSupabase, "migrations"), { recursive: true });

  startAttempted = true;
  const excluded = "imgproxy,mailpit,studio,analytics,vector,edge-runtime,postgres-meta,supavisor";
  if (!run(["start", "--exclude", excluded], "isolated Supabase start")) process.exitCode = 1;
  else {
    await cp(join(repoRoot, "supabase/migrations"), join(tempSupabase, "migrations"), { recursive: true });
    if (!run(["db", "reset", "--local", "--no-seed"], "isolated local migration reset")) process.exitCode = 1;
    else if (!run(["test", "db", "--jobs", "1"], "pgTAP database suite", { showOutput: true })) process.exitCode = 1;
  }
  if (process.exitCode !== 1) {
    testSucceeded = true;
    console.log("PASS: all migrations applied by the isolated local Supabase stack and every pgTAP file passed.");
  }
  }
} catch (error) {
  console.error(`FAIL: isolated database setup failed (${error instanceof Error ? error.message : "unknown error"}).`);
  process.exitCode = 1;
} finally {
  if (startAttempted && applyMode === "supabase") {
    cleanupSucceeded = run(["stop", "--no-backup"], "isolated Supabase cleanup");
  }
  if (cleanupSucceeded && applyMode === "supabase") await rm(tempRoot, { recursive: true, force: true });
  else if (applyMode === "supabase") console.error(`FAIL: the temporary project files remain at ${tempRoot}; its isolated stack may need cleanup.`);
}

if (!testSucceeded && process.exitCode !== 1) process.exitCode = 1;

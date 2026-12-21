import { randomBytes } from "node:crypto";
import { mkdtemp, mkdir, cp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const supabaseCli = process.env.SUPABASE_BIN || "supabase";
const cliProbe = spawnSync(supabaseCli, ["--version"], { encoding: "utf8", stdio: "ignore" });
if (cliProbe.error || cliProbe.status !== 0) {
  console.error("BLOCKED: Supabase CLI is unavailable. Install it locally before running isolated database tests.");
  process.exit(2);
}
const dockerProbe = spawnSync("docker", ["info"], { encoding: "utf8", stdio: "ignore" });
if (dockerProbe.error || dockerProbe.status !== 0) {
  console.error("BLOCKED: Docker is unavailable or its daemon is not running; no database was started.");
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

try {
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
    let dbContainer = null;
    let containers = { status: 1, stdout: "" };
    for (let attempt = 0; attempt < 30 && !dbContainer; attempt += 1) {
      containers = spawnSync("docker", ["ps", "--format", "{{.Names}}"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      dbContainer = containers.status === 0
        ? String(containers.stdout || "").split(/\r?\n/).map(name => name.trim()).find(name =>
            /^supabase_db_/i.test(name) || /postgres/i.test(name)
          )
        : null;
      if (!dbContainer) await new Promise(resolve => setTimeout(resolve, 500));
    }
    let clearHistory = { status: 1, error: null };
    if (dbContainer) {
      clearHistory = spawnSync("docker", [
        "exec",
        dbContainer,
        "psql",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        "truncate table supabase_migrations.schema_migrations;"
      ], { encoding: "utf8", stdio: "ignore" });
    }
    if (clearHistory.error || clearHistory.status !== 0) {
      console.error("FAIL: disposable Supabase migration history could not be reset.");
      if (!dbContainer) {
        const names = String(containers.stdout || "").trim();
        console.error(names ? `Available temp containers: ${names.slice(0, 2000)}` : "No running containers were returned by Docker.");
      } else if (clearHistory.stderr) {
        console.error(String(clearHistory.stderr).slice(-4000));
      }
      process.exitCode = 1;
    }
    if (process.exitCode === 1) {
      // Stop below; do not run migrations or pgTAP in an uncleared temp stack.
    } else {
    if (!run(["db", "reset", "--local", "--no-seed"], "isolated local migration reset")) process.exitCode = 1;
    else if (!run(["test", "db", "--jobs", "1"], "pgTAP database suite", { showOutput: true })) process.exitCode = 1;
    }
  }
  if (process.exitCode !== 1) {
    testSucceeded = true;
    console.log("PASS: all migrations applied by the isolated local Supabase stack and every pgTAP file passed.");
  }
} catch (error) {
  console.error(`FAIL: isolated database setup failed (${error instanceof Error ? error.message : "unknown error"}).`);
  process.exitCode = 1;
} finally {
  if (startAttempted) {
    cleanupSucceeded = run(["stop", "--no-backup"], "isolated Supabase cleanup");
  }
  if (cleanupSucceeded) await rm(tempRoot, { recursive: true, force: true });
  else console.error(`FAIL: the temporary project files remain at ${tempRoot}; its isolated stack may need cleanup.`);
}

if (!testSucceeded && process.exitCode !== 1) process.exitCode = 1;

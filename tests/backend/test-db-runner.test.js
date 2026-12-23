import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const temp = await mkdtemp(join(tmpdir(), "act-santa-test-db-runner-test-"));
const bin = join(temp, "bin");
await mkdir(bin, { recursive: true });
const cliPath = join(bin, "supabase-test-cli");
const dockerPath = join(bin, "docker");
const logPath = join(temp, "cli-calls.jsonl");

try {
  await writeFile(cliPath, `#!/usr/bin/env node
import { appendFileSync, readFileSync, existsSync } from "node:fs";
const args = process.argv.slice(2);
if (args[0] === "--version") process.exit(0);
const workdirIndex = args.indexOf("--workdir");
if (workdirIndex !== 0) process.exit(21);
const workdir = args[workdirIndex + 1];
const command = args[2];
const config = readFileSync(workdir + "/supabase/config.toml", "utf8");
if (!/project_id = "acttest[0-9a-f]{12}"/.test(config) || !/port = [45][0-9]{4}/.test(config)) process.exit(22);
if (command === "start") {
  if (!existsSync(workdir + "/supabase/tests/secret_santa_hardening.test.sql")) process.exit(24);
}
if (command === "db") {
  if (!existsSync(workdir + "/supabase/migrations/20261216000001_act_santa.sql")) process.exit(25);
}
appendFileSync(process.env.SUPABASE_TEST_LOG, JSON.stringify({ args, workdir }) + "\\n");
if (args[0] === "test") process.stdout.write("ok 1 - synthetic pgTAP output\\n");
`);
  await writeFile(dockerPath, `#!/bin/sh
if [ "$1" = "ps" ]; then
  printf 'supabase_db_acttestmock\\n'
  exit 0
fi
exit 0
`);
  await chmod(cliPath, 0o755);
  await chmod(dockerPath, 0o755);
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH || ""}`,
    SUPABASE_BIN: cliPath,
    SUPABASE_TEST_LOG: logPath
  };
  const result = spawnSync(process.execPath, ["scripts/test-db.js"], { cwd: repoRoot, env, encoding: "utf8" });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /PASS: all migrations applied by the isolated local Supabase stack/);
  const calls = (await readFile(logPath, "utf8")).trim().split("\n").map(line => JSON.parse(line));
  assert.deepEqual(calls.map(call => call.args[2]), ["start", "db", "test", "stop"]);
  const excludedServices = calls[0].args[calls[0].args.indexOf("--exclude") + 1];
  assert.ok(excludedServices.includes("studio"), "the isolated test stack should skip Studio");
  assert.ok(!excludedServices.includes("storage-api") && !excludedServices.includes("gotrue"), "Auth and Storage services must initialize their local database schemas");
  assert.ok(calls[2].args.includes("--local"), "pgTAP files should run against the disposable local stack");
  assert.ok(calls[3].args.includes("--no-backup"), "the runner must remove only its temporary database volume");
  assert.ok(!existsSync(calls[0].workdir), "temporary project files must be removed after a successful run");

  const missingCli = spawnSync(process.execPath, ["scripts/test-db.js"], {
    cwd: repoRoot,
    env: { ...process.env, SUPABASE_BIN: join(temp, "missing-cli") },
    encoding: "utf8"
  });
  assert.equal(missingCli.status, 2);
  assert.match(missingCli.stderr, /BLOCKED: Supabase CLI is unavailable/);
  console.log("Isolated database runner stack selection, cleanup, and missing-tool behavior passed.");
} finally {
  await rm(temp, { recursive: true, force: true });
}

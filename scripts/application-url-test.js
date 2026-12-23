import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile("application-url.js", "utf8");
const window = { location: { origin: "https://santa.actcollege.am" } };
vm.runInNewContext(source, { window, URL });
const safeUrl = window.safeACTApplicationUrl;

assert.equal(safeUrl("https://portal.actcollege.am/"), "https://portal.actcollege.am/");
assert.equal(safeUrl("https://www.actcollege.am/en"), "https://www.actcollege.am/en");
assert.equal(safeUrl("/admin"), "/admin");
assert.equal(safeUrl("#dress"), "#dress");
for (const invalid of [
  "javascript:alert(1)",
  "data:text/html,hello",
  "http://portal.actcollege.am/",
  "//evil.example/path",
  "https://evil.example/",
  "https://portal.actcollege.am@evil.example/",
  "https://portal.actcollege.am.evil.example/",
  "#",
  " /admin",
  "/\\evil.example/"
]) assert.equal(safeUrl(invalid), null, `${invalid} must be rejected`);

console.log("ACT application URL allowlist tests passed.");

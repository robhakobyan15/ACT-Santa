import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../../index.html", import.meta.url), "utf8");
assert.match(html, /id="nav-toggle"[^>]*aria-expanded="false"/);
assert.match(html, /\.nav ul\.open/);
assert.match(html, /name="personalImage"/);
assert.match(html, /name="inspirationImage"/);
assert.match(html, /personal_image_path:/);
assert.match(html, /inspiration_image_path:/);
assert.match(html, /submission_id: submissionId/);
assert.match(html, /\.select\("priority,catalog_slug,submission_id"\)/);
assert.match(html, /createSignedUrl\(path, 3600\)/);
assert.match(html, /id="announcements"/);
assert.match(html, /data-action="announcements"/);
assert.match(html, /data-action="audit"/);
assert.match(html, /data-action="catalog"/);
assert.match(html, /data-action="users"/);
assert.match(html, /data-action="events"/);
assert.match(html, /data-action="ai-usage"/);
assert.match(html, /PASSWORD_RECOVERY/);
assert.match(html, /updateUser\(\{ password \}\)/);
const renderIdeasSource = html.slice(
  html.indexOf("function renderIdeas"),
  html.indexOf('  $("#search")', html.indexOf("function renderIdeas"))
);
assert.equal(
  (renderIdeasSource.match(/Add to ranked choices/g) || []).length,
  1,
  "Each pending/approved dress submission implementation must contain one ranked-choice control"
);
assert.doesNotMatch(html, /\b(?:alert|confirm|prompt)\s*\(/, "Blocking browser dialogs must not be used.");
assert.ok(
  html.indexOf("buildRegistrationPayload(form, event.id, state.role)") < html.indexOf("rpc(\"register_for_event\", payload)"),
  "Registration values must be captured into a payload before awaiting the RPC."
);
console.log("Frontend auth, navigation, persistence, privacy, and admin UI contracts passed.");

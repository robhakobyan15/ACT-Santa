import assert from "node:assert/strict";
import { buildRegistrationPayload } from "../../frontend/registration.js";

const fields = new Map([
  ["name", "  Ada Lovelace  "], ["department", "Computer Science"], ["group", "CS-1"],
  ["costume", "Wizard"], ["comment", "Needs step-free access"]
]);
const form = { get: key => fields.get(key) };
assert.deepEqual(buildRegistrationPayload(form, "event-1", "teacher"), {
  p_event_id: "event-1", p_full_name: "Ada Lovelace", p_designation: "teacher",
  p_department: "Computer Science", p_study_group: "CS-1", p_costume: "Wizard", p_comment: "Needs step-free access"
});
assert.throws(() => buildRegistrationPayload(form, "", "student"), /event ID/);
assert.throws(() => buildRegistrationPayload({ get: () => "   " }, "event-1", "student"), /full name/);
assert.throws(() => buildRegistrationPayload(form, "event-1", "admin"), /designation/);
console.log("Frontend registration payload validation passed.");

import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const schema = JSON.parse(await readFile("act-os/application-manifest.schema.json", "utf8"));
const compatibilitySchema = JSON.parse(await readFile("act-os/manifest.schema.json", "utf8"));
const registry = JSON.parse(await readFile("act-os/registry.json", "utf8"));
const futureExample = JSON.parse(await readFile("act-os/examples/future-app.json", "utf8"));
const actSantaManifest = JSON.parse(await readFile("act-os/act-santa.manifest.json", "utf8"));
assert.deepEqual(compatibilitySchema, schema, "compatibility schema must match the canonical schema");

const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
const validateManifest = ajv.compile(schema);
const appIds = new Set();

for (const manifest of registry.applications) {
  if (!validateManifest(manifest)) {
    const errors = validateManifest.errors?.map(error => `${error.instancePath || "/"} ${error.message}`).join("; ");
    throw new Error(`Invalid ACT OS manifest ${manifest.appId || "<unknown>"}: ${errors}`);
  }
  if (appIds.has(manifest.appId)) throw new Error(`Duplicate ACT OS appId: ${manifest.appId}`);
  appIds.add(manifest.appId);
}

for (const manifest of [futureExample, actSantaManifest]) {
  if (!validateManifest(manifest)) {
    const errors = validateManifest.errors?.map(error => `${error.instancePath || "/"} ${error.message}`).join("; ");
    throw new Error(`Invalid ACT OS example ${manifest.appId || "<unknown>"}: ${errors}`);
  }
}

console.log(`Validated ${registry.applications.length} registry applications and two app manifests.`);

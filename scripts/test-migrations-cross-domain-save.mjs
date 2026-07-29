import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const fail = (message) => {
  console.error(`✘ ${message}`);
  process.exitCode = 1;
};
const read = (path) => readFileSync(path, "utf8");

const flow = read("src/lib/stores/schema-mutation.svelte.ts");
if (/apply_mode:\s*mode === "migration"/.test(flow))
  fail("schema mutation flow still saves migrations through schema apply_mode");
if (/migration_label:\s*mode === "migration"/.test(flow))
  fail("schema mutation flow still sends migration_label to schema APIs");
for (const snippet of [
  'dry_run: mode === "preview" || mode === "migration"',
  "openSaveChangeModal(response)",
  "saveChangeAffectedObjects",
  "saveChangeCurrentSchemaEpoch",
  "saveChangeClientSchemaEpoch",
]) {
  if (!flow.includes(snippet)) fail(`schema mutation flow is missing ${snippet}`);
}

const modal = read("src/lib/components/migrations/MigrationSaveChangeModal.svelte");
for (const snippet of [
  "Backend-authored SQL preview",
  "Affected schema objects",
  "currentSchemaEpoch",
  "clientSchemaEpoch",
  "api.create(connectionId, body, token)",
]) {
  if (!modal.includes(snippet)) fail(`MigrationSaveChangeModal is missing ${snippet}`);
}

const host = read("src/lib/components/migrations/SchemaSaveMigrationHost.svelte");
for (const snippet of [
  "MigrationSaveChangeModal",
  "mutation.saveChangeSql",
  "mutation.saveChangeAffectedObjects",
  "mutation.saveChangeCurrentSchemaEpoch",
  "mutation.saveChangeClientSchemaEpoch",
  "initialLabel={mutation.saveChangeSuggestedLabel}",
  "/migrations/${migration.id}",
]) {
  if (!host.includes(snippet)) fail(`SchemaSaveMigrationHost is missing ${snippet}`);
}

function pageFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return pageFiles(path);
    return entry.isFile() && entry.name === "+page.svelte" ? [path] : [];
  });
}

const schemaPages = pageFiles(
  "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema"
).filter((path) => read(path).includes("createSchemaMutationFlow"));
for (const path of schemaPages) {
  const source = read(path);
  if (!source.includes("SchemaSaveMigrationHost"))
    fail(`${path} does not mount SchemaSaveMigrationHost`);
  if (!source.includes("onCreated={ctx.refresh}"))
    fail(`${path} does not refresh table schema after migration creation`);
}

if (!process.exitCode)
  console.log(`✓ Cross-domain save-as-migration wiring covers ${schemaPages.length} schema pages.`);

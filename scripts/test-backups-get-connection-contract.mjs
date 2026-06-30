import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");
const docs = read("src/docs/api/backups.md");
const backupsApi = read("src/lib/api/engine/backups.ts");
const types = read("src/lib/api/types.ts");

function assertIncludes(haystack, needle, label) {
  assert.ok(haystack.includes(needle), `${label}: expected to include "${needle}"`);
}

const BACKUPS_BASE = "/backups";

// GET /{connection_id} - List backups
assertIncludes(backupsApi, "${BACKUPS_BASE}/${connectionId}", "getConnection uses GET /{connection_id}");
assertIncludes(backupsApi, "return this.listBackups(connectionId, {}", "getConnection delegates to listBackups");
assertIncludes(backupsApi, "BackupsListBackupsResponse", "getConnection returns BackupsListBackupsResponse");
assertIncludes(backupsApi, "expectedStatuses: [200]", "getConnection expects 200");

assertIncludes(docs, "## GET /{connection_id}", "docs document GET /{connection_id}");
assertIncludes(docs, "List backups", "docs describe list operation");

assertIncludes(types, "interface BackupsListBackupsResponse", "types define BackupsListBackupsResponse");
assertIncludes(types, "backups: BackupsBackupRecord[]", "BackupsListBackupsResponse has backups array");
assertIncludes(types, "total: number", "BackupsListBackupsResponse has total");

console.log("Test name contract is aligned.");
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const backupsTypes = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#getBackup — the detail route documented
// under `GET /{connection_id}/{backup_id}` in src/docs/api/backups.md (changelog
// 2026-09-24). Verifies the method issues the right HTTP verb, hits the right
// URL template, treats the right status codes as success, and returns the
// typed BackupsGetBackupResponse (never raw BackupRecord meta).

const method = matchMethodBlock(backupsApi, /\n  getBackup\(/);

assert.match(
  method,
  /this\.client\.request<BackupsGetBackupResponse>\(/,
  "getBackup delegates to client.request()"
);
assert.doesNotMatch(
  method,
  /method:\s*"(POST|PUT|PATCH|DELETE)"/,
  "getBackup does not override the default GET verb"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/\$\{connectionId\}\/\$\{backupId\}`/,
  "getBackup uses expected /{connection_id}/{backup_id} template"
);
assert.match(
  method,
  /expectedStatuses:\s*\[200\]/,
  "getBackup treats 200 as the only success status"
);
assert.match(method, /token: accessToken/, "getBackup forwards the caller's access token");
assert.match(
  method,
  /auth: accessToken === undefined/,
  "getBackup defers to the ambient token when none is passed explicitly"
);
assert.doesNotMatch(
  method,
  /,\s*body\s*[,}]/,
  "getBackup does not send a body it has no business sending"
);

// The response type must be the typed projection — never raw meta.
const responseType = matchInterfaceBlock(backupsTypes, /\nexport interface BackupsGetBackupResponse /);
assert.match(responseType, /privilege_warnings:\s*string\[\]/, "detail exposes projected privilege_warnings");
assert.match(responseType, /unreachable_since:\s*string \| null/, "detail exposes unreachable_since");
assert.match(responseType, /storage_id:\s*string \| null/, "detail exposes pinned storage_id");
assert.match(responseType, /table_count:\s*number \| null/, "detail exposes table_count");
assert.match(responseType, /row_count_total:\s*number \| null/, "detail exposes row_count_total");
assert.match(responseType, /pg_version:\s*string \| null/, "detail exposes pg_version");
assert.doesNotMatch(responseType, /\bmeta\b/, "detail never exposes raw record.meta");

// The list projection must also carry the two additive fields the same
// changelog entry added on 2026-09-24.
const recordType = matchInterfaceBlock(backupsTypes, /\nexport interface BackupsBackupRecord /);
assert.match(recordType, /privilege_warnings:\s*string\[\]/, "list row includes privilege_warnings");
assert.match(recordType, /unreachable_since:\s*string \| null/, "list row includes unreachable_since");

assert.ok(
  packageJson.scripts["test:backups-get-backup"],
  "package.json registers test:backups-get-backup"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-get-backup"),
  "test:backups runs test:backups-get-backup"
);

function matchMethodBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing method start: ${startPattern}`);
  const openParenIndex = source.indexOf("(", start);
  const closeParenIndex = findMatchingParen(source, openParenIndex);
  const open = source.indexOf("{", closeParenIndex);
  assert.notEqual(open, -1, `Missing method body: ${startPattern}`);
  return readBalancedBlock(source, start, open);
}

function matchInterfaceBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing interface start: ${startPattern}`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `Missing interface body: ${startPattern}`);
  return readBalancedBlock(source, start, open);
}

function findMatchingParen(source, openParenIndex) {
  let depth = 0;
  for (let index = openParenIndex; index < source.length; index += 1) {
    const char = source[index];
    if (char === "(" || char === "{" || char === "[") depth += 1;
    if (char === ")" || char === "}" || char === "]") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  assert.fail("Unbalanced parens");
}

function readBalancedBlock(source, start, open) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail("Missing closing brace");
}

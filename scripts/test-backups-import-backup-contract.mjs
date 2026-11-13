import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#importBackup: multipart upload
// (connection_id + file, ≤ 5 MiB .calyph) that returns 201 + backup_id with
// the record completed immediately — no polling.

const method = matchMethodBlock(backupsApi, /\n  importBackup\(/);

assert.match(
  method,
  /this\.client\.request<BackupsImportBackupResponse>\(/,
  "importBackup delegates to client.request()"
);
assert.match(method, /`\$\{BACKUPS_BASE\}\/import`/, "importBackup uses expected path template");
assert.match(method, /method:\s*"POST"/, "importBackup issues POST");
assert.match(method, /new FormData\(\)/, "importBackup sends multipart/form-data, not JSON");
assert.match(
  method,
  /form\.set\("connection_id"/,
  "importBackup sends connection_id as a form field"
);
assert.match(method, /form\.set\("file"/, "importBackup sends the .calyph bytes as a file upload");
assert.match(
  method,
  /expectedStatuses:\s*\[201\]/,
  "importBackup treats 201 as the only success status"
);
assert.match(method, /token: accessToken/, "importBackup forwards the caller's access token");
assert.match(
  method,
  /auth: accessToken === undefined/,
  "importBackup defers to the ambient token when none is passed explicitly"
);

assert.ok(
  packageJson.scripts["test:backups-import-backup"],
  "package.json registers test:backups-import-backup"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-import-backup"),
  "test:backups runs test:backups-import-backup"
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

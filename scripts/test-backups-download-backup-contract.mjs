import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#downloadBackup: verifies the method issues the
// right HTTP verb, hits the right URL template with both path params plus a `part`
// query param, defaults `part` to 1, and treats 200 as the only success status --
// independent of how backups.md happens to word it.

const method = matchMethodBlock(backupsApi, /\n  downloadBackup\(/);

assert.match(
  method,
  /this\.client\.request<BackupsDownloadResponse>\(/,
  "downloadBackup delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/\$\{connectionId\}\/\$\{backupId\}\/download\$\{queryString\(\{ part \}\)\}`/,
  "downloadBackup uses expected path template with connectionId, backupId, and part query param"
);
assert.doesNotMatch(
  method,
  /method:\s*"(POST|PUT|PATCH|DELETE)"/,
  "downloadBackup does not override the default GET verb"
);
assert.match(
  method,
  /expectedStatuses:\s*\[200\]/,
  "downloadBackup treats 200 as the only success status"
);

const signature = matchDeclaration(backupsApi, /\n {2}downloadBackup\(/);
assert.match(
  signature,
  /part = 1/,
  "downloadBackup defaults part to 1 (first part of multi-part backups)"
);

assert.ok(
  packageJson.scripts["test:backups-download-backup"],
  "package.json registers test:backups-download-backup"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-download-backup"),
  "test:backups runs test:backups-download-backup"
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

function matchDeclaration(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing declaration start: ${startPattern}`);
  const openParenIndex = source.indexOf("(", start);
  const closeParenIndex = findMatchingParen(source, openParenIndex);
  return source.slice(start, closeParenIndex + 1);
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

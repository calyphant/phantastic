import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#downloadBackupBytes: the proxied-stream
// download mode (BYO-S3 with verify_ssl=False) returns application/gzip bytes,
// not JSON — so it must bypass client.request() (which only parses JSON) and
// hand the caller the raw Response to pipe to a file download.

const method = matchMethodBlock(backupsApi, /\n  downloadBackupBytes\(/);

assert.match(method, /Promise<Response>/, "downloadBackupBytes hands the caller the raw Response");
assert.match(
  method,
  /this\.client\.url\(/,
  "downloadBackupBytes builds its URL from the shared client base"
);
assert.match(
  method,
  /\/download\$\{queryString\(\{ part \}\)\}/,
  "downloadBackupBytes keeps the connectionId/backupId/part template"
);
assert.match(method, /Authorization/, "downloadBackupBytes wires auth headers");

const signature = matchDeclaration(backupsApi, /\n {2}downloadBackupBytes\(/);
assert.match(
  signature,
  /part = 1/,
  "downloadBackupBytes defaults part to 1 (first part of multi-part backups)"
);

assert.ok(
  packageJson.scripts["test:backups-download-backup-bytes"],
  "package.json registers test:backups-download-backup-bytes"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-download-backup-bytes"),
  "test:backups runs test:backups-download-backup-bytes"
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

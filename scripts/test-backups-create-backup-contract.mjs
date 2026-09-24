import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#createBackup: verifies the method issues the
// right HTTP verb, hits the right URL template, forwards the request body, and
// treats 202 (async job accepted) as the only success status -- independent of
// how backups.md happens to word it.

const method = matchMethodBlock(backupsApi, /\n  createBackup\(/);

assert.match(
  method,
  /this\.client\.request<BackupsCreateBackupResponse>\(/,
  "createBackup delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/\$\{connectionId\}`/,
  "createBackup uses expected path template"
);
assert.match(method, /method:\s*"POST"/, "createBackup issues POST");
assert.match(method, /\bbody,/, "createBackup forwards the request body");
assert.match(
  method,
  /expectedStatuses:\s*\[202\]/,
  "createBackup treats 202 as the only success status (async job, not synchronous 200/201)"
);
assert.match(method, /token: accessToken/, "createBackup forwards the caller's access token");
assert.match(
  method,
  /auth: accessToken === undefined/,
  "createBackup defers to the ambient token when none is passed explicitly"
);

const signature = matchDeclaration(backupsApi, /\n {2}createBackup\(/);
assert.match(
  signature,
  /body: BackupsCreateBackupRequest/,
  "createBackup requires a body param (no default)"
);

assert.ok(
  packageJson.scripts["test:backups-create-backup"],
  "package.json registers test:backups-create-backup"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-create-backup"),
  "test:backups runs test:backups-create-backup"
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

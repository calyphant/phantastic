import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#diffBackups: verifies the method issues the
// right HTTP verb, hits the right URL template, forwards the request body, and
// treats 200 (synchronous computation, not a background job) as the only success
// status -- independent of how backups.md happens to word it.

const method = matchMethodBlock(backupsApi, /\n  diffBackups\(/);

assert.match(
  method,
  /this\.client\.request<BackupsDiffBackupsResponse>\(/,
  "diffBackups delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/\$\{connectionId\}\/diff`/,
  "diffBackups uses expected path template"
);
assert.match(method, /method:\s*"POST"/, "diffBackups issues POST");
assert.match(method, /\bbody,/, "diffBackups forwards the request body");
assert.match(
  method,
  /expectedStatuses:\s*\[200\]/,
  "diffBackups treats 200 as the only success status (synchronous, unlike create/restore)"
);

const signature = matchDeclaration(backupsApi, /\n {2}diffBackups\(/);
assert.match(
  signature,
  /body: BackupsDiffBackupsRequest/,
  "diffBackups requires a body param (no default)"
);

assert.ok(
  packageJson.scripts["test:backups-diff-backups"],
  "package.json registers test:backups-diff-backups"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-diff-backups"),
  "test:backups runs test:backups-diff-backups"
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

import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#createRestoreSession: pins strategy +
// proposal fingerprint + idempotency key, and treats 201 (not 200/202) as the
// only success status.

const method = matchMethodBlock(backupsApi, /\n  createRestoreSession\(/);

assert.match(
  method,
  /this\.client\.request<BackupsRestoreSessionResponse>\(/,
  "createRestoreSession delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/\$\{connectionId\}\/\$\{backupId\}\/restore-sessions`/,
  "createRestoreSession uses expected path template"
);
assert.match(method, /method:\s*"POST"/, "createRestoreSession issues POST");
assert.match(method, /\bbody,/, "createRestoreSession forwards the request body");
assert.match(
  method,
  /expectedStatuses:\s*\[201\]/,
  "createRestoreSession treats 201 as the only success status"
);
assert.match(
  method,
  /token: accessToken/,
  "createRestoreSession forwards the caller's access token"
);
assert.match(
  method,
  /auth: accessToken === undefined/,
  "createRestoreSession defers to the ambient token when none is passed explicitly"
);

const signature = matchDeclaration(backupsApi, /\n {2}createRestoreSession\(/);
assert.match(
  signature,
  /body: BackupsCreateRestoreSessionRequest/,
  "createRestoreSession requires a body param (no default)"
);

assert.ok(
  packageJson.scripts["test:backups-create-restore-session"],
  "package.json registers test:backups-create-restore-session"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-create-restore-session"),
  "test:backups runs test:backups-create-restore-session"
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

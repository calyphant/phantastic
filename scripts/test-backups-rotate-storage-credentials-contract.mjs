import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#rotateStorageCredentials: in-place key
// rotation (location unchanged) via PATCH with the key pair body — a distinct
// route from relocation, not a PUT alias.

const method = matchMethodBlock(backupsApi, /\n  rotateStorageCredentials\(/);

assert.match(
  method,
  /this\.client\.request<BackupsStorageConfig>\(/,
  "rotateStorageCredentials delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/storage\/credentials`/,
  "rotateStorageCredentials uses expected path template"
);
assert.match(method, /method:\s*"PATCH"/, "rotateStorageCredentials issues PATCH");
assert.match(method, /\bbody,/, "rotateStorageCredentials forwards the request body");
assert.match(
  method,
  /expectedStatuses:\s*\[200\]/,
  "rotateStorageCredentials treats 200 as the only success status"
);
assert.match(
  method,
  /token: accessToken/,
  "rotateStorageCredentials forwards the caller's access token"
);
assert.match(
  method,
  /auth: accessToken === undefined/,
  "rotateStorageCredentials defers to the ambient token when none is passed explicitly"
);

const signature = matchDeclaration(backupsApi, /\n {2}rotateStorageCredentials\(/);
assert.match(
  signature,
  /body: BackupsRotateStorageCredentialsRequest/,
  "rotateStorageCredentials requires a body param (no default)"
);

assert.ok(
  packageJson.scripts["test:backups-rotate-storage-credentials"],
  "package.json registers test:backups-rotate-storage-credentials"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-rotate-storage-credentials"),
  "test:backups runs test:backups-rotate-storage-credentials"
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

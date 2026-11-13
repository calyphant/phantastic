import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#disableStorage: idempotent disable
// (200 + {enabled:false}, NOT 204) — existing external backups keep resolving
// through pinned locations, so the record set is untouched.

const method = matchMethodBlock(backupsApi, /\n  disableStorage\(/);

assert.match(
  method,
  /this\.client\.request<BackupsDisableStorageResponse>\(/,
  "disableStorage delegates to client.request()"
);
assert.match(method, /`\$\{BACKUPS_BASE\}\/storage`/, "disableStorage uses expected path template");
assert.match(method, /method:\s*"DELETE"/, "disableStorage issues DELETE");
assert.match(
  method,
  /expectedStatuses:\s*\[200\]/,
  "disableStorage treats 200 as the only success status (idempotent body, not 204)"
);
assert.match(method, /token: accessToken/, "disableStorage forwards the caller's access token");
assert.match(
  method,
  /auth: accessToken === undefined/,
  "disableStorage defers to the ambient token when none is passed explicitly"
);

assert.ok(
  packageJson.scripts["test:backups-disable-storage"],
  "package.json registers test:backups-disable-storage"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-disable-storage"),
  "test:backups runs test:backups-disable-storage"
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

import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#getStorage: admin read of the current
// BYO-S3 config + policy (200). enabled=false means managed pool — the method
// must stay a plain GET with no body.

const method = matchMethodBlock(backupsApi, /\n  getStorage\(/);

assert.match(
  method,
  /this\.client\.request<BackupsGetStorageResponse>\(/,
  "getStorage delegates to client.request()"
);
assert.match(method, /`\$\{BACKUPS_BASE\}\/storage`/, "getStorage uses expected path template");
assert.doesNotMatch(
  method,
  /method:\s*"(POST|PUT|PATCH|DELETE)"/,
  "getStorage does not override the default GET verb"
);
assert.match(
  method,
  /expectedStatuses:\s*\[200\]/,
  "getStorage treats 200 as the only success status"
);
assert.match(method, /token: accessToken/, "getStorage forwards the caller's access token");
assert.match(
  method,
  /auth: accessToken === undefined/,
  "getStorage defers to the ambient token when none is passed explicitly"
);

assert.ok(
  packageJson.scripts["test:backups-get-storage"],
  "package.json registers test:backups-get-storage"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-get-storage"),
  "test:backups runs test:backups-get-storage"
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

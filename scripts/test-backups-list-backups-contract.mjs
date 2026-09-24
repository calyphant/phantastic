import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#listBackups: verifies the method issues the
// right HTTP verb, hits the right URL template, serializes query params correctly,
// and treats the right status codes as success -- independent of how backups.md
// happens to word it (the doc is fragile and not the source of truth for this).

const method = matchMethodBlock(backupsApi, /\n  listBackups\(/);

assert.match(
  method,
  /this\.client\.request<BackupsListBackupsResponse>\(/,
  "listBackups delegates to client.request()"
);
assert.doesNotMatch(
  method,
  /method:\s*"(POST|PUT|PATCH|DELETE)"/,
  "listBackups does not override the default GET verb"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/\$\{connectionId\}\$\{queryString\(params\)\}`/,
  "listBackups uses expected path template with query string"
);
assert.match(
  method,
  /expectedStatuses:\s*\[200\]/,
  "listBackups treats 200 as the only success status"
);
assert.match(method, /token: accessToken/, "listBackups forwards the caller's access token");
assert.match(
  method,
  /auth: accessToken === undefined/,
  "listBackups defers to the ambient token when none is passed explicitly"
);
assert.doesNotMatch(
  method,
  /,\s*body\s*[,}]/,
  "listBackups does not send a body it has no business sending"
);

const paramsDefault = matchDeclaration(backupsApi, /\n {4}params: BackupsListBackupsParams/);
assert.match(paramsDefault, /=\s*\{\}/, "listBackups defaults params to an empty object");

const queryStringFn = matchMethodBlock(backupsApi, /\nfunction queryString\(/);
assert.match(
  queryStringFn,
  /value !== undefined && value !== null/,
  "queryString skips undefined/null values"
);
assert.match(queryStringFn, /new URLSearchParams\(\)/, "queryString builds via URLSearchParams");

assert.ok(
  packageJson.scripts["test:backups-list-backups"],
  "package.json registers test:backups-list-backups"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-list-backups"),
  "test:backups runs test:backups-list-backups"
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
  const lineEnd = source.indexOf("\n", start + 1);
  assert.notEqual(lineEnd, -1, `Missing declaration terminator for: ${startPattern}`);
  return source.slice(start, lineEnd);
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

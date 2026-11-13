import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#getSchedule: verifies the method issues the
// right HTTP verb, hits the right URL template, sends no body, and treats 200 as
// the only success status -- independent of how backups.md happens to word it.

const method = matchMethodBlock(backupsApi, /\n  getSchedule\(/);

assert.match(
  method,
  /this\.client\.request<BackupsScheduleResponse>\(/,
  "getSchedule delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/\$\{connectionId\}\/schedule`/,
  "getSchedule uses expected path template"
);
assert.doesNotMatch(
  method,
  /method:\s*"(POST|PUT|PATCH|DELETE)"/,
  "getSchedule does not override the default GET verb"
);
assert.doesNotMatch(
  method,
  /,\s*body\s*[,}]/,
  "getSchedule does not send a body it has no business sending"
);
assert.match(
  method,
  /expectedStatuses:\s*\[200\]/,
  "getSchedule treats 200 as the only success status"
);

// getSchedule and createOrUpdateSchedule/deleteSchedule share the exact same URL
// template but must be distinguished purely by HTTP verb + expected status --
// this guards against the GET accidentally being wired to the POST/DELETE path.
assert.doesNotMatch(
  method,
  /expectedStatuses:\s*\[201\]/,
  "getSchedule does not reuse the create route's 201 expectation"
);
assert.doesNotMatch(
  method,
  /expectedStatuses:\s*\[204\]/,
  "getSchedule does not reuse the delete route's 204 expectation"
);

assert.ok(
  packageJson.scripts["test:backups-get-schedule"],
  "package.json registers test:backups-get-schedule"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-get-schedule"),
  "test:backups runs test:backups-get-schedule"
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

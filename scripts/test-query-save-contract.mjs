import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const queryApi = readFileSync("src/lib/api/engine/query.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for QueryApi#save: verifies the request is validated
// (name, sql, description length, tags count) before any network call, the
// route targets POST /{connectionId}/saved, and it expects a 201 --
// independent of query.md.

const method = matchMethodBlock(queryApi, /\n {2}save\(/);
assert.match(method, /validateSaveRequest\(body\)/, "save validates the full request via validateSaveRequest");
assert.match(method, /return Promise\.resolve\(validationFailure</, "save short-circuits with a resolved validationFailure() on invalid input");
assert.match(method, /`\$\{QUERY_BASE\}\/\$\{connectionId\}\/saved`/, "save builds its URL from QUERY_BASE plus the connection id plus /saved");
assert.match(method, /method:\s*"POST"/, "save issues POST");
assert.match(method, /body,/, "save sends the caller-supplied body");
assert.match(method, /expectedStatuses:\s*\[201\]/, "save expects a 201 Created response");

const validationIndex = method.search(/validateSaveRequest\(body\)/);
const requestIndex = method.search(/this\.client\.request</);
assert.ok(validationIndex !== -1 && requestIndex !== -1 && validationIndex < requestIndex, "save validates before issuing the request");

// validateSaveRequest must check every documented constraint: sql length
// (via the shared validator), name presence, name length, description
// length, and tags count. Missing any one of these lets invalid data reach
// the backend for a guaranteed 422 instead of failing fast client-side.
const validator = matchMethodBlock(queryApi, /function validateSaveRequest\(/);
assert.match(validator, /validateSqlRequest\(body\.sql, MAX_SQL_LENGTH\)\.errors/, "validateSaveRequest reuses the shared SQL validator for body.sql");
assert.match(validator, /!body\.name\.trim\(\)/, "validateSaveRequest rejects a blank/whitespace-only name");
assert.match(validator, /body\.name\.length > 255/, "validateSaveRequest rejects a name longer than 255 characters");
assert.match(validator, /body\.description !== undefined && body\.description\.length > MAX_SAVE_DESCRIPTION_LENGTH/, "validateSaveRequest rejects an over-length description only when one is provided");
assert.match(validator, /body\.tags !== undefined && body\.tags\.length > MAX_SAVE_TAGS/, "validateSaveRequest rejects too many tags only when tags are provided");

// MAX_SAVE_DESCRIPTION_LENGTH and MAX_SAVE_TAGS must actually carry the
// documented-in-code values (2,000 chars / 20 tags) that validateSaveRequest
// enforces -- a silent constant drift would desync the two.
assert.match(queryApi, /const MAX_SAVE_DESCRIPTION_LENGTH = 2_000;/, "MAX_SAVE_DESCRIPTION_LENGTH is 2,000");
assert.match(queryApi, /const MAX_SAVE_TAGS = 20;/, "MAX_SAVE_TAGS is 20");

assert.ok(packageJson.scripts["test:query-save"], "package.json registers test:query-save");
assert.ok(
  packageJson.scripts["test:query"].includes("npm run test:query-save"),
  "test:query runs test:query-save"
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

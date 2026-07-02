import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const queryApi = readFileSync("src/lib/api/engine/query.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for QueryApi#execute: verifies the SQL is validated
// before any network call, the route targets /{connectionId}/execute, and the
// request/response wiring is sound -- independent of query.md.

const method = matchMethodBlock(queryApi, /\n {2}execute\(/);
assert.match(method, /validateSqlRequest\(body\.sql, MAX_SQL_LENGTH\)/, "execute validates body.sql against MAX_SQL_LENGTH before sending");
assert.match(method, /return Promise\.resolve\(validationFailure</, "execute short-circuits with a resolved validationFailure() on invalid input");
assert.match(method, /`\$\{QUERY_BASE\}\/\$\{connectionId\}\/execute`/, "execute builds its URL from QUERY_BASE plus the connection id plus /execute");
assert.match(method, /method:\s*"POST"/, "execute issues POST");
assert.match(method, /body,/, "execute sends the caller-supplied body");
assert.match(method, /token,/, "execute forwards the caller's token");
assert.match(method, /auth:\s*true/, "execute marks the request as authenticated");
assert.match(method, /signal,/, "execute forwards the caller's AbortSignal");

const validationIndex = method.search(/validateSqlRequest\(body\.sql, MAX_SQL_LENGTH\)/);
const requestIndex = method.search(/this\.client\.request</);
assert.ok(validationIndex !== -1 && requestIndex !== -1 && validationIndex < requestIndex, "execute validates before issuing the request");

// execute does not declare expectedStatuses -- the backend always answers 200
// (even query failures are 200 with a populated `error` field), so it must
// rely on the client's [200] default rather than accidentally widening it.
assert.doesNotMatch(method, /expectedStatuses/, "execute relies on the default [200] expected status (the backend never returns a non-200 success)");

assert.ok(packageJson.scripts["test:query-execute"], "package.json registers test:query-execute");
assert.ok(packageJson.scripts["test:query"], "package.json includes aggregate test:query script");
assert.ok(
  packageJson.scripts["test:query"].includes("npm run test:query-execute"),
  "test:query runs test:query-execute"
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

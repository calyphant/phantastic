import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const queryApi = readFileSync("src/lib/api/engine/query.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for QueryApi#describe: verifies the SQL is validated
// before any network call and the route targets /{connectionId}/describe --
// independent of query.md.

const method = matchMethodBlock(queryApi, /\n {2}describe\(/);
assert.match(method, /validateSqlRequest\(body\.sql, MAX_SQL_LENGTH\)/, "describe validates body.sql against MAX_SQL_LENGTH before sending");
assert.match(method, /return Promise\.resolve\(validationFailure</, "describe short-circuits with a resolved validationFailure() on invalid input");
assert.match(method, /`\$\{QUERY_BASE\}\/\$\{connectionId\}\/describe`/, "describe builds its URL from QUERY_BASE plus the connection id plus /describe");
assert.match(method, /method:\s*"POST"/, "describe issues POST");
assert.match(method, /body,/, "describe sends the caller-supplied body");
assert.match(method, /token,/, "describe forwards the caller's token");
assert.match(method, /auth:\s*true/, "describe marks the request as authenticated");

const validationIndex = method.search(/validateSqlRequest\(body\.sql, MAX_SQL_LENGTH\)/);
const requestIndex = method.search(/this\.client\.request</);
assert.ok(validationIndex !== -1 && requestIndex !== -1 && validationIndex < requestIndex, "describe validates before issuing the request");

assert.ok(packageJson.scripts["test:query-describe"], "package.json registers test:query-describe");
assert.ok(
  packageJson.scripts["test:query"].includes("npm run test:query-describe"),
  "test:query runs test:query-describe"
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

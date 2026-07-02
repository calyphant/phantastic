import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const queryApi = readFileSync("src/lib/api/engine/query.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for QueryApi#explain: verifies the SQL is validated
// before any network call and the route targets /{connectionId}/explain --
// independent of query.md.

const method = matchMethodBlock(queryApi, /\n {2}explain\(/);
assert.match(method, /validateSqlRequest\(body\.sql, MAX_SQL_LENGTH\)/, "explain validates body.sql against MAX_SQL_LENGTH before sending");
assert.match(method, /return Promise\.resolve\(validationFailure</, "explain short-circuits with a resolved validationFailure() on invalid input");
assert.match(method, /`\$\{QUERY_BASE\}\/\$\{connectionId\}\/explain`/, "explain builds its URL from QUERY_BASE plus the connection id plus /explain");
assert.match(method, /method:\s*"POST"/, "explain issues POST");
assert.match(method, /body,/, "explain sends the caller-supplied body");
assert.match(method, /token,/, "explain forwards the caller's token");
assert.match(method, /auth:\s*true/, "explain marks the request as authenticated");

const validationIndex = method.search(/validateSqlRequest\(body\.sql, MAX_SQL_LENGTH\)/);
const requestIndex = method.search(/this\.client\.request</);
assert.ok(validationIndex !== -1 && requestIndex !== -1 && validationIndex < requestIndex, "explain validates before issuing the request");

// getExplainEligibility is a purely client-side helper distinct from the
// network-calling explain() -- it must reject non-DML statements and
// already-wrapped EXPLAIN input before the caller ever hits the network.
const eligibility = matchMethodBlock(queryApi, /\n {2}getExplainEligibility\(/);
assert.match(eligibility, /stripSqlComments\(sql\)\.trim\(\)/, "getExplainEligibility strips comments before inspecting the statement");
assert.match(eligibility, /!stripped\)\s*return\s*\{\s*isDmlExplainable:\s*false/, "getExplainEligibility rejects empty input");
assert.match(eligibility, /\/\^explain\\b\/i\.test\(stripped\)/, "getExplainEligibility rejects input already prefixed with EXPLAIN");
assert.match(eligibility, /EXPLAINABLE_SQL_PATTERN\.test\(stripped\)/, "getExplainEligibility checks the statement against EXPLAINABLE_SQL_PATTERN");
assert.match(eligibility, /return\s*\{\s*isDmlExplainable:\s*true\s*\}/, "getExplainEligibility returns isDmlExplainable: true for an eligible statement");

// EXPLAINABLE_SQL_PATTERN must anchor to the start of the statement and cover
// every DML form the backend's EXPLAIN endpoint accepts.
assert.match(
  queryApi,
  /const EXPLAINABLE_SQL_PATTERN = \/\^\(select\|with\|insert\|update\|delete\|merge\|values\)\\b\/i;/,
  "EXPLAINABLE_SQL_PATTERN anchors to statement start and covers select/with/insert/update/delete/merge/values"
);

assert.ok(packageJson.scripts["test:query-explain"], "package.json registers test:query-explain");
assert.ok(
  packageJson.scripts["test:query"].includes("npm run test:query-explain"),
  "test:query runs test:query-explain"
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

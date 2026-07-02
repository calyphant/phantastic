import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const queryApi = readFileSync("src/lib/api/engine/query.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for QueryApi#explainAi: verifies it validates against
// the AI-specific (shorter) SQL length limit -- not the general 100k limit --
// before hitting /{connectionId}/explain-ai. The AI endpoint has its own,
// tighter length budget because the model has a bounded context window, so
// reusing the general validator here would let oversized input reach the
// backend and waste quota on a guaranteed 422 -- independent of query.md.

const method = matchMethodBlock(queryApi, /\n {2}explainAi\(/);
assert.match(method, /this\.validateExplainAiInput\(body\)/, "explainAi validates via validateExplainAiInput, not the general SQL validator directly");
assert.match(method, /return Promise\.resolve\(validationFailure</, "explainAi short-circuits with a resolved validationFailure() on invalid input");
assert.match(method, /`\$\{QUERY_BASE\}\/\$\{connectionId\}\/explain-ai`/, "explainAi builds its URL from QUERY_BASE plus the connection id plus /explain-ai");
assert.match(method, /method:\s*"POST"/, "explainAi issues POST");
assert.match(method, /body,/, "explainAi sends the caller-supplied body");

const validationIndex = method.search(/this\.validateExplainAiInput\(body\)/);
const requestIndex = method.search(/this\.client\.request</);
assert.ok(validationIndex !== -1 && requestIndex !== -1 && validationIndex < requestIndex, "explainAi validates before issuing the request");

// validateExplainAiInput must delegate to the shared SQL validator using the
// AI-specific max length constant, not MAX_SQL_LENGTH.
const validator = matchMethodBlock(queryApi, /\n {2}validateExplainAiInput\(/);
assert.match(validator, /validateSqlRequest\(body\.sql, MAX_AI_SQL_LENGTH\)/, "validateExplainAiInput validates against MAX_AI_SQL_LENGTH, not the general MAX_SQL_LENGTH");

// MAX_AI_SQL_LENGTH must actually be smaller than MAX_SQL_LENGTH -- otherwise
// the "AI has its own tighter budget" distinction is meaningless.
const maxSqlLength = Number(queryApi.match(/const MAX_SQL_LENGTH = ([\d_]+);/)?.[1]?.replace(/_/g, ""));
const maxAiSqlLength = Number(queryApi.match(/const MAX_AI_SQL_LENGTH = ([\d_]+);/)?.[1]?.replace(/_/g, ""));
assert.ok(Number.isFinite(maxSqlLength) && Number.isFinite(maxAiSqlLength), "sanity: parsed both length constants as numbers");
assert.ok(maxAiSqlLength < maxSqlLength, "MAX_AI_SQL_LENGTH is strictly smaller than MAX_SQL_LENGTH");

assert.ok(packageJson.scripts["test:query-explain-ai"], "package.json registers test:query-explain-ai");
assert.ok(
  packageJson.scripts["test:query"].includes("npm run test:query-explain-ai"),
  "test:query runs test:query-explain-ai"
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

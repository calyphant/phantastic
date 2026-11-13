import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const queryApi = readFileSync("src/lib/api/engine/query.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for QueryApi#deleteSaved: verifies it targets
// DELETE /{connectionId}/saved/{queryId} and expects a 204 -- independent of
// query.md.

const method = matchMethodBlock(queryApi, /\n {2}deleteSaved\(/);
assert.match(method, /`\$\{QUERY_BASE\}\/\$\{connectionId\}\/saved\/\$\{queryId\}`/, "deleteSaved builds its URL from QUERY_BASE plus the connection id plus /saved plus the query id");
assert.match(method, /method:\s*"DELETE"/, "deleteSaved issues DELETE");
assert.match(method, /expectedStatuses:\s*\[204\]/, "deleteSaved expects a 204 No Content response");
assert.doesNotMatch(method, /\bbody:/, "deleteSaved sends no request body");

// deleteSaved must accept queryId as a distinct parameter from connectionId
// -- guards against the two being collapsed or swapped in the path template.
assert.match(method, /deleteSaved\(\s*connectionId:\s*string,\s*queryId:\s*string,/, "deleteSaved's signature takes connectionId and queryId as separate parameters");

assert.ok(packageJson.scripts["test:query-delete-saved"], "package.json registers test:query-delete-saved");
assert.ok(
  packageJson.scripts["test:query"].includes("npm run test:query-delete-saved"),
  "test:query runs test:query-delete-saved"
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

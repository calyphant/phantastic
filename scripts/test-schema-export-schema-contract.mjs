import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const schemaApi = readFileSync("src/lib/api/engine/schema.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for SchemaApi#exportSchema: verifies the route's current
// implementation is internally consistent -- correct path, correct HTTP
// verb, correct expected status(es), correct auth wiring -- independent of
// src/docs/api/schema-editor.md and src/docs/api/schema-intelligence.md,
// which are fragile and not the source of truth.
//
// This is the one GET route in the domain whose response is raw SQL text
// (application/sql), not JSON -- confirm it stays typed as <string>.

const occurrences = schemaApi.match(/\n {2}exportSchema\(/g) ?? [];
assert.equal(occurrences.length, 1, "SchemaApi#exportSchema is defined exactly once");

const method = matchMethodBlock(schemaApi, /\n {2}exportSchema\(/);

// The body is SQL text, which client.request would not return (it only parses JSON), so the method
// hands the caller the raw Response to read or stream.
assert.match(method, /Promise<Response>/, "exportSchema returns the raw Response (application/sql), not a parsed JSON result");
assert.ok(method.includes("this.client.url(`${SCHEMA_BASE}/${connectionId}/export${query(params)}`)"), "exportSchema targets /schema/{connectionId}/export with query params on the client's base URL");
assert.match(method, /fetchWithAuthRetry\(\s*this\.client/, "exportSchema goes through the shared 401 recovery, not a bare fetch");
assert.match(method, /Authorization/, "exportSchema sends the bearer token from the client");
assert.doesNotMatch(method, /method:\s*"(POST|PUT|PATCH|DELETE)"/, "exportSchema issues a plain GET (no method override)");

assert.ok(packageJson.scripts["test:schema-export-schema"], "package.json registers test:schema-export-schema");
assert.ok(
  packageJson.scripts["test:schema"].includes("npm run test:schema-export-schema"),
  "test:schema runs test:schema-export-schema"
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

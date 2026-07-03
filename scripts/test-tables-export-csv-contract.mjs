import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#exportCsv: verifies the route's current
// implementation is internally consistent, independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}exportCsv\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#exportCsv is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}exportCsv\(/);

assert.match(method, /params:\s*TableExportParams\s*=\s*\{\}/, "exportCsv defaults params to an empty object");
assert.match(method, /Promise<Response>/, "exportCsv returns a raw Response (streamed body), not a parsed ApiResult");
assert.match(method, /this\.raw\(/, "exportCsv routes through the shared raw() fetch helper");
assert.match(method, /this\.tablePath\(connectionId,\s*tableName\)/, "exportCsv builds its path via the shared tablePath() helper");
assert.match(method, /\/export\/csv\$\{query\(params\)\}/, "exportCsv appends /export/csv plus the serialized query string");

assert.ok(packageJson.scripts["test:tables-export-csv"], "package.json registers test:tables-export-csv");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-export-csv"),
  "test:tables runs test:tables-export-csv"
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

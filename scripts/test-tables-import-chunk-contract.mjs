import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#importChunk: verifies the route's
// current implementation is internally consistent, independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}importChunk\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#importChunk is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}importChunk\(/);

assert.match(method, /body:\s*TableImportChunkRequest/, "importChunk requires a TableImportChunkRequest body");
assert.match(method, /this\.request<TableImportChunkResponse>\(/, "importChunk routes through the shared request() helper and returns a TableImportChunkResponse");
assert.match(method, /\$\{TABLES_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}\/import\/chunk`/, "importChunk targets TABLES_BASE plus an encoded connectionId plus /import/chunk");
assert.match(method, /"POST"/, "importChunk issues POST");
assert.match(method, /\[202\]/, "importChunk expects 202 Accepted, not the default 200 -- ingestion is asynchronous relative to the response");

assert.ok(packageJson.scripts["test:tables-import-chunk"], "package.json registers test:tables-import-chunk");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-import-chunk"),
  "test:tables runs test:tables-import-chunk"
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

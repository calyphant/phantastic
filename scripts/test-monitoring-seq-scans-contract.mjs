import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const monitoringApi = readFileSync("src/lib/api/platform/monitoring.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for MonitoringApi#listSeqScans -- verifies the method
// hits the right path/verb/status and forwards auth correctly, independent
// of how monitoring.md happens to word the route.

const method = matchMethodBlock(monitoringApi, /\n {2}listSeqScans\(/);
assert.match(method, /params:\s*MonitoringSchemaParams\s*=\s*\{\}/, "listSeqScans defaults params to an empty object");
assert.match(method, /this\.get<[^(]*>\(\s*connectionId,\s*`\/seq-scans\$\{query\(params\)\}`,\s*token,\s*signal\s*\)/, "listSeqScans appends the query() serialization of params to /seq-scans");

const helper = matchMethodBlock(monitoringApi, /private get<T>\(/);
assert.match(helper, /method:\s*"GET"/, "shared get() helper issues GET");
assert.match(helper, /expectedStatuses:\s*\[200\]/, "shared get() helper expects 200");

assert.match(monitoringApi, /const MONITORING_BASE = "\/monitoring";/, "MONITORING_BASE is declared as /monitoring");

assert.ok(packageJson.scripts["test:monitoring-seq-scans"], "package.json registers test:monitoring-seq-scans");
assert.ok(
  packageJson.scripts["test:monitoring"].includes("npm run test:monitoring-seq-scans"),
  "test:monitoring runs test:monitoring-seq-scans"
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

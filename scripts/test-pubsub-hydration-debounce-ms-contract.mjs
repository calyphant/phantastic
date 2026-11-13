import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const pubsubApi = readFileSync("src/lib/api/engine/pubsub.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for PubSubApi#hydrationDebounceMs: verifies it
// returns the module-level debounce constant rather than a hardcoded literal
// that could drift from it.

const method = matchMethodBlock(pubsubApi, /\n {2}hydrationDebounceMs\(/);
assert.match(method, /\(\): number \{/, "hydrationDebounceMs takes no params and returns a number");
assert.match(method, /return HYDRATION_DEBOUNCE_MS;/, "hydrationDebounceMs returns the shared HYDRATION_DEBOUNCE_MS constant, not a hardcoded literal");

assert.match(pubsubApi, /const HYDRATION_DEBOUNCE_MS = 250;/, "HYDRATION_DEBOUNCE_MS is declared as 250ms");

assert.ok(
  packageJson.scripts["test:pubsub-hydration-debounce-ms"],
  "package.json registers test:pubsub-hydration-debounce-ms"
);
assert.ok(
  packageJson.scripts["test:pubsub"].includes("npm run test:pubsub-hydration-debounce-ms"),
  "test:pubsub runs test:pubsub-hydration-debounce-ms"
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

import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const pubsubApi = readFileSync("src/lib/api/engine/pubsub.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for PubSubApi#classifyWebSocketClose: verifies every
// known close code maps to its own distinct classification and unknown codes
// fall through to "unknown" -- independent of
// src/docs/api/sse-pubsub-websocket.md, which is fragile and not the source
// of truth.

const method = matchMethodBlock(pubsubApi, /\n {2}classifyWebSocketClose\(/);

assert.match(method, /code: number\): PubSubWebSocketCloseType/, "classifyWebSocketClose takes a numeric code and returns a PubSubWebSocketCloseType");

const expectedMap = {
  4001: "missing_token",
  4003: "access_revoked",
  4009: "connection_limit",
  1008: "rate_limited",
  1009: "message_too_big",
  1000: "normal",
  1001: "server_going_away",
  1006: "abnormal",
};
for (const [code, type] of Object.entries(expectedMap)) {
  assert.match(
    method,
    new RegExp(`if \\(code === ${code}\\) return "${type}";`),
    `classifyWebSocketClose maps code ${code} to "${type}"`
  );
}
assert.match(method, /return "unknown";/, "classifyWebSocketClose falls back to 'unknown' for any other code");

// Each mapped code must appear exactly once as an `if` branch -- catches two
// close codes silently colliding on the same classification.
const ifBranches = [...method.matchAll(/if \(code === (\d+)\) return "([a-z_]+)";/g)];
assert.equal(ifBranches.length, Object.keys(expectedMap).length, "classifyWebSocketClose has exactly one branch per known close code");
const codesInOrder = ifBranches.map(([, code]) => code);
assert.equal(new Set(codesInOrder).size, codesInOrder.length, "no close code is checked more than once");
const typesReturned = ifBranches.map(([, , type]) => type);
assert.equal(new Set(typesReturned).size, typesReturned.length, "no two close codes are mapped to the same classification");

// The type union declared in types.ts must exactly match the set of literals
// this function can actually return (plus "unknown").
const types = readFileSync("src/lib/api/types.ts", "utf8");
const closeTypeUnion = matchDeclaration(types, /export type PubSubWebSocketCloseType =/);
const declaredTypeLiterals = [...closeTypeUnion.matchAll(/"([a-z_]+)"/g)].map(([, v]) => v);
const returnedTypeLiterals = [...typesReturned, "unknown"];
assert.deepEqual(
  [...new Set(declaredTypeLiterals)].sort(),
  [...new Set(returnedTypeLiterals)].sort(),
  "PubSubWebSocketCloseType's declared literals exactly match what classifyWebSocketClose can return"
);

assert.ok(
  packageJson.scripts["test:pubsub-classify-websocket-close"],
  "package.json registers test:pubsub-classify-websocket-close"
);
assert.ok(
  packageJson.scripts["test:pubsub"].includes("npm run test:pubsub-classify-websocket-close"),
  "test:pubsub runs test:pubsub-classify-websocket-close"
);

function matchDeclaration(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing declaration start: ${startPattern}`);
  const semicolon = source.indexOf(";", start);
  assert.notEqual(semicolon, -1, `Missing declaration terminator for: ${startPattern}`);
  return source.slice(start, semicolon + 1);
}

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

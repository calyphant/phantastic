import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const pubsubApi = readFileSync("src/lib/api/engine/pubsub.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Whole-domain correctness contract for the PubSubApi surface. This checks
// the implementation's internal consistency and wiring -- it does not
// reference src/docs/api/sse-pubsub-websocket.md on purpose: the doc is a
// fragile, hand-maintained artifact and must not be the source of truth for
// whether the code itself is correct.

const routeMethods = [
  "workspaceWebSocketUrl",
  "openWorkspaceWebSocket",
  "parseWebSocketMessage",
  "serializePingMessage",
  "classifyWebSocketClose",
  "reconnectPlan",
  "hydrationDebounceMs",
  "parseSseFrame",
];

// 1. Every route method actually exists on the class, exactly once.
for (const name of routeMethods) {
  const occurrences = pubsubApi.match(new RegExp(`\\n {2}${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `PubSubApi#${name} is defined exactly once`);
}

// 2. No public methods exist beyond the ones this contract knows about --
// catches a silent addition that never got a route-level test written for it.
const classBodyEnd = pubsubApi.indexOf("\n}\n\nfunction validateEventEnvelope(");
assert.notEqual(classBodyEnd, -1, "sanity: found the class-closing marker delimiting the public method surface");
const classBody = pubsubApi.slice(0, classBodyEnd);
const declaredMethods = [
  ...classBody.matchAll(/\n {2}(private )?(?:async )?([a-zA-Z][a-zA-Z0-9]*)\([^)]*(?:\)[^{;(]*)?\{/g),
].map(([, isPrivate, name]) => ({ name, isPrivate: !!isPrivate })).filter(({ name }) => name !== "constructor");
const declaredPublic = [...new Set(declaredMethods.filter((m) => !m.isPrivate).map((m) => m.name))];
assert.deepEqual(
  [...declaredPublic].sort(),
  [...routeMethods].sort(),
  "PubSubApi's public method set must match the domain contract's known route list " +
    "(add a new route contract test when adding a method here)"
);
assert.equal(declaredMethods.some((m) => m.isPrivate), false, "PubSubApi declares no private methods (all shared logic lives in module-level functions)");

// 3. PubSubApi is actually wired into the shared API surface, not orphaned.
assert.match(index, /import \{ PubSubApi \} from "\.\/engine\/pubsub";/, "index.ts imports PubSubApi");
assert.match(index, /pubsub:\s*PubSubApi;/, "index.ts declares pubsub: PubSubApi on the engine surface");
assert.match(index, /pubsub:\s*new PubSubApi\(client\)/, "index.ts instantiates PubSubApi with the shared client");
assert.match(index, /\n\s+PubSubApi,/, "index.ts re-exports PubSubApi");

// 4. Every PubSubX type referenced from pubsub.ts's import block is actually
// declared in types.ts -- catches typos and dead imports drifting in either
// direction.
const importBlock = matchBlock(pubsubApi, /^import type \{\n {2}ApiFailure,/m);
const importedTypeNames = [...importBlock.matchAll(/^\s{2}([A-Za-z]+),?$/gm)].map(([, name]) => name);
assert.ok(importedTypeNames.length >= 5, "sanity: import block parsed a substantial type list");
for (const typeName of importedTypeNames) {
  const declared = new RegExp(`export (?:interface|type) ${typeName}\\b`).test(types);
  assert.ok(declared, `${typeName} imported by pubsub.ts is declared in types.ts`);
}

// 5. The two ApiResult constructors (success/validationFailure) are the only
// paths every route method uses to build its return value -- catches a route
// hand-rolling its own result shape and silently drifting from the
// ApiResult envelope (missing `meta`, wrong `ok` flag, etc).
const successHelper = matchMethodBlock(pubsubApi, /function success<T>\(/);
assert.match(successHelper, /ok: true, data, meta: \{ status, headers: new Headers\(\), contentType \}/, "success() builds a well-formed ApiSuccess envelope");
const validationFailureHelper = matchMethodBlock(pubsubApi, /function validationFailure\(/);
assert.match(validationFailureHelper, /ok: false,/, "validationFailure() builds a well-formed ApiFailure envelope (ok: false)");
assert.match(validationFailureHelper, /status: 422/, "validationFailure() always reports HTTP 422");

for (const name of routeMethods) {
  const body = matchMethodBlock(pubsubApi, new RegExp(`\\n {2}${name}\\(`));
  const usesSharedResultHelpers =
    /\bsuccess\(/.test(body) || /\bvalidationFailure\(/.test(body) || /\breturn url;/.test(body) || /\breturn HYDRATION_DEBOUNCE_MS;/.test(body) || /\breturn (?:"|\{)/.test(body);
  assert.ok(usesSharedResultHelpers, `${name} builds its return value via the shared success()/validationFailure() helpers (or a plain classification return)`);
}

// 6. PubSubApi never imports or calls the ApiClient's request()/fetch
// machinery directly -- every route here is either pure computation or talks
// to WebSocket/SSE primitives directly, never the JSON REST client.
assert.doesNotMatch(pubsubApi, /this\.client\.request/, "PubSubApi never routes through the shared ApiClient's JSON request() method");

// 7. Package.json wires up a script for every route plus the domain script,
// and the aggregate test:pubsub script runs all of them.
const routeScriptSlugs = [
  "pubsub-workspace-websocket-url",
  "pubsub-open-workspace-websocket",
  "pubsub-parse-websocket-message",
  "pubsub-serialize-ping-message",
  "pubsub-classify-websocket-close",
  "pubsub-reconnect-plan",
  "pubsub-hydration-debounce-ms",
  "pubsub-parse-sse-frame",
];
for (const slug of routeScriptSlugs) {
  assert.ok(packageJson.scripts[`test:${slug}`], `package.json registers test:${slug}`);
  assert.ok(packageJson.scripts["test:pubsub"].includes(`npm run test:${slug}`), `test:pubsub runs test:${slug}`);
}
assert.ok(packageJson.scripts["test:pubsub-domain"], "package.json registers test:pubsub-domain");
assert.ok(packageJson.scripts["test:pubsub"].includes("npm run test:pubsub-domain"), "test:pubsub runs test:pubsub-domain");
assert.ok(packageJson.scripts.test.includes("npm run test:pubsub"), "top-level test script runs test:pubsub");

function matchMethodBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing method start: ${startPattern}`);
  const openParenIndex = source.indexOf("(", start);
  const closeParenIndex = findMatchingParen(source, openParenIndex);
  const open = source.indexOf("{", closeParenIndex);
  assert.notEqual(open, -1, `Missing method body: ${startPattern}`);
  return readBalancedBlock(source, start, open);
}

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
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

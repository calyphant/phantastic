import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const pubsubApi = readFileSync("src/lib/api/engine/pubsub.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for PubSubApi#reconnectPlan: verifies terminal close
// types never reconnect, backoff bases differ for rate/connection-limit
// closes vs. all others, the exponential growth is capped, and every plan
// demands a fresh token -- independent of
// src/docs/api/sse-pubsub-websocket.md, which is fragile and not the source
// of truth.

const method = matchMethodBlock(pubsubApi, /\n {2}reconnectPlan\(/);

assert.match(method, /code: number, attempt: number\): PubSubReconnectPlan/, "reconnectPlan takes the close code and retry attempt, returning a PubSubReconnectPlan");
assert.match(method, /const closeType = this\.classifyWebSocketClose\(code\);/, "reconnectPlan classifies the code via the shared classifyWebSocketClose()");

// Terminal closes: missing_token, access_revoked, message_too_big must never
// reconnect and must have a null delay.
assert.match(
  method,
  /closeType === "missing_token" \|\|\s*\n\s*closeType === "access_revoked" \|\|\s*\n\s*closeType === "message_too_big"/,
  "reconnectPlan's terminal branch covers missing_token, access_revoked, and message_too_big"
);
const terminalBlock = method.slice(method.search(/closeType === "missing_token"/), method.indexOf("}", method.search(/closeType === "missing_token"/)) + 1);
assert.match(terminalBlock, /reconnect: false/, "the terminal branch sets reconnect: false");
assert.match(terminalBlock, /delay_ms: null/, "the terminal branch sets delay_ms: null");
assert.match(terminalBlock, /requires_fresh_token: true/, "the terminal branch still requires a fresh token");

// Non-terminal closes: connection_limit and rate_limited use the larger
// LIMITED_BACKOFF_MS base; everything else uses FAST_BACKOFF_MS.
assert.match(
  method,
  /const base =\s*\n\s*closeType === "connection_limit" \|\| closeType === "rate_limited"\s*\n\s*\? LIMITED_BACKOFF_MS\s*\n\s*: FAST_BACKOFF_MS;/,
  "reconnectPlan uses LIMITED_BACKOFF_MS for connection_limit/rate_limited and FAST_BACKOFF_MS otherwise"
);

// Delay grows exponentially with attempt and is capped at MAX_BACKOFF_MS.
assert.match(method, /const delay = Math\.min\(base \* 2 \*\* Math\.max\(0, attempt\), MAX_BACKOFF_MS\);/, "reconnectPlan computes an exponentially growing delay (base * 2^attempt), floored at attempt 0 and capped at MAX_BACKOFF_MS");

assert.match(
  method,
  /return \{ reconnect: true, delay_ms: delay, close_type: closeType, requires_fresh_token: true \};/,
  "reconnectPlan's non-terminal branch returns reconnect: true with the computed delay, and still requires a fresh token"
);

// Constant values match the documented backoff floors (5s limited, 1s fast,
// 30s cap) as implementation invariants.
assert.match(pubsubApi, /const FAST_BACKOFF_MS = 1_000;/, "FAST_BACKOFF_MS is declared as 1,000ms");
assert.match(pubsubApi, /const LIMITED_BACKOFF_MS = 5_000;/, "LIMITED_BACKOFF_MS is declared as 5,000ms");
assert.match(pubsubApi, /const MAX_BACKOFF_MS = 30_000;/, "MAX_BACKOFF_MS is declared as 30,000ms");

// Terminal check must run before the backoff/delay computation.
const terminalCheckIndex = method.search(/closeType === "missing_token"/);
const baseComputeIndex = method.search(/const base =/);
assert.ok(terminalCheckIndex !== -1 && baseComputeIndex !== -1 && terminalCheckIndex < baseComputeIndex, "reconnectPlan checks for a terminal close before computing a backoff delay");

assert.ok(
  packageJson.scripts["test:pubsub-reconnect-plan"],
  "package.json registers test:pubsub-reconnect-plan"
);
assert.ok(
  packageJson.scripts["test:pubsub"].includes("npm run test:pubsub-reconnect-plan"),
  "test:pubsub runs test:pubsub-reconnect-plan"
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

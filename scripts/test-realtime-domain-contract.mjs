import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const pubsubApi = readFileSync("src/lib/api/engine/pubsub.ts", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const aiApi = readFileSync("src/lib/api/ai/ai.ts", "utf8");
const queryApi = readFileSync("src/lib/api/engine/query.ts", "utf8");
const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const aiStream = readFileSync("src/lib/api/ai/stream.ts", "utf8");
const engineStream = readFileSync("src/lib/api/engine/stream.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Whole-domain correctness contract for the realtime surface: SSE (query,
// table, AI) and the workspace WebSocket (teams + pubsub). This checks
// cross-cutting invariants that no single per-route test can catch -- e.g.
// two domains independently classifying the same close code differently, or
// two SSE parsers disagreeing on frame-boundary syntax. It intentionally
// does not reference src/docs/api/sse-pubsub-websocket.md: the doc is a
// fragile, hand-maintained artifact and must not be the source of truth for
// whether the code itself is internally consistent.

// 1. The workspace WebSocket URL path is built identically by PubSubApi
// (which opens the socket) and TeamsApi (which documents/exposes its own
// classifier for the same endpoint) -- if these drift, one of them is
// pointing at the wrong route.
assert.match(pubsubApi, /const WORKSPACE_WS_PATH = "\/teams\/workspaces";/, "pubsub.ts's WORKSPACE_WS_PATH is /teams/workspaces");
assert.match(teamsApi, /const TEAMS_BASE = "\/teams";/, "teams.ts's TEAMS_BASE is /teams");
assert.match(
  teamsApi,
  /`\$\{TEAMS_BASE\}\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}\/ws`/,
  "teams.ts builds the workspace WebSocket path as TEAMS_BASE + /workspaces/{id}/ws"
);
assert.match(
  pubsubApi,
  /`\$\{WORKSPACE_WS_PATH\}\/\$\{encodeURIComponent\(workspaceId\)\}\/ws`/,
  "pubsub.ts builds the workspace WebSocket path as WORKSPACE_WS_PATH + /{id}/ws"
);
// TEAMS_BASE + "/workspaces" must equal WORKSPACE_WS_PATH exactly, or the
// two modules are silently targeting different routes for the "same" socket.
const teamsBase = teamsApi.match(/const TEAMS_BASE = "([^"]+)";/)?.[1];
const workspaceWsPath = pubsubApi.match(/const WORKSPACE_WS_PATH = "([^"]+)";/)?.[1];
assert.equal(`${teamsBase}/workspaces`, workspaceWsPath, "TeamsApi's TEAMS_BASE + '/workspaces' equals PubSubApi's WORKSPACE_WS_PATH");

// 2. Close codes shared between TeamsApi#classifyWorkspaceWebSocketClose and
// PubSubApi#classifyWebSocketClose (4001, 4003, 1008) must classify to the
// same underlying meaning in both places -- they describe the same wire
// protocol from two different call sites (one documents/validates the raw
// handshake, the other drives reconnect logic).
const teamsCloseFn = matchMethodBlock(teamsApi, /classifyWorkspaceWebSocketClose\(code: number\): TeamsWorkspaceWebSocketCloseType \{/);
const pubsubCloseFn = matchMethodBlock(pubsubApi, /\n {2}classifyWebSocketClose\(/);
assert.match(teamsCloseFn, /code === 4001/);
assert.match(teamsCloseFn, /return "missing_token"/);
assert.match(pubsubCloseFn, /code === 4001/);
assert.match(pubsubCloseFn, /return "missing_token"/);
assert.match(teamsCloseFn, /code === 4003/);
assert.match(teamsCloseFn, /return "access_revoked_or_invalid"/);
assert.match(pubsubCloseFn, /code === 4003/);
assert.match(pubsubCloseFn, /return "access_revoked"/);
assert.match(teamsCloseFn, /code === 1008/);
assert.match(teamsCloseFn, /return "rate_limited"/);
assert.match(pubsubCloseFn, /code === 1008/);
assert.match(pubsubCloseFn, /return "rate_limited"/);

// 3. Both WebSocket client message serializers/validators agree that "ping"
// is the only legal client-to-server message type -- catches one domain
// silently allowing a broadcast/command message type the server would
// reject at the frame level.
const pubsubClientMessageType = matchDeclaration(types, /export type PubSubWebSocketClientMessage =/);
assert.match(pubsubClientMessageType, /PubSubWebSocketPingMessage/);
assert.doesNotMatch(pubsubClientMessageType, /PubSubWebSocketPongMessage|PubSubWorkspaceEventEnvelope/);
const teamsClientMessageType = matchDeclaration(types, /export type TeamsWorkspaceWebSocketClientMessage =/);
assert.match(teamsClientMessageType, /TeamsWorkspaceWebSocketPingMessage/);
assert.doesNotMatch(teamsClientMessageType, /TeamsWorkspaceWebSocketPongMessage|TeamsWorkspaceSignalEvent/);

// 4. All three SSE consumers (AI, query, table) parse frames on the same
// wire convention: extract only `data:` lines, strip the 5-char prefix, and
// treat a blank line as the frame boundary. A parser silently deviating
// here (e.g. requiring `data: ` with the space, or splitting on a
// single \n) would desync from the server's actual SSE framing.
for (const [label, source] of [
  ["ai/stream.ts", aiStream],
  ["engine/stream.ts", engineStream],
]) {
  assert.match(source, /line\.startsWith\("data:"\)/, `${label} extracts only data: lines`);
  assert.match(source, /line\.slice\(5\)\.trimStart\(\)/, `${label} strips the 5-char 'data:' prefix and leading whitespace`);
  assert.match(source, /findBoundary/, `${label} uses a frame-boundary scanner, not a naive fixed split`);
}
assert.match(queryApi, /line\.startsWith\("data:"\)/, "query.ts extracts only data: lines");
assert.match(queryApi, /line\.slice\(5\)\.trimStart\(\)/, "query.ts strips the 5-char 'data:' prefix and leading whitespace");

// 5. Both generator-based SSE readers (ai/stream.ts, engine/stream.ts) flush
// a trailing unterminated frame after the reader signals done, using the
// same "decode remaining bytes, then re-run the frame drain with a
// synthetic terminator" pattern -- catches one of the two silently dropping
// a final partial frame.
for (const [label, source] of [
  ["ai/stream.ts", aiStream],
  ["engine/stream.ts", engineStream],
]) {
  assert.match(source, /buffer \+= decoder\.decode\(\);/, `${label} flushes the decoder after the reader signals done`);
  assert.match(source, /yield\* drainFrames\(`\$\{buffer\}\\n\\n`,/, `${label} re-drains the final buffer with a synthetic blank-line terminator`);
  assert.match(source, /reader\.releaseLock\(\)/, `${label} releases the reader lock in a finally block`);
  assert.match(source, /DOMException.*AbortError/, `${label} distinguishes an AbortError from a genuine stream failure`);
}

// 6. Every SSE-opening route (AI generate-sql/explain, query stream, table
// stream) attaches a Bearer Authorization header from the same
// token-resolution precedence: an explicit token/option first, falling back
// to the shared client's ambient access token -- catches one route silently
// sending an unauthenticated SSE request.
const aiOpenStream = matchMethodBlock(aiApi, /private async openStream\(/);
assert.match(aiOpenStream, /this\.client\.accessToken\(\)/, "ai.ts's openStream() resolves the token via the shared client's accessToken()");
assert.match(aiOpenStream, /headers\.set\("Authorization", `Bearer \$\{token\}`\)/, "ai.ts's openStream() sets a Bearer Authorization header when a token is available");
const queryStreamEvents = matchMethodBlock(queryApi, /\n {2}async streamEvents\(/);
assert.match(queryStreamEvents, /options\.token \?\? this\.client\.accessToken\(\)/, "query.ts's streamEvents() resolves the token from an explicit option or the shared client's ambient token");
assert.match(queryStreamEvents, /headers\.set\("Authorization", `Bearer \$\{token\}`\)/, "query.ts's streamEvents() sets a Bearer Authorization header when a token is available");
const tablesRaw = matchMethodBlock(tablesApi, /private raw\(/);
assert.match(tablesRaw, /this\.client\.accessToken\(\)/, "tables.ts's raw() resolves the token via the shared client's accessToken()");
assert.match(tablesRaw, /Authorization.*Bearer \$\{token\}/, "tables.ts's raw() sets a Bearer Authorization header when a token is available");

// 7. Every domain object here is actually wired into the shared API surface
// (checked per-domain elsewhere for full detail; this is a cross-cutting
// sanity check that all five realtime-relevant classes are present
// together, since a partially-wired realtime surface is worse than a fully
// missing one -- some routes would silently work while others 404).
const index = readFileSync("src/lib/api/index.ts", "utf8");
for (const className of ["PubSubApi", "TeamsApi", "AiApi", "QueryApi", "TablesApi"]) {
  assert.match(index, new RegExp(`\\n\\s+${className},`), `index.ts re-exports ${className}`);
}

// 8. Package.json aggregates every realtime-relevant domain script under
// the top-level test script, and a dedicated top-level realtime-domain
// script exists that itself depends on nothing being newly un-registered.
for (const aggregate of ["test:pubsub", "test:teams", "test:ai", "test:query", "test:tables"]) {
  assert.ok(packageJson.scripts[aggregate], `package.json registers aggregate ${aggregate}`);
  assert.ok(packageJson.scripts.test.includes(`npm run ${aggregate}`), `top-level test script runs ${aggregate}`);
}
assert.ok(packageJson.scripts["test:realtime-domain"], "package.json registers test:realtime-domain");
assert.ok(packageJson.scripts.test.includes("npm run test:realtime-domain"), "top-level test script runs test:realtime-domain");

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

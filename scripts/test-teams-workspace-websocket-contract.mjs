import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeDoc = sectionBetween(
  teamsDoc,
  "#### WebSocket /workspaces/{workspace_id}/ws",
  "### Changelog"
);

assert.match(routeDoc, /Streams real-time workspace signals/);
assert.match(routeDoc, /query token must be scoped to this exact workspace/);
assert.match(
  routeDoc,
  /`token` \| string \| Yes \| Workspace-scoped JWT access token or redeemed share-link guest session token/
);
assert.match(routeDoc, /Does not use the `Authorization` header/);
assert.match(routeDoc, /WebSocket token is passed as the `token` query parameter/);
assert.match(routeDoc, /Accepts workspace-scoped JWT access tokens/);
assert.match(routeDoc, /Rejects account-scoped JWT access tokens/);
assert.match(routeDoc, /Accepts redeemed share-link guest session tokens/);
assert.match(routeDoc, /Does not accept API keys/);
assert.match(routeDoc, /Missing `token` \| Closes with code `4001`/);
assert.match(routeDoc, /Invalid\/stale\/wrong-workspace token \| Closes with code `4003`/);
assert.match(routeDoc, /\{ "type": "ping" \}/);
assert.match(routeDoc, /\{ "type": "pong" \}/);
assert.match(routeDoc, /Workspace events are JSON-serialized `SignalEvent` payloads/);
assert.match(routeDoc, /`event` \| string \| Event name, max 64 chars/);
assert.match(routeDoc, /`workspace_id` \| UUID string \| Workspace whose stream emitted the event/);
assert.match(routeDoc, /`entity_id` \| string or null/);
assert.match(routeDoc, /`role` \| string or null/);
assert.match(routeDoc, /Additional fields \| any/);
assert.match(routeDoc, /burst of 50 frames, refilling at 5 frames per second/);
assert.match(routeDoc, /closes with code `1008` and reason `Rate limit exceeded`/);
assert.match(routeDoc, /exponential backoff starting at no less than 5 seconds/);
assert.match(routeDoc, /`workspace_deleted`/);
assert.match(routeDoc, /`member_left`/);
assert.match(routeDoc, /`share_link_revoked`/);
assert.match(routeDoc, /Use WebSocket only for realtime workspace refresh hints/);
assert.match(routeDoc, /Debounce HTTP hydration/);
assert.match(routeDoc, /Treat query `token` as sensitive/);
assert.match(routeDoc, /Do not write WebSocket URLs containing tokens/);
assert.match(routeDoc, /On `4003`, assume the current token no longer has stream access/);

for (const closeCode of ["4001", "4003", "1008"]) {
  assert.match(routeDoc, new RegExp("`" + closeCode + "`"), `doc includes close code ${closeCode}`);
}

const pingMessage = matchBlock(types, /export interface TeamsWorkspaceWebSocketPingMessage \{/);
assert.match(pingMessage, /type: "ping";/);

const pongMessage = matchBlock(types, /export interface TeamsWorkspaceWebSocketPongMessage \{/);
assert.match(pongMessage, /type: "pong";/);

const signalEvent = matchBlock(types, /export interface TeamsWorkspaceSignalEvent \{/);
assert.match(signalEvent, /event: string;/);
assert.match(signalEvent, /workspace_id: string;/);
assert.match(signalEvent, /entity_id: string \| null;/);
assert.match(signalEvent, /role: string \| null;/);
assert.match(signalEvent, /\[key: string\]: unknown;/);

const clientMessage = matchDeclaration(types, /export type TeamsWorkspaceWebSocketClientMessage =/);
assert.match(clientMessage, /TeamsWorkspaceWebSocketPingMessage/);
assert.doesNotMatch(clientMessage, /TeamsWorkspaceSignalEvent|TeamsWorkspaceWebSocketPongMessage/);

const serverMessage = matchDeclaration(types, /export type TeamsWorkspaceWebSocketServerMessage =/);
assert.match(serverMessage, /TeamsWorkspaceWebSocketPingMessage/);
assert.match(serverMessage, /TeamsWorkspaceWebSocketPongMessage/);
assert.match(serverMessage, /TeamsWorkspaceSignalEvent/);

const closeCode = matchDeclaration(types, /export type TeamsWorkspaceWebSocketCloseCode =/);
assert.match(closeCode, /4001 \| 4003 \| 1008/);

const closeType = matchDeclaration(types, /export type TeamsWorkspaceWebSocketCloseType =/);
for (const value of ["missing_token", "access_revoked_or_invalid", "rate_limited", "unknown"]) {
  assert.match(closeType, new RegExp(value));
}

const workspaceWebSocketUrl = matchMethodBlock(
  teamsApi,
  /  workspaceWebSocketUrl\(workspaceId: string, token: string\): ApiResult<string> \{/
);
assert.match(workspaceWebSocketUrl, /mergeValidationResults\(/);
assert.match(workspaceWebSocketUrl, /validateWorkspaceIdInput\(workspaceId\)/);
assert.match(workspaceWebSocketUrl, /validateWorkspaceWebSocketTokenInput\(token\)/);
assert.match(workspaceWebSocketUrl, /validationFailure<string>\(validation\.errors\)/);
assert.match(
  workspaceWebSocketUrl,
  /`\$\{TEAMS_BASE\}\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}\/ws`/
);
assert.match(workspaceWebSocketUrl, /websocketUrlFromHttpUrl\(httpUrl\)/);
assert.match(workspaceWebSocketUrl, /url\.searchParams\.set\("token", token\)/);
assert.match(workspaceWebSocketUrl, /data: url\.toString\(\)/);
assert.doesNotMatch(workspaceWebSocketUrl, /Authorization|body:|expectedStatuses/);

const openWorkspaceWebSocket = matchMethodBlock(
  teamsApi,
  /  openWorkspaceWebSocket\(\n\s+workspaceId: string,\n\s+token: string,\n\s+protocols\?: string \| string\[],\n\s+webSocketConstructor\?: typeof WebSocket \| null\n\s+\): ApiResult<WebSocket> \{/
);
assert.match(openWorkspaceWebSocket, /this\.workspaceWebSocketUrl\(workspaceId, token\)/);
assert.match(openWorkspaceWebSocket, /webSocketConstructor \?\?/);
assert.match(openWorkspaceWebSocket, /typeof globalThis\.WebSocket === "undefined" \? null : globalThis\.WebSocket/);
assert.match(openWorkspaceWebSocket, /if \(!WebSocketConstructor\)/);
assert.match(openWorkspaceWebSocket, /WebSocket is not available/);
assert.match(openWorkspaceWebSocket, /new WebSocketConstructor\(url\.data, protocols\)/);
assert.match(openWorkspaceWebSocket, /status: 101/);
assert.doesNotMatch(openWorkspaceWebSocket, /= WebSocket|Authorization|fetch|request<|body:/);

const closeClassifier = matchMethodBlock(
  teamsApi,
  /  classifyWorkspaceWebSocketClose\(code: number\): TeamsWorkspaceWebSocketCloseType \{/
);
assert.match(closeClassifier, /code === 4001/);
assert.match(closeClassifier, /return "missing_token"/);
assert.match(closeClassifier, /code === 4003/);
assert.match(closeClassifier, /return "access_revoked_or_invalid"/);
assert.match(closeClassifier, /code === 1008/);
assert.match(closeClassifier, /return "rate_limited"/);
assert.match(closeClassifier, /return "unknown"/);

const workspaceValidator = matchBlock(
  teamsApi,
  /function validateWorkspaceIdInput\(workspaceId: string\): ValidationResult \{/
);
assert.match(workspaceValidator, /workspace_id is required/);
assert.match(workspaceValidator, /workspace_id must be a UUID/);

const tokenValidator = matchBlock(
  teamsApi,
  /function validateWorkspaceWebSocketTokenInput\(token: string\): ValidationResult \{/
);
assert.match(tokenValidator, /token is required/);
assert.doesNotMatch(tokenValidator, /UUID_PATTERN|workspace_id|target_user_id|email/);

const urlHelper = matchBlock(
  teamsApi,
  /function websocketUrlFromHttpUrl\(httpUrl: string\): string \{/
);
assert.match(urlHelper, /globalThis\.location/);
assert.match(urlHelper, /"http:\/\/localhost"/);
assert.match(urlHelper, /new URL\(httpUrl, runtimeOrigin\)/);
assert.match(urlHelper, /url\.protocol === "https:"/);
assert.match(urlHelper, /url\.protocol = "wss:"/);
assert.match(urlHelper, /url\.protocol === "http:"/);
assert.match(urlHelper, /url\.protocol = "ws:"/);
assert.match(urlHelper, /return url\.toString\(\)/);

assert.ok(
  packageJson.scripts["test:teams-workspace-websocket"],
  "package includes route contract script"
);
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-workspace-websocket"),
  "aggregate teams script runs workspace websocket contract"
);

function sectionBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `Missing section start: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(end, -1, `Missing section end: ${endMarker}`);
  return source.slice(start, end);
}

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
  const signatureEnd = source.indexOf("):", start);
  assert.notEqual(signatureEnd, -1, `Missing method return type: ${startPattern}`);
  const open = source.indexOf("{", signatureEnd);
  assert.notEqual(open, -1, `Missing method body: ${startPattern}`);
  return readBalancedBlock(source, start, open);
}

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
  if (open === -1) return matchDeclaration(source, startPattern);
  return readBalancedBlock(source, start, open);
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

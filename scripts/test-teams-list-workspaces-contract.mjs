import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const client = readFileSync("src/lib/api/client.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const workspacesPage = readFileSync("src/routes/(app)/workspaces/+page.svelte", "utf8");
const invitePage = readFileSync("src/routes/share/[token]/+page.svelte", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

assert.match(teamsDoc, /#### GET \/workspaces/);
assert.match(teamsDoc, /Requires `Authorization: Bearer <access_token>` with an interactive account-scoped JWT access token/);
assert.match(teamsDoc, /Does not accept a request body, query parameters, or path parameters/);
assert.match(teamsDoc, /Returns workspaces sorted newest first by workspace `created_at`/);
assert.match(teamsDoc, /Does not mutate user state, workspace state, membership state, auth versions, API keys, or notification state/);
assert.match(teamsDoc, /Empty result:\n\n```json\n\{\n  "workspaces": \[\]\n\}/);
for (const field of [
  "workspaces",
  "workspaces[].id",
  "workspaces[].name",
  "workspaces[].slug",
  "workspaces[].subdomain",
  "workspaces[].billing_tier",
  "workspaces[].role",
  "workspaces[].created_at",
]) {
  assert.ok(teamsDoc.includes(`\`${field}\``), `doc includes ${field}`);
}
for (const status of ["200", "401", "403", "500", "503"]) {
  assert.match(teamsDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
for (const detail of [
  "Authorization header missing.",
  "Token has expired.",
  "Invalid token.",
  "Invalid token type. Use an access token.",
  "User is no longer active.",
  "Token has been revoked.",
  "Invalid or expired API key.",
  "Invalid or expired share guest session.",
  "Interactive account access token required for workspace listing.",
  "Share-link guests cannot perform account operations.",
  "Database not ready.",
]) {
  assert.ok(teamsDoc.includes(detail), `doc includes error detail ${detail}`);
  assert.ok(teamsApi.includes(detail), `TeamsApi classifies ${detail}`);
}

const workspaceRole = matchDeclaration(types, /export type TeamsWorkspaceRole =/);
for (const role of ["owner", "admin", "editor", "viewer"]) {
  assert.match(workspaceRole, new RegExp(`"${role}"`), `role includes ${role}`);
}

const workspace = matchBlock(types, /export interface TeamsWorkspace \{/);
for (const field of [
  "id: string;",
  "name: string;",
  "slug: string;",
  "subdomain: string | null;",
  "billing_tier: string;",
  "role: TeamsWorkspaceRole;",
  "created_at: string;",
]) {
  assert.ok(workspace.includes(field), `workspace includes ${field}`);
}

const response = matchBlock(types, /export interface TeamsListWorkspacesResponse \{/);
assert.match(response, /workspaces: TeamsWorkspace\[\];/);

const failureType = matchDeclaration(types, /export type TeamsListWorkspacesFailureType =/);
for (const failure of [
  "TeamsAccountAuthFailureType",
  "interactive_account_access_required",
  "share_guest_forbidden",
  "unknown",
]) {
  assert.match(failureType, new RegExp(failure), `failure type includes ${failure}`);
}
assert.doesNotMatch(failureType, /validation|not_found|rate_limited/);

const listWorkspaces = matchBlock(
  teamsApi,
  /  listWorkspaces\(\n\s+interactiveAccessToken\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<TeamsListWorkspacesResponse>> \{/
);
assert.match(listWorkspaces, /`\$\{TEAMS_BASE\}\/workspaces`/);
assert.match(listWorkspaces, /method: "GET"/);
assert.match(listWorkspaces, /token: interactiveAccessToken/);
assert.match(listWorkspaces, /auth: interactiveAccessToken === undefined/);
assert.match(listWorkspaces, /signal,/);
assert.match(listWorkspaces, /expectedStatuses: \[200\]/);
assert.doesNotMatch(listWorkspaces, /body:/);
assert.match(workspacesPage, /refreshAccountSession\(\)/);
assert.match(workspacesPage, /listWorkspaces\(accountSession\.accessToken\)/);
assert.match(invitePage, /refreshAccountSession\(\)/);
assert.match(invitePage, /listWorkspaces\(accountSession\.accessToken\)/);

const classifier = matchBlock(
  teamsApi,
  /  classifyListWorkspacesFailure\(failure: ApiFailure\): TeamsListWorkspacesFailureType \{/
);
assert.match(classifier, /classifyTeamsAccountAuthFailure\(failure\)/);
assert.match(classifier, /return accountAuthFailure/);
assert.match(classifier, /return "interactive_account_access_required"/);
assert.match(classifier, /return "share_guest_forbidden"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(classifier, /422|validation|404|not_found/);

assert.match(client, /const API_VERSION_PREFIX = "\/api\/v1";/);
assert.match(client, /normalizeVersionedBaseUrl\(options\.baseUrl \?\? env\.PUBLIC_API_BASE_URL \?\? ""\)/);
assert.match(client, /if \(trimmed\.endsWith\(API_VERSION_PREFIX\)\) return trimmed;/);
assert.match(client, /return `\$\{trimmed\}\$\{API_VERSION_PREFIX\}`;/);
assert.match(teamsApi, /const TEAMS_BASE = "\/teams";/);
assert.match(index, /teams: TeamsApi;/);
assert.match(index, /teams: new TeamsApi\(client\)/);
assert.match(index, /export \{ ApiClient, AuthApi, TeamsApi, UsersApi \};/);
assert.ok(packageJson.scripts["test:teams-list-workspaces"], "package includes route contract script");
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-list-workspaces"),
  "aggregate teams script runs list workspaces contract"
);


function matchDeclaration(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing declaration start: ${startPattern}`);
  const semicolon = source.indexOf(";", start);
  assert.notEqual(semicolon, -1, `Missing declaration terminator for: ${startPattern}`);
  return source.slice(start, semicolon + 1);
}

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
  if (open === -1) return matchDeclaration(source, startPattern);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail(`Missing closing brace for: ${startPattern}`);
}

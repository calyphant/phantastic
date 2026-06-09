import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const teamSettingsPage = readFileSync("src/routes/(app)/w/[workspaceSlug]/settings/team/+page.svelte", "utf8");
const limitsPage = readFileSync("src/routes/(app)/w/[workspaceSlug]/settings/billing/limits/+page.svelte", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeDoc = sectionBetween(
  teamsDoc,
  "#### GET /workspaces/{workspace_id}/members",
  "#### POST /workspaces/{workspace_id}/invite"
);

assert.match(routeDoc, /List active membership rows for an active workspace/);
assert.match(routeDoc, /Requires viewer access to the requested workspace/);
assert.match(
  routeDoc,
  /Accepts interactive workspace-scoped access tokens, workspace-scoped API keys, and share-link guest sessions/
);
assert.match(routeDoc, /Rejects account-scoped tokens and credentials scoped to another workspace/);
assert.match(routeDoc, /Verifies the workspace is still active before returning members/);
assert.match(routeDoc, /Does not expose member emails, names, avatars, profile fields/);
assert.match(routeDoc, /Does not mutate workspace state, membership state, auth versions/);
assert.match(routeDoc, /\| `workspace_id` \| UUID string \| Yes \|/);
assert.match(routeDoc, /\*\*Request\*\*\n\nNo request body\./);

for (const field of ["members", "members[].user_id", "members[].role", "members[].joined_at"]) {
  assert.ok(routeDoc.includes(`\`${field}\``), `doc includes ${field}`);
}
for (const status of ["200", "401", "403", "404", "422", "500", "503"]) {
  assert.match(routeDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
for (const detail of [
  "Token is not scoped to this workspace.",
  "Not a member of this active workspace.",
  "Workspace not found.",
]) {
  assert.ok(routeDoc.includes(detail), `doc includes error detail ${detail}`);
  assert.ok(teamsApi.includes(detail), `TeamsApi classifies ${detail}`);
}

const member = matchBlock(types, /export interface TeamsWorkspaceMember \{/);
for (const field of ["user_id: string;", "role: TeamsWorkspaceRole;", "joined_at: string;"]) {
  assert.ok(member.includes(field), `member includes ${field}`);
}
assert.doesNotMatch(member, /email|name|avatar|profile|invite|api_key/);

const response = matchBlock(types, /export interface TeamsListWorkspaceMembersResponse \{/);
assert.match(response, /members: TeamsWorkspaceMember\[\];/);
assert.doesNotMatch(response, /workspace_id|users|profiles|invites/);

const failureType = matchDeclaration(types, /export type TeamsListWorkspaceMembersFailureType =/);
for (const failure of [
  "TeamsAccountAuthFailureType",
  "workspace_scope_mismatch",
  "workspace_membership_missing",
  "workspace_not_found",
  "validation",
  "unknown",
]) {
  assert.match(failureType, new RegExp(failure), `failure type includes ${failure}`);
}
assert.doesNotMatch(
  failureType,
  /owner_role_required|current_owner_required|share_guest_workspace_forbidden|subdomain_unavailable|rate_limited/
);

const listWorkspaceMembers = matchMethodBlock(
  teamsApi,
  /  listWorkspaceMembers\(\n\s+workspaceId: string,\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<TeamsListWorkspaceMembersResponse>> \{/
);
assert.match(listWorkspaceMembers, /validateWorkspaceIdInput\(workspaceId\)/);
assert.match(
  listWorkspaceMembers,
  /validationFailure<TeamsListWorkspaceMembersResponse>\(validation\.errors\)/
);
assert.match(
  listWorkspaceMembers,
  /`\$\{TEAMS_BASE\}\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}\/members`/
);
assert.match(listWorkspaceMembers, /method: "GET"/);
assert.match(listWorkspaceMembers, /token: credential/);
assert.match(listWorkspaceMembers, /auth: credential === undefined/);
assert.match(listWorkspaceMembers, /signal,/);
assert.match(listWorkspaceMembers, /expectedStatuses: \[200\]/);
assert.doesNotMatch(listWorkspaceMembers, /body:/);
assert.doesNotMatch(listWorkspaceMembers, /method: "POST"|method: "PATCH"|method: "DELETE"/);

assert.match(teamSettingsPage, /getAccessToken: readAccessToken/);
assert.match(teamSettingsPage, /listWorkspaceMembers\(workspace\?\.id \?\? ""\)/);
assert.match(limitsPage, /getAccessToken: readAccessToken/);
assert.match(limitsPage, /listWorkspaceMembers\(workspace\?\.id \?\? ""\)/);

const classifier = matchBlock(
  teamsApi,
  /  classifyListWorkspaceMembersFailure\(failure: ApiFailure\): TeamsListWorkspaceMembersFailureType \{/
);
assert.match(classifier, /classifyTeamsAccountAuthFailure\(failure\)/);
assert.match(classifier, /return accountAuthFailure/);
assert.match(classifier, /return "workspace_scope_mismatch"/);
assert.match(classifier, /return "workspace_membership_missing"/);
assert.match(classifier, /return "workspace_not_found"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(
  classifier,
  /201|204|owner_role_required|current_owner_required|share_guest_workspace_forbidden|rate_limited/
);

const validator = matchBlock(
  teamsApi,
  /function validateWorkspaceIdInput\(workspaceId: string\): ValidationResult \{/
);
assert.match(teamsApi, /const UUID_PATTERN = /);
assert.match(validator, /workspace_id is required/);
assert.match(validator, /workspace_id must be a UUID/);

assert.ok(
  packageJson.scripts["test:teams-list-workspace-members"],
  "package includes route contract script"
);
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-list-workspace-members"),
  "aggregate teams script runs list workspace members contract"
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

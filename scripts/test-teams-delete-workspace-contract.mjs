import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const workspacesPage = readFileSync("src/routes/(app)/workspaces/+page.svelte", "utf8");
const generalPage = readFileSync("src/routes/(app)/w/[workspaceSlug]/settings/general/+page.svelte", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeDoc = sectionBetween(
  teamsDoc,
  "#### DELETE /workspaces/{workspace_id}",
  "#### GET /workspaces/{workspace_id}/members"
);

assert.match(routeDoc, /Soft-delete an active workspace/);
assert.match(routeDoc, /Requires a valid bearer credential scoped to the same `workspace_id`/);
assert.match(
  routeDoc,
  /Allows interactive workspace-scoped access tokens and workspace-scoped API keys/
);
assert.match(
  routeDoc,
  /Rejects account-scoped tokens, credentials scoped to another workspace, share-link guests/
);
assert.match(routeDoc, /Does not accept a request body or query parameters/);
assert.match(routeDoc, /Bumps the workspace auth version in the same transaction/);
assert.match(routeDoc, /Publishes a `workspace_deleted` security signal/);
assert.match(routeDoc, /Returns `204 No Content` and no response body/);
assert.match(routeDoc, /\| `workspace_id` \| UUID string \| Yes \|/);
assert.match(routeDoc, /\*\*Request\*\*\n\nNo request body\./);
assert.match(routeDoc, /\*\*Response — `204 No Content`\*\*\n\nNo response body\./);

for (const status of ["204", "401", "403", "404", "422", "500", "503"]) {
  assert.match(routeDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
for (const detail of [
  "Token is not scoped to this workspace.",
  "Share-link guests have viewer-only workspace access.",
  "Not a member of this active workspace.",
  "Requires owner role.",
  "Only the current workspace owner can delete this workspace.",
  "Workspace not found.",
]) {
  assert.ok(routeDoc.includes(detail), `doc includes error detail ${detail}`);
  assert.ok(teamsApi.includes(detail), `TeamsApi classifies ${detail}`);
}

const failureType = matchDeclaration(types, /export type TeamsDeleteWorkspaceFailureType =/);
for (const failure of [
  "TeamsAccountAuthFailureType",
  "workspace_scope_mismatch",
  "share_guest_workspace_forbidden",
  "workspace_membership_missing",
  "owner_role_required",
  "current_owner_required",
  "workspace_not_found",
  "validation",
  "unknown",
]) {
  assert.match(failureType, new RegExp(failure), `failure type includes ${failure}`);
}
assert.doesNotMatch(
  failureType,
  /subdomain_tier_unavailable|subdomain_unavailable|interactive_account_access_required|rate_limited/
);

const deleteWorkspace = matchMethodBlock(
  teamsApi,
  /  deleteWorkspace\(\n\s+workspaceId: string,\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<void>> \{/
);
assert.match(deleteWorkspace, /validateWorkspaceIdInput\(workspaceId\)/);
assert.match(deleteWorkspace, /validationFailure<void>\(validation\.errors\)/);
assert.match(
  deleteWorkspace,
  /`\$\{TEAMS_BASE\}\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}`/
);
assert.match(deleteWorkspace, /method: "DELETE"/);
assert.match(deleteWorkspace, /token: credential/);
assert.match(deleteWorkspace, /auth: credential === undefined/);
assert.match(deleteWorkspace, /signal,/);
assert.match(deleteWorkspace, /expectedStatuses: \[204\]/);
assert.doesNotMatch(deleteWorkspace, /body:/);
assert.doesNotMatch(deleteWorkspace, /expectedStatuses: \[200\]/);

assert.match(workspacesPage, /prepareWorkspaceEntry\(/);
assert.match(workspacesPage, /deleteWorkspace\(id, entry\.refresh\.accessToken\)/);
assert.match(generalPage, /getAccessToken: readAccessToken/);
assert.match(generalPage, /deleteWorkspace\(workspace\?\.id \?\? ""\)/);

const classifier = matchBlock(
  teamsApi,
  /  classifyDeleteWorkspaceFailure\(failure: ApiFailure\): TeamsDeleteWorkspaceFailureType \{/
);
assert.match(classifier, /classifyTeamsAccountAuthFailure\(failure\)/);
assert.match(classifier, /return accountAuthFailure/);
assert.match(classifier, /return "workspace_scope_mismatch"/);
assert.match(classifier, /return "share_guest_workspace_forbidden"/);
assert.match(classifier, /return "workspace_membership_missing"/);
assert.match(classifier, /return "owner_role_required"/);
assert.match(classifier, /return "current_owner_required"/);
assert.match(classifier, /return "workspace_not_found"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(
  classifier,
  /201|subdomain_tier_unavailable|subdomain_unavailable|rate_limited/
);

const validator = matchBlock(
  teamsApi,
  /function validateWorkspaceIdInput\(workspaceId: string\): ValidationResult \{/
);
assert.match(teamsApi, /const UUID_PATTERN = /);
assert.match(validator, /workspace_id is required/);
assert.match(validator, /workspace_id must be a UUID/);

assert.ok(
  packageJson.scripts["test:teams-delete-workspace"],
  "package includes route contract script"
);
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-delete-workspace"),
  "aggregate teams script runs delete workspace contract"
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

import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const teamSettingsPage = readFileSync("src/routes/(app)/w/[workspaceSlug]/settings/team/+page.svelte", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeDoc = sectionBetween(
  teamsDoc,
  "#### DELETE /workspaces/{workspace_id}/members/{target_user_id}",
  "#### POST /workspaces/{workspace_id}/transfer-ownership"
);

assert.match(routeDoc, /Remove an active workspace member from the workspace/);
assert.match(routeDoc, /Requires a workspace-scoped credential for `workspace_id`/);
assert.match(routeDoc, /Rejects share-link guest sessions/);
assert.match(routeDoc, /Requires the current actor role to be at least `admin`/);
assert.match(routeDoc, /Locks the actor and target membership rows/);
assert.match(routeDoc, /Requires the target member to still exist/);
assert.match(routeDoc, /Allows an actor to remove only members with a strictly lower role/);
assert.match(routeDoc, /Does not remove owners by admins or peers/);
assert.match(routeDoc, /Does not serve as a self-leave route/);
assert.match(routeDoc, /Bumps the workspace auth version and commits/);
assert.match(routeDoc, /broadcasts `member_left`/);
assert.match(routeDoc, /\| `workspace_id` \| UUID string \| Yes \|/);
assert.match(routeDoc, /\| `target_user_id` \| UUID string \| Yes \|/);
assert.match(routeDoc, /\*\*Response — `204 No Content`\*\*\n\nNo response body\./);

for (const status of ["204", "401", "403", "404", "422", "500", "503"]) {
  assert.match(routeDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
for (const detail of [
  "Token is not scoped to this workspace.",
  "Share-link guests have viewer-only workspace access.",
  "Not a member of this active workspace.",
  "Requires admin role.",
  "Cannot remove a member with equal or higher role.",
  "Member not found.",
]) {
  assert.ok(routeDoc.includes(detail), `doc includes error detail ${detail}`);
  assert.ok(teamsApi.includes(detail), `TeamsApi classifies ${detail}`);
}

const failureType = matchDeclaration(types, /export type TeamsRemoveWorkspaceMemberFailureType =/);
for (const failure of [
  "TeamsAccountAuthFailureType",
  "workspace_scope_mismatch",
  "share_guest_workspace_forbidden",
  "workspace_membership_missing",
  "admin_role_required",
  "target_role_not_removable",
  "member_not_found",
  "validation",
  "unknown",
]) {
  assert.match(failureType, new RegExp(failure), `failure type includes ${failure}`);
}
assert.doesNotMatch(
  failureType,
  /owner_role_required|current_owner_required|workspace_not_found|assigned_role_not_allowed|target_role_not_manageable|subdomain_unavailable/
);

const removeWorkspaceMember = matchMethodBlock(
  teamsApi,
  /  removeWorkspaceMember\(\n\s+workspaceId: string,\n\s+targetUserId: string,\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<void>> \{/
);
assert.match(removeWorkspaceMember, /mergeValidationResults\(/);
assert.match(removeWorkspaceMember, /validateWorkspaceIdInput\(workspaceId\)/);
assert.match(removeWorkspaceMember, /validateTargetUserIdInput\(targetUserId\)/);
assert.match(removeWorkspaceMember, /validationFailure<void>\(validation\.errors\)/);
assert.match(
  removeWorkspaceMember,
  /`\$\{TEAMS_BASE\}\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}\/members\/\$\{encodeURIComponent\(targetUserId\)\}`/
);
assert.match(removeWorkspaceMember, /method: "DELETE"/);
assert.match(removeWorkspaceMember, /token: credential/);
assert.match(removeWorkspaceMember, /auth: credential === undefined/);
assert.match(removeWorkspaceMember, /signal,/);
assert.match(removeWorkspaceMember, /expectedStatuses: \[204\]/);
assert.doesNotMatch(removeWorkspaceMember, /body:/);
assert.doesNotMatch(
  removeWorkspaceMember,
  /method: "PATCH"|method: "POST"|expectedStatuses: \[200\]/
);

assert.match(teamSettingsPage, /getAccessToken: readAccessToken/);
assert.match(teamSettingsPage, /removeWorkspaceMember\(workspace\?\.id \?\? "", userId\)/);

const classifier = matchMethodBlock(
  teamsApi,
  /  classifyRemoveWorkspaceMemberFailure\(failure: ApiFailure\): TeamsRemoveWorkspaceMemberFailureType \{/
);
assert.match(classifier, /classifyTeamsAccountAuthFailure\(failure\)/);
assert.match(classifier, /return accountAuthFailure/);
assert.match(classifier, /return "workspace_scope_mismatch"/);
assert.match(classifier, /return "share_guest_workspace_forbidden"/);
assert.match(classifier, /return "workspace_membership_missing"/);
assert.match(classifier, /return "admin_role_required"/);
assert.match(classifier, /return "target_role_not_removable"/);
assert.match(classifier, /return "member_not_found"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(
  classifier,
  /201|200|owner_role_required|current_owner_required|assigned_role_not_allowed|workspace_not_found/
);

const workspaceValidator = matchBlock(
  teamsApi,
  /function validateWorkspaceIdInput\(workspaceId: string\): ValidationResult \{/
);
assert.match(workspaceValidator, /workspace_id is required/);
assert.match(workspaceValidator, /workspace_id must be a UUID/);

const targetValidator = matchBlock(
  teamsApi,
  /function validateTargetUserIdInput\(targetUserId: string\): ValidationResult \{/
);
assert.match(targetValidator, /target_user_id is required/);
assert.match(targetValidator, /target_user_id must be a UUID/);
assert.match(targetValidator, /UUID_PATTERN/);

assert.ok(
  packageJson.scripts["test:teams-remove-workspace-member"],
  "package includes route contract script"
);
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-remove-workspace-member"),
  "aggregate teams script runs remove workspace member contract"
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

import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const teamSettingsPage = readFileSync("src/routes/(app)/w/[workspaceSlug]/settings/team/+page.svelte", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeDoc = sectionBetween(
  teamsDoc,
  "#### PATCH /workspaces/{workspace_id}/members/{target_user_id}",
  "#### DELETE /workspaces/{workspace_id}/members/{target_user_id}"
);

assert.match(routeDoc, /Change an active workspace member's role/);
assert.match(routeDoc, /Requires a workspace-scoped credential for `workspace_id`/);
assert.match(routeDoc, /Rejects share-link guest sessions/);
assert.match(routeDoc, /Requires the current actor role to be at least `admin`/);
assert.match(routeDoc, /Locks the actor and target membership rows/);
assert.match(routeDoc, /Requires the target member to still exist/);
assert.match(routeDoc, /Allows an actor to manage only members with a strictly lower role/);
assert.match(routeDoc, /Allows assigning only roles strictly lower than the actor's current role/);
assert.match(routeDoc, /Does not transfer ownership/);
assert.match(routeDoc, /Bumps the workspace auth version and commits/);
assert.match(routeDoc, /\| `workspace_id` \| UUID string \| Yes \|/);
assert.match(routeDoc, /\| `target_user_id` \| UUID string \| Yes \|/);
assert.match(routeDoc, /\| `role` \| string \| Yes \|/);

for (const field of ["updated", "role", "workspace_id", "target_user_id"]) {
  assert.ok(routeDoc.includes(`\`${field}\``), `doc includes ${field}`);
}
for (const status of ["200", "401", "403", "404", "422", "500", "503"]) {
  assert.match(routeDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
for (const detail of [
  "Token is not scoped to this workspace.",
  "Share-link guests have viewer-only workspace access.",
  "Not a member of this active workspace.",
  "Requires admin role.",
  "Cannot manage a member with equal or higher role.",
  "Cannot assign a role equal to or higher than your own.",
  "Member not found.",
]) {
  assert.ok(routeDoc.includes(detail), `doc includes error detail ${detail}`);
  assert.ok(teamsApi.includes(detail), `TeamsApi classifies ${detail}`);
}

const request = matchBlock(types, /export interface TeamsUpdateWorkspaceMemberRoleRequest \{/);
assert.match(request, /role: TeamsWorkspaceRole;/);
assert.doesNotMatch(request, /workspace_id|target_user_id|email|actor|updated/);

const response = matchBlock(types, /export interface TeamsUpdateWorkspaceMemberRoleResponse \{/);
assert.match(response, /updated: true;/);
assert.doesNotMatch(response, /role|workspace_id|target_user_id|user_id|email/);

const failureType = matchDeclaration(
  types,
  /export type TeamsUpdateWorkspaceMemberRoleFailureType =/
);
for (const failure of [
  "TeamsAccountAuthFailureType",
  "workspace_scope_mismatch",
  "share_guest_workspace_forbidden",
  "workspace_membership_missing",
  "admin_role_required",
  "target_role_not_manageable",
  "assigned_role_not_allowed",
  "member_not_found",
  "validation",
  "unknown",
]) {
  assert.match(failureType, new RegExp(failure), `failure type includes ${failure}`);
}
assert.doesNotMatch(
  failureType,
  /owner_role_required|current_owner_required|workspace_not_found|invite_rate_limited|subdomain_unavailable/
);

const updateWorkspaceMemberRole = matchMethodBlock(
  teamsApi,
  /  updateWorkspaceMemberRole\(\n\s+workspaceId: string,\n\s+targetUserId: string,\n\s+body: TeamsUpdateWorkspaceMemberRoleRequest,\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<TeamsUpdateWorkspaceMemberRoleResponse>> \{/
);
assert.match(updateWorkspaceMemberRole, /mergeValidationResults\(/);
assert.match(updateWorkspaceMemberRole, /validateWorkspaceIdInput\(workspaceId\)/);
assert.match(updateWorkspaceMemberRole, /validateTargetUserIdInput\(targetUserId\)/);
assert.match(updateWorkspaceMemberRole, /validateUpdateWorkspaceMemberRoleInput\(body\)/);
assert.match(
  updateWorkspaceMemberRole,
  /validationFailure<TeamsUpdateWorkspaceMemberRoleResponse>\(validation\.errors\)/
);
assert.match(
  updateWorkspaceMemberRole,
  /`\$\{TEAMS_BASE\}\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}\/members\/\$\{encodeURIComponent\(targetUserId\)\}`/
);
assert.match(updateWorkspaceMemberRole, /method: "PATCH"/);
assert.match(updateWorkspaceMemberRole, /body,/);
assert.match(updateWorkspaceMemberRole, /token: credential/);
assert.match(updateWorkspaceMemberRole, /auth: credential === undefined/);
assert.match(updateWorkspaceMemberRole, /signal,/);
assert.match(updateWorkspaceMemberRole, /expectedStatuses: \[200\]/);
assert.doesNotMatch(
  updateWorkspaceMemberRole,
  /method: "POST"|method: "DELETE"|expectedStatuses: \[204\]/
);

assert.match(teamSettingsPage, /getAccessToken: readAccessToken/);
assert.match(teamSettingsPage, /updateWorkspaceMemberRole\(workspace\?\.id \?\? "", userId, \{/);

const classifier = matchMethodBlock(
  teamsApi,
  /  classifyUpdateWorkspaceMemberRoleFailure\(\n\s+failure: ApiFailure\n\s+\): TeamsUpdateWorkspaceMemberRoleFailureType \{/
);
assert.match(classifier, /classifyTeamsAccountAuthFailure\(failure\)/);
assert.match(classifier, /return accountAuthFailure/);
assert.match(classifier, /return "workspace_scope_mismatch"/);
assert.match(classifier, /return "share_guest_workspace_forbidden"/);
assert.match(classifier, /return "workspace_membership_missing"/);
assert.match(classifier, /return "admin_role_required"/);
assert.match(classifier, /return "target_role_not_manageable"/);
assert.match(classifier, /return "assigned_role_not_allowed"/);
assert.match(classifier, /return "member_not_found"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(
  classifier,
  /201|204|owner_role_required|current_owner_required|workspace_not_found/
);

const targetValidator = matchBlock(
  teamsApi,
  /function validateTargetUserIdInput\(targetUserId: string\): ValidationResult \{/
);
assert.match(targetValidator, /target_user_id is required/);
assert.match(targetValidator, /target_user_id must be a UUID/);
assert.match(targetValidator, /UUID_PATTERN/);

const bodyValidator = matchBlock(
  teamsApi,
  /function validateUpdateWorkspaceMemberRoleInput\(\n\s+body: TeamsUpdateWorkspaceMemberRoleRequest\n\): ValidationResult \{/
);
assert.match(bodyValidator, /new Set\(\["role"\]\)/);
assert.match(bodyValidator, /role is required/);
assert.match(bodyValidator, /role must be a string/);
assert.match(bodyValidator, /WORKSPACE_ROLES/);
assert.match(bodyValidator, /role must be owner, admin, editor, or viewer/);
assert.doesNotMatch(bodyValidator, /email|workspace_id|target_user_id/);
assert.match(
  teamsApi,
  /const WORKSPACE_ROLES = new Set\(\["owner", "admin", "editor", "viewer"\]\);/
);

assert.ok(
  packageJson.scripts["test:teams-update-workspace-member-role"],
  "package includes route contract script"
);
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-update-workspace-member-role"),
  "aggregate teams script runs update workspace member role contract"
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

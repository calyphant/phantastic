import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeDoc = sectionBetween(
  teamsDoc,
  "#### DELETE /workspaces/{workspace_id}/leave",
  "#### POST /workspaces/{workspace_id}/share-links"
);

assert.match(routeDoc, /Leave an active workspace as the authenticated member/);
assert.match(
  routeDoc,
  /privileged removal of another user uses `DELETE \/workspaces\/\{workspace_id\}\/members\/\{target_user_id\}`/
);
assert.match(routeDoc, /Requires a workspace-scoped credential for `workspace_id`/);
assert.match(routeDoc, /Rejects share-link guest sessions/);
assert.match(routeDoc, /Requires the authenticated user to be an active member/);
assert.match(routeDoc, /Does not accept a request body/);
assert.match(routeDoc, /Locks the current member row and all owner rows/);
assert.match(routeDoc, /Allows non-owner members to leave/);
assert.match(routeDoc, /Allows an owner to leave only when another owner still exists/);
assert.match(routeDoc, /Refuses to leave the workspace ownerless/);
assert.match(routeDoc, /Bumps the workspace auth version and commits/);
assert.match(routeDoc, /broadcasts `member_left`/);
assert.match(routeDoc, /\| `workspace_id` \| UUID string \| Yes \|/);
assert.match(routeDoc, /\*\*Response — `204 No Content`\*\*\n\nNo response body\./);

for (const status of ["204", "400", "401", "403", "404", "422", "500", "503"]) {
  assert.match(routeDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
for (const detail of [
  "You are the only owner of this workspace and cannot leave. Transfer ownership to another member first, or delete the workspace.",
  "Token is not scoped to this workspace.",
  "Share-link guests have viewer-only workspace access.",
  "You are not a member of this workspace.",
]) {
  assert.ok(routeDoc.includes(detail), `doc includes error detail ${detail}`);
  assert.ok(teamsApi.includes(detail), `TeamsApi classifies ${detail}`);
}

const failureType = matchDeclaration(types, /export type TeamsLeaveWorkspaceFailureType =/);
for (const failure of [
  "TeamsAccountAuthFailureType",
  "sole_owner_cannot_leave",
  "workspace_scope_mismatch",
  "share_guest_workspace_forbidden",
  "workspace_membership_missing",
  "validation",
  "unknown",
]) {
  assert.match(failureType, new RegExp(failure), `failure type includes ${failure}`);
}
assert.doesNotMatch(
  failureType,
  /current_owner_required|owner_role_required|admin_role_required|target_role_not_removable|member_not_found|workspace_not_found|target_not_workspace_member/
);

const leaveWorkspace = matchMethodBlock(
  teamsApi,
  /  leaveWorkspace\(\n\s+workspaceId: string,\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<void>> \{/
);
assert.match(leaveWorkspace, /validateWorkspaceIdInput\(workspaceId\)/);
assert.match(leaveWorkspace, /validationFailure<void>\(validation\.errors\)/);
assert.match(
  leaveWorkspace,
  /`\$\{TEAMS_BASE\}\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}\/leave`/
);
assert.match(leaveWorkspace, /method: "DELETE"/);
assert.match(leaveWorkspace, /token: credential/);
assert.match(leaveWorkspace, /auth: credential === undefined/);
assert.match(leaveWorkspace, /signal,/);
assert.match(leaveWorkspace, /expectedStatuses: \[204\]/);
assert.doesNotMatch(
  leaveWorkspace,
  /body:|method: "POST"|method: "PATCH"|expectedStatuses: \[200\]/
);
assert.doesNotMatch(leaveWorkspace, /targetUserId|target_user_id/);

const classifier = matchMethodBlock(
  teamsApi,
  /  classifyLeaveWorkspaceFailure\(failure: ApiFailure\): TeamsLeaveWorkspaceFailureType \{/
);
assert.match(classifier, /classifyTeamsAccountAuthFailure\(failure\)/);
assert.match(classifier, /return accountAuthFailure/);
assert.match(classifier, /return "sole_owner_cannot_leave"/);
assert.match(classifier, /return "workspace_scope_mismatch"/);
assert.match(classifier, /return "share_guest_workspace_forbidden"/);
assert.match(classifier, /return "workspace_membership_missing"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(
  classifier,
  /201|200|current_owner_required|owner_role_required|admin_role_required|target_role_not_removable|member_not_found|workspace_not_found/
);

const workspaceValidator = matchBlock(
  teamsApi,
  /function validateWorkspaceIdInput\(workspaceId: string\): ValidationResult \{/
);
assert.match(workspaceValidator, /workspace_id is required/);
assert.match(workspaceValidator, /workspace_id must be a UUID/);

assert.ok(
  packageJson.scripts["test:teams-leave-workspace"],
  "package includes route contract script"
);
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-leave-workspace"),
  "aggregate teams script runs leave workspace contract"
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

import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeDoc = sectionBetween(
  teamsDoc,
  "#### POST /workspaces/{workspace_id}/transfer-ownership",
  "#### DELETE /workspaces/{workspace_id}/leave"
);

assert.match(routeDoc, /Transfers workspace ownership from the current owner/);
assert.match(
  routeDoc,
  /Requires a workspace-scoped access token or API key for the same `workspace_id`/
);
assert.match(routeDoc, /Requires the caller to still be the current `owner`/);
assert.match(routeDoc, /Share-link guests are rejected/);
assert.match(routeDoc, /Account-scoped or cross-workspace credentials are rejected/);
assert.match(routeDoc, /locks\/revalidates the active workspace and both membership rows/);
assert.match(routeDoc, /Demotes the current owner membership row to `admin`/);
assert.match(routeDoc, /Promotes `target_user_id` membership row to `owner`/);
assert.match(routeDoc, /Bumps workspace auth version/);
assert.match(routeDoc, /Does not activate inactive workspaces/);
assert.match(routeDoc, /\| `workspace_id` \| UUID string \|/);
assert.match(routeDoc, /\| `target_user_id` \| UUID string \| Yes \|/);

for (const field of ["transferred", "workspace_id", "new_owner"]) {
  assert.ok(routeDoc.includes(`"${field}"`), `doc includes response field ${field}`);
}
for (const status of ["200", "400", "403", "404", "422"]) {
  assert.match(routeDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
for (const detail of [
  "Workspace must be active before ownership can be transferred.",
  "Target user must already be a workspace member.",
  "Token is not scoped to this workspace.",
  "Share-link guests have viewer-only workspace access.",
  "Only a current workspace owner can transfer ownership.",
  "Workspace not found.",
]) {
  assert.ok(routeDoc.includes(detail), `doc includes error detail ${detail}`);
  assert.ok(teamsApi.includes(detail), `TeamsApi classifies ${detail}`);
}

const request = matchBlock(types, /export interface TeamsTransferWorkspaceOwnershipRequest \{/);
assert.match(request, /target_user_id: string;/);
assert.doesNotMatch(request, /workspace_id|role|email|new_owner|transferred/);

const response = matchBlock(types, /export interface TeamsTransferWorkspaceOwnershipResponse \{/);
assert.match(response, /transferred: true;/);
assert.match(response, /workspace_id: string;/);
assert.match(response, /new_owner: string;/);
assert.doesNotMatch(response, /target_user_id|role|email/);

const failureType = matchDeclaration(
  types,
  /export type TeamsTransferWorkspaceOwnershipFailureType =/
);
for (const failure of [
  "TeamsAccountAuthFailureType",
  "workspace_inactive",
  "target_not_workspace_member",
  "workspace_scope_mismatch",
  "share_guest_workspace_forbidden",
  "current_owner_required",
  "workspace_not_found",
  "validation",
  "unknown",
]) {
  assert.match(failureType, new RegExp(failure), `failure type includes ${failure}`);
}
assert.doesNotMatch(
  failureType,
  /admin_role_required|owner_role_required|target_role_not_manageable|assigned_role_not_allowed|member_not_found|subdomain_unavailable/
);

const transferWorkspaceOwnership = matchMethodBlock(
  teamsApi,
  /  transferWorkspaceOwnership\(\n\s+workspaceId: string,\n\s+body: TeamsTransferWorkspaceOwnershipRequest,\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<TeamsTransferWorkspaceOwnershipResponse>> \{/
);
assert.match(transferWorkspaceOwnership, /mergeValidationResults\(/);
assert.match(transferWorkspaceOwnership, /validateWorkspaceIdInput\(workspaceId\)/);
assert.match(transferWorkspaceOwnership, /validateTransferWorkspaceOwnershipInput\(body\)/);
assert.match(
  transferWorkspaceOwnership,
  /validationFailure<TeamsTransferWorkspaceOwnershipResponse>\(validation\.errors\)/
);
assert.match(
  transferWorkspaceOwnership,
  /`\$\{TEAMS_BASE\}\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}\/transfer-ownership`/
);
assert.match(transferWorkspaceOwnership, /method: "POST"/);
assert.match(transferWorkspaceOwnership, /body,/);
assert.match(transferWorkspaceOwnership, /token: credential/);
assert.match(transferWorkspaceOwnership, /auth: credential === undefined/);
assert.match(transferWorkspaceOwnership, /signal,/);
assert.match(transferWorkspaceOwnership, /expectedStatuses: \[200\]/);
assert.doesNotMatch(
  transferWorkspaceOwnership,
  /method: "PATCH"|method: "DELETE"|expectedStatuses: \[201\]|expectedStatuses: \[204\]/
);

const classifier = matchMethodBlock(
  teamsApi,
  /  classifyTransferWorkspaceOwnershipFailure\(\n\s+failure: ApiFailure\n\s+\): TeamsTransferWorkspaceOwnershipFailureType \{/
);
assert.match(classifier, /classifyTeamsAccountAuthFailure\(failure\)/);
assert.match(classifier, /return accountAuthFailure/);
assert.match(classifier, /return "workspace_inactive"/);
assert.match(classifier, /return "target_not_workspace_member"/);
assert.match(classifier, /return "workspace_scope_mismatch"/);
assert.match(classifier, /return "share_guest_workspace_forbidden"/);
assert.match(classifier, /return "current_owner_required"/);
assert.match(classifier, /return "workspace_not_found"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(
  classifier,
  /201|204|admin_role_required|owner_role_required|target_role_not_manageable|assigned_role_not_allowed|member_not_found/
);

const workspaceValidator = matchBlock(
  teamsApi,
  /function validateWorkspaceIdInput\(workspaceId: string\): ValidationResult \{/
);
assert.match(workspaceValidator, /workspace_id is required/);
assert.match(workspaceValidator, /workspace_id must be a UUID/);

const transferValidator = matchBlock(
  teamsApi,
  /function validateTransferWorkspaceOwnershipInput\(\n\s+body: TeamsTransferWorkspaceOwnershipRequest\n\): ValidationResult \{/
);
assert.match(transferValidator, /new Set\(\["target_user_id"\]\)/);
assert.match(transferValidator, /target_user_id is required/);
assert.match(transferValidator, /target_user_id must be a string/);
assert.match(transferValidator, /target_user_id must be a UUID/);
assert.match(transferValidator, /UUID_PATTERN/);
assert.doesNotMatch(transferValidator, /role|email|workspace_id/);

assert.ok(
  packageJson.scripts["test:teams-transfer-workspace-ownership"],
  "package includes route contract script"
);
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-transfer-workspace-ownership"),
  "aggregate teams script runs transfer workspace ownership contract"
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

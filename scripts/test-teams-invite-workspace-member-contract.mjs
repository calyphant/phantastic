import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const teamSettingsPage = readFileSync("src/routes/(app)/w/[workspaceSlug]/settings/team/+page.svelte", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeDoc = sectionBetween(
  teamsDoc,
  "#### POST /workspaces/{workspace_id}/invite",
  "#### POST /invites/{token}/accept"
);

assert.match(routeDoc, /Create a 7-day workspace invitation/);
assert.match(routeDoc, /Requires admin access to the requested active workspace/);
assert.match(
  routeDoc,
  /Accepts interactive workspace-scoped access tokens and workspace-scoped API keys/
);
assert.match(
  routeDoc,
  /Rejects account-scoped tokens, credentials scoped to another workspace, share-link guests/
);
assert.match(routeDoc, /Enforces role hierarchy/);
assert.match(routeDoc, /Enforces the workspace member limit before persisting the invite/);
assert.match(routeDoc, /Enforces the workspace invite rate limit before persisting the invite/);
assert.match(routeDoc, /Email enqueue failure is non-fatal after invite commit/);
assert.match(routeDoc, /Returns the raw invite token/);
assert.match(routeDoc, /\| `workspace_id` \| UUID string \| Yes \|/);
assert.match(routeDoc, /\| `email` \| email string \| Yes \|/);
assert.match(routeDoc, /\| `role` \| string \| No \|/);

for (const field of ["token", "email", "expires_at"]) {
  assert.ok(routeDoc.includes(`\`${field}\``), `doc includes response field ${field}`);
}
for (const status of ["201", "401", "403", "404", "429", "422", "500", "503"]) {
  assert.match(routeDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
for (const detail of [
  "Token is not scoped to this workspace.",
  "Share-link guests have viewer-only workspace access.",
  "Not a member of this active workspace.",
  "Requires admin role.",
  "You cannot invite someone with a role equal to or higher than yours.",
  "Workspace member limit reached",
  "Workspace not found.",
  "Workspace invites are temporarily unavailable. Please try again shortly.",
]) {
  assert.ok(routeDoc.includes(detail), `doc includes error detail ${detail}`);
  assert.ok(teamsApi.includes(detail), `TeamsApi classifies ${detail}`);
}

const request = matchBlock(types, /export interface TeamsInviteWorkspaceMemberRequest \{/);
assert.match(request, /email: string;/);
assert.match(request, /role\?: TeamsWorkspaceRole;/);
assert.doesNotMatch(request, /workspace_id|token|expires_at/);

const response = matchBlock(types, /export interface TeamsInviteWorkspaceMemberResponse \{/);
for (const field of ["token: string;", "email: string;", "expires_at: string;"]) {
  assert.ok(response.includes(field), `invite response includes ${field}`);
}
assert.doesNotMatch(response, /workspace_id|role|joined_at|user_id/);

const failureType = matchDeclaration(types, /export type TeamsInviteWorkspaceMemberFailureType =/);
for (const failure of [
  "TeamsAccountAuthFailureType",
  "workspace_scope_mismatch",
  "share_guest_workspace_forbidden",
  "workspace_membership_missing",
  "admin_role_required",
  "invite_role_hierarchy_violation",
  "workspace_member_limit_reached",
  "workspace_not_found",
  "invite_rate_limited",
  "invite_rate_limit_unavailable",
  "validation",
  "unknown",
]) {
  assert.match(failureType, new RegExp(failure), `failure type includes ${failure}`);
}
assert.doesNotMatch(
  failureType,
  /owner_role_required|current_owner_required|subdomain_unavailable|interactive_account_access_required/
);

const inviteWorkspaceMember = matchMethodBlock(
  teamsApi,
  /  inviteWorkspaceMember\(\n\s+workspaceId: string,\n\s+body: TeamsInviteWorkspaceMemberRequest,\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<TeamsInviteWorkspaceMemberResponse>> \{/
);
assert.match(inviteWorkspaceMember, /mergeValidationResults\(/);
assert.match(inviteWorkspaceMember, /validateWorkspaceIdInput\(workspaceId\)/);
assert.match(inviteWorkspaceMember, /validateInviteWorkspaceMemberInput\(body\)/);
assert.match(
  inviteWorkspaceMember,
  /validationFailure<TeamsInviteWorkspaceMemberResponse>\(validation\.errors\)/
);
assert.match(
  inviteWorkspaceMember,
  /`\$\{TEAMS_BASE\}\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}\/invite`/
);
assert.match(inviteWorkspaceMember, /method: "POST"/);
assert.match(inviteWorkspaceMember, /body,/);
assert.match(inviteWorkspaceMember, /token: credential/);
assert.match(inviteWorkspaceMember, /auth: credential === undefined/);
assert.match(inviteWorkspaceMember, /signal,/);
assert.match(inviteWorkspaceMember, /expectedStatuses: \[201\]/);

assert.match(teamSettingsPage, /getAccessToken: readAccessToken/);
assert.match(teamSettingsPage, /inviteWorkspaceMember\(workspace\?\.id \?\? "", \{/);

const classifier = matchMethodBlock(
  teamsApi,
  /  classifyInviteWorkspaceMemberFailure\(failure: ApiFailure\): TeamsInviteWorkspaceMemberFailureType \{/
);
assert.match(classifier, /classifyTeamsAccountAuthFailure\(failure\)/);
assert.match(classifier, /return accountAuthFailure/);
assert.match(classifier, /return "workspace_scope_mismatch"/);
assert.match(classifier, /return "share_guest_workspace_forbidden"/);
assert.match(classifier, /return "workspace_membership_missing"/);
assert.match(classifier, /return "admin_role_required"/);
assert.match(classifier, /return "invite_role_hierarchy_violation"/);
assert.match(classifier, /detail\.startsWith\("Workspace member limit reached"\)/);
assert.match(classifier, /return "workspace_member_limit_reached"/);
assert.match(classifier, /return "workspace_not_found"/);
assert.match(classifier, /failure\.meta\.status === 429/);
assert.match(classifier, /return "invite_rate_limited"/);
assert.match(classifier, /failure\.meta\.status === 503/);
assert.match(classifier, /return "invite_rate_limit_unavailable"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(
  classifier,
  /204|owner_role_required|current_owner_required|subdomain_unavailable/
);

const validator = matchBlock(
  teamsApi,
  /function validateInviteWorkspaceMemberInput\(\n\s+body: TeamsInviteWorkspaceMemberRequest\n\): ValidationResult \{/
);
assert.match(validator, /new Set\(\["email", "role"\]\)/);
assert.match(validator, /email is required/);
assert.match(validator, /email must be a string/);
assert.match(validator, /EMAIL_PATTERN/);
assert.match(validator, /email must be valid/);
assert.match(validator, /INVITE_EMAIL_MAX_LENGTH/);
assert.match(validator, /email must be at most 255 characters/);
assert.match(validator, /role must be a string/);
assert.match(validator, /WORKSPACE_ROLES/);
assert.match(validator, /role must be owner, admin, editor, or viewer/);
assert.doesNotMatch(validator, /role is required/);
assert.match(teamsApi, /const INVITE_EMAIL_MAX_LENGTH = 255;/);
assert.match(teamsApi, /const EMAIL_PATTERN = /);
assert.match(
  teamsApi,
  /const WORKSPACE_ROLES = new Set\(\["owner", "admin", "editor", "viewer"\]\);/
);

assert.ok(
  packageJson.scripts["test:teams-invite-workspace-member"],
  "package includes route contract script"
);
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-invite-workspace-member"),
  "aggregate teams script runs invite workspace member contract"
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

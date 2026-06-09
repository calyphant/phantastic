import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const invitePage = readFileSync("src/routes/share/[token]/+page.svelte", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeDoc = sectionBetween(
  teamsDoc,
  "#### POST /invites/{token}/accept",
  "#### PATCH /workspaces/{workspace_id}/members/{target_user_id}"
);

assert.match(routeDoc, /Accept a workspace invitation for the authenticated account user/);
assert.match(routeDoc, /Requires an interactive account-scoped JWT access token/);
assert.match(routeDoc, /Rejects workspace-scoped API keys and workspace-scoped JWTs/);
assert.match(routeDoc, /Rejects share-link guest sessions/);
assert.match(routeDoc, /Does not accept a request body/);
assert.match(routeDoc, /Requires the invite token to exist, be unaccepted, be unexpired/);
assert.match(routeDoc, /Requires the invite workspace to still exist and be active/);
assert.match(routeDoc, /Rejects users who are already active members/);
assert.match(routeDoc, /Enforces the workspace member limit before creating membership/);
assert.match(
  routeDoc,
  /Creates the membership, marks the invite accepted, bumps the workspace auth version/
);
assert.match(routeDoc, /It does not mint fresh tokens/);
assert.match(routeDoc, /\| `token` \| string \| Yes \|/);
assert.match(routeDoc, /\*\*Request\*\*\n\nNo request body\./);

for (const field of ["workspace_id", "role"]) {
  assert.ok(routeDoc.includes(`\`${field}\``), `doc includes response field ${field}`);
}
for (const status of ["200", "400", "401", "403", "404", "422", "500", "503"]) {
  assert.match(routeDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
for (const detail of [
  "Invite not found or already accepted.",
  "Invite has expired.",
  "This invite was sent to a different email address.",
  "You are already a member of this workspace.",
  "Workspace member limit reached",
  "Interactive account access token required for invite acceptance.",
  "Share-link guests cannot perform account operations.",
  "Workspace not found.",
]) {
  assert.ok(routeDoc.includes(detail), `doc includes error detail ${detail}`);
  assert.ok(teamsApi.includes(detail), `TeamsApi classifies ${detail}`);
}

const response = matchBlock(types, /export interface TeamsAcceptInviteResponse \{/);
for (const field of ["workspace_id: string;", "role: TeamsWorkspaceRole;"]) {
  assert.ok(response.includes(field), `accept response includes ${field}`);
}
assert.doesNotMatch(response, /access_token|refresh_token|token:|email|expires_at|joined_at|workspace_slug|workspace_name/);

const failureType = matchDeclaration(types, /export type TeamsAcceptInviteFailureType =/);
for (const failure of [
  "TeamsAccountAuthFailureType",
  "invite_not_found_or_accepted",
  "invite_expired",
  "invite_email_mismatch",
  "already_workspace_member",
  "workspace_member_limit_reached",
  "interactive_account_access_required",
  "share_guest_forbidden",
  "workspace_not_found",
  "validation",
  "unknown",
]) {
  assert.match(failureType, new RegExp(failure), `failure type includes ${failure}`);
}
assert.doesNotMatch(
  failureType,
  /workspace_scope_mismatch|admin_role_required|invite_rate_limited|owner_role_required|subdomain_unavailable/
);

const acceptInvite = matchMethodBlock(
  teamsApi,
  /  acceptInvite\(\n\s+inviteToken: string,\n\s+interactiveAccessToken\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<TeamsAcceptInviteResponse>> \{/
);
assert.match(acceptInvite, /validateInviteTokenInput\(inviteToken\)/);
assert.match(acceptInvite, /validationFailure<TeamsAcceptInviteResponse>\(validation\.errors\)/);
assert.match(
  acceptInvite,
  /`\$\{TEAMS_BASE\}\/invites\/\$\{encodeURIComponent\(inviteToken\)\}\/accept`/
);
assert.match(acceptInvite, /method: "POST"/);
assert.match(acceptInvite, /token: interactiveAccessToken/);
assert.match(acceptInvite, /auth: interactiveAccessToken === undefined/);
assert.match(acceptInvite, /signal,/);
assert.match(acceptInvite, /expectedStatuses: \[200\]/);
assert.doesNotMatch(acceptInvite, /body:/);
assert.doesNotMatch(acceptInvite, /expectedStatuses: \[201\]|expectedStatuses: \[204\]/);

assert.match(invitePage, /refreshAccountSession\(\)/);
assert.match(invitePage, /api\.iam\.teams\.acceptInvite\(token, accountSession\.accessToken\)/);
assert.match(invitePage, /api\.iam\.teams\.listWorkspaces\(accountSession\.accessToken\)/);
assert.match(invitePage, /workspace\.id === acceptResult\.data\.workspace_id/);
assert.match(invitePage, /workspaceSlug = acceptedWorkspace\.slug/);
assert.match(invitePage, /workspaceName = acceptedWorkspace\.name/);
assert.match(invitePage, /slug: acceptedWorkspace\.slug/);
assert.doesNotMatch(invitePage, /workspace_slug|workspace_name|workspaceSlug = .*workspace_id/);

const classifier = matchMethodBlock(
  teamsApi,
  /  classifyAcceptInviteFailure\(failure: ApiFailure\): TeamsAcceptInviteFailureType \{/
);
assert.match(classifier, /classifyTeamsAccountAuthFailure\(failure\)/);
assert.match(classifier, /return accountAuthFailure/);
assert.match(classifier, /return "invite_not_found_or_accepted"/);
assert.match(classifier, /return "invite_expired"/);
assert.match(classifier, /return "invite_email_mismatch"/);
assert.match(classifier, /return "already_workspace_member"/);
assert.match(classifier, /detail\.startsWith\("Workspace member limit reached"\)/);
assert.match(classifier, /return "workspace_member_limit_reached"/);
assert.match(classifier, /return "interactive_account_access_required"/);
assert.match(classifier, /return "share_guest_forbidden"/);
assert.match(classifier, /return "workspace_not_found"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(
  classifier,
  /201|204|invite_rate_limited|admin_role_required|workspace_scope_mismatch/
);

const validator = matchBlock(
  teamsApi,
  /function validateInviteTokenInput\(inviteToken: string\): ValidationResult \{/
);
assert.match(validator, /token is required/);
assert.doesNotMatch(validator, /EMAIL_PATTERN|WORKSPACE_ROLES|UUID_PATTERN|body/);

assert.ok(
  packageJson.scripts["test:teams-accept-invite"],
  "package includes route contract script"
);
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-accept-invite"),
  "aggregate teams script runs accept invite contract"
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

import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const shareLinksPage = readFileSync("src/routes/(app)/w/[workspaceSlug]/settings/share-links/+page.svelte", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeDoc = sectionBetween(
  teamsDoc,
  "#### DELETE /workspaces/{workspace_id}/share-links/{token}",
  "#### POST /share-links/{token}/redeem"
);

assert.match(routeDoc, /Revokes a workspace share link and invalidates existing guest sessions/);
assert.match(
  routeDoc,
  /Requires a workspace-scoped access token or API key for the same `workspace_id`/
);
assert.match(routeDoc, /Requires the caller to be a current `admin` or `owner`/);
assert.match(routeDoc, /Share-link guests are rejected/);
assert.match(routeDoc, /Account-scoped or cross-workspace credentials are rejected/);
assert.match(routeDoc, /locks\/revalidates the active workspace\/member authorization row/);
assert.match(routeDoc, /No body and no query parameters/);
assert.match(routeDoc, /`204 No Content` on success/);
assert.match(routeDoc, /response body is empty/);
assert.match(routeDoc, /Sets the matching `WorkspaceShareLink\.is_active` to `false`/);
assert.match(routeDoc, /Sets `revoked_at` on unrevoked guest-session redemptions/);
assert.match(routeDoc, /share_link_revoked/);
assert.match(routeDoc, /WebSocket sessions authenticated through the revoked link are closed/);
assert.match(routeDoc, /linked workspace must still be active/);
assert.match(routeDoc, /Already inactive links are treated as existing links/);
assert.match(routeDoc, /\| `workspace_id` \| UUID string \|/);
assert.match(routeDoc, /\| `token` \| string \| Raw share-link token to revoke/);

for (const status of ["204", "403", "404", "422"]) {
  assert.match(routeDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
for (const detail of [
  "Token is not scoped to this workspace.",
  "Share-link guests have viewer-only workspace access.",
  "Requires admin role.",
  "Workspace not found.",
  "Share link not found.",
]) {
  assert.ok(routeDoc.includes(detail), `doc includes error detail ${detail}`);
  assert.ok(teamsApi.includes(detail), `TeamsApi classifies ${detail}`);
}

const failureType = matchDeclaration(
  types,
  /export type TeamsRevokeWorkspaceShareLinkFailureType =/
);
for (const failure of [
  "TeamsAccountAuthFailureType",
  "workspace_scope_mismatch",
  "share_guest_workspace_forbidden",
  "admin_role_required",
  "workspace_not_found",
  "share_link_not_found",
  "validation",
  "unknown",
]) {
  assert.match(failureType, new RegExp(failure), `failure type includes ${failure}`);
}
assert.doesNotMatch(
  failureType,
  /current_owner_required|owner_role_required|workspace_membership_missing|invite_rate_limited|target_role_not_manageable|member_not_found/
);

const revokeWorkspaceShareLink = matchMethodBlock(
  teamsApi,
  /  revokeWorkspaceShareLink\(\n\s+workspaceId: string,\n\s+shareLinkToken: string,\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<void>> \{/
);
assert.match(revokeWorkspaceShareLink, /mergeValidationResults\(/);
assert.match(revokeWorkspaceShareLink, /validateWorkspaceIdInput\(workspaceId\)/);
assert.match(revokeWorkspaceShareLink, /validateShareLinkTokenInput\(shareLinkToken\)/);
assert.match(revokeWorkspaceShareLink, /validationFailure<void>\(validation\.errors\)/);
assert.match(
  revokeWorkspaceShareLink,
  /`\$\{TEAMS_BASE\}\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}\/share-links\/\$\{encodeURIComponent\(shareLinkToken\)\}`/
);
assert.match(revokeWorkspaceShareLink, /method: "DELETE"/);
assert.match(revokeWorkspaceShareLink, /token: credential/);
assert.match(revokeWorkspaceShareLink, /auth: credential === undefined/);
assert.match(revokeWorkspaceShareLink, /signal,/);
assert.match(revokeWorkspaceShareLink, /expectedStatuses: \[204\]/);
assert.doesNotMatch(
  revokeWorkspaceShareLink,
  /body:|method: "POST"|method: "GET"|method: "PATCH"|expectedStatuses: \[200\]|expectedStatuses: \[201\]/
);

assert.match(shareLinksPage, /getAccessToken: readAccessToken/);
assert.match(shareLinksPage, /revokeWorkspaceShareLink\(workspace\?\.id \?\? ""/);

const classifier = matchMethodBlock(
  teamsApi,
  /  classifyRevokeWorkspaceShareLinkFailure\(\n\s+failure: ApiFailure\n\s+\): TeamsRevokeWorkspaceShareLinkFailureType \{/
);
assert.match(classifier, /classifyTeamsAccountAuthFailure\(failure\)/);
assert.match(classifier, /return accountAuthFailure/);
assert.match(classifier, /return "workspace_scope_mismatch"/);
assert.match(classifier, /return "share_guest_workspace_forbidden"/);
assert.match(classifier, /return "admin_role_required"/);
assert.match(classifier, /return "workspace_not_found"/);
assert.match(classifier, /return "share_link_not_found"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(
  classifier,
  /200|201|current_owner_required|owner_role_required|workspace_membership_missing|member_not_found/
);

const workspaceValidator = matchBlock(
  teamsApi,
  /function validateWorkspaceIdInput\(workspaceId: string\): ValidationResult \{/
);
assert.match(workspaceValidator, /workspace_id is required/);
assert.match(workspaceValidator, /workspace_id must be a UUID/);

const shareLinkTokenValidator = matchBlock(
  teamsApi,
  /function validateShareLinkTokenInput\(shareLinkToken: string\): ValidationResult \{/
);
assert.match(shareLinkTokenValidator, /token is required/);
assert.doesNotMatch(shareLinkTokenValidator, /UUID_PATTERN|workspace_id|target_user_id|email/);

assert.ok(
  packageJson.scripts["test:teams-revoke-workspace-share-link"],
  "package includes route contract script"
);
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-revoke-workspace-share-link"),
  "aggregate teams script runs revoke workspace share link contract"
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

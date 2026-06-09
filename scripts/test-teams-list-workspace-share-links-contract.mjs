import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const shareLinksPage = readFileSync("src/routes/(app)/w/[workspaceSlug]/settings/share-links/+page.svelte", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeDoc = sectionBetween(
  teamsDoc,
  "#### GET /workspaces/{workspace_id}/share-links",
  "#### DELETE /workspaces/{workspace_id}/share-links/{token}"
);

assert.match(routeDoc, /Lists active share links for an active workspace/);
assert.match(routeDoc, /admins can inspect, copy, or revoke existing guest access links/);
assert.match(
  routeDoc,
  /Requires a workspace-scoped access token or API key for the same `workspace_id`/
);
assert.match(routeDoc, /Requires the caller to be a current `admin` or `owner`/);
assert.match(routeDoc, /Share-link guests are rejected/);
assert.match(routeDoc, /Account-scoped or cross-workspace credentials are rejected/);
assert.match(routeDoc, /locks\/revalidates the active workspace\/member authorization row/);
assert.match(routeDoc, /No body and no query parameters/);
assert.match(routeDoc, /`200 OK` returns active share links ordered newest first/);
assert.match(routeDoc, /includes raw `token` and `share_url` values/);
assert.match(routeDoc, /Treat these values as bearer secrets/);
assert.match(routeDoc, /Only active `WorkspaceShareLink` rows are returned/);
assert.match(routeDoc, /linked workspace must still be active/);
assert.match(routeDoc, /route returns `404` instead of exposing share-link tokens/);
assert.match(routeDoc, /\| `workspace_id` \| UUID string \|/);

for (const field of [
  "share_links",
  "id",
  "workspace_id",
  "token",
  "share_url",
  "label",
  "role",
  "expires_at",
  "max_uses",
  "use_count",
  "created_at",
]) {
  assert.ok(routeDoc.includes(`"${field}"`), `doc includes response field ${field}`);
}
for (const status of ["200", "403", "404", "422"]) {
  assert.match(routeDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
for (const detail of [
  "Token is not scoped to this workspace.",
  "Share-link guests have viewer-only workspace access.",
  "Requires admin role.",
  "Workspace not found.",
]) {
  assert.ok(routeDoc.includes(detail), `doc includes error detail ${detail}`);
  assert.ok(teamsApi.includes(detail), `TeamsApi classifies ${detail}`);
}

const shareLink = matchBlock(types, /export interface TeamsWorkspaceShareLink \{/);
for (const shape of [
  /id: string;/,
  /workspace_id: string;/,
  /token: string;/,
  /share_url: string;/,
  /label: string;/,
  /role: "viewer";/,
  /expires_at: string \| null;/,
  /max_uses: number \| null;/,
  /use_count: number;/,
  /created_at: string;/,
]) {
  assert.match(shareLink, shape);
}
assert.doesNotMatch(shareLink, /is_active|expires_in_days|admin|owner/);

const response = matchBlock(types, /export interface TeamsListWorkspaceShareLinksResponse \{/);
assert.match(response, /share_links: TeamsWorkspaceShareLink\[];/);
assert.doesNotMatch(response, /token: string|share_url: string|is_active|expires_in_days/);

const failureType = matchDeclaration(
  types,
  /export type TeamsListWorkspaceShareLinksFailureType =/
);
for (const failure of [
  "TeamsAccountAuthFailureType",
  "workspace_scope_mismatch",
  "share_guest_workspace_forbidden",
  "admin_role_required",
  "workspace_not_found",
  "validation",
  "unknown",
]) {
  assert.match(failureType, new RegExp(failure), `failure type includes ${failure}`);
}
assert.doesNotMatch(
  failureType,
  /current_owner_required|owner_role_required|workspace_membership_missing|invite_rate_limited|target_role_not_manageable|member_not_found/
);

const listWorkspaceShareLinks = matchMethodBlock(
  teamsApi,
  /  listWorkspaceShareLinks\(\n\s+workspaceId: string,\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<TeamsListWorkspaceShareLinksResponse>> \{/
);
assert.match(listWorkspaceShareLinks, /validateWorkspaceIdInput\(workspaceId\)/);
assert.match(
  listWorkspaceShareLinks,
  /validationFailure<TeamsListWorkspaceShareLinksResponse>\(validation\.errors\)/
);
assert.match(
  listWorkspaceShareLinks,
  /`\$\{TEAMS_BASE\}\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}\/share-links`/
);
assert.match(listWorkspaceShareLinks, /method: "GET"/);
assert.match(listWorkspaceShareLinks, /token: credential/);
assert.match(listWorkspaceShareLinks, /auth: credential === undefined/);
assert.match(listWorkspaceShareLinks, /signal,/);
assert.match(listWorkspaceShareLinks, /expectedStatuses: \[200\]/);
assert.doesNotMatch(
  listWorkspaceShareLinks,
  /body:|method: "POST"|method: "DELETE"|method: "PATCH"|expectedStatuses: \[201\]|expectedStatuses: \[204\]/
);

assert.match(shareLinksPage, /getAccessToken: readAccessToken/);
assert.match(shareLinksPage, /listWorkspaceShareLinks\(workspace\?\.id \?\? ""\)/);

const classifier = matchMethodBlock(
  teamsApi,
  /  classifyListWorkspaceShareLinksFailure\(\n\s+failure: ApiFailure\n\s+\): TeamsListWorkspaceShareLinksFailureType \{/
);
assert.match(classifier, /classifyTeamsAccountAuthFailure\(failure\)/);
assert.match(classifier, /return accountAuthFailure/);
assert.match(classifier, /return "workspace_scope_mismatch"/);
assert.match(classifier, /return "share_guest_workspace_forbidden"/);
assert.match(classifier, /return "admin_role_required"/);
assert.match(classifier, /return "workspace_not_found"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(
  classifier,
  /201|204|current_owner_required|owner_role_required|workspace_membership_missing|member_not_found/
);

const workspaceValidator = matchBlock(
  teamsApi,
  /function validateWorkspaceIdInput\(workspaceId: string\): ValidationResult \{/
);
assert.match(workspaceValidator, /workspace_id is required/);
assert.match(workspaceValidator, /workspace_id must be a UUID/);

assert.ok(
  packageJson.scripts["test:teams-list-workspace-share-links"],
  "package includes route contract script"
);
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-list-workspace-share-links"),
  "aggregate teams script runs list workspace share links contract"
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

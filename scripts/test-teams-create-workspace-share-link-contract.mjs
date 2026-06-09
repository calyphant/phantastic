import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const shareLinksPage = readFileSync("src/routes/(app)/w/[workspaceSlug]/settings/share-links/+page.svelte", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeDoc = sectionBetween(
  teamsDoc,
  "#### POST /workspaces/{workspace_id}/share-links",
  "#### GET /workspaces/{workspace_id}/share-links"
);

assert.match(routeDoc, /Creates a read-only guest share link for an active workspace/);
assert.match(routeDoc, /privileged workspace mutation, not a viewer\/share-link action/);
assert.match(
  routeDoc,
  /Requires a workspace-scoped access token or API key for the same `workspace_id`/
);
assert.match(routeDoc, /Requires the caller to be a current `admin` or `owner`/);
assert.match(routeDoc, /Share-link guests are rejected/);
assert.match(routeDoc, /Account-scoped or cross-workspace credentials are rejected/);
assert.match(routeDoc, /locks the active workspace\/member authorization row/);
assert.match(routeDoc, /\| `workspace_id` \| UUID string \|/);
assert.match(routeDoc, /\| `label` \| string \| No \| Max 120 characters/);
assert.match(routeDoc, /\| `expires_in_days` \| integer or null \| No \| `1–365`/);
assert.match(routeDoc, /\| `max_uses` \| integer or null \| No \| `1–100000`/);
assert.match(routeDoc, /`201 Created` returns the raw token exactly once/);
assert.match(routeDoc, /Inserts one active `WorkspaceShareLink` with viewer-only role/);
assert.match(routeDoc, /Creation is serialized against workspace deletion/);
assert.match(routeDoc, /Creation is serialized against role changes/);

for (const field of [
  "id",
  "workspace_id",
  "token",
  "share_url",
  "label",
  "role",
  "is_active",
  "expires_at",
  "max_uses",
  "use_count",
  "created_at",
]) {
  assert.ok(routeDoc.includes(`"${field}"`), `doc includes response field ${field}`);
}
for (const status of ["201", "403", "404", "422"]) {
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

const request = matchBlock(types, /export interface TeamsCreateWorkspaceShareLinkRequest \{/);
assert.match(request, /label\?: string;/);
assert.match(request, /expires_in_days\?: number \| null;/);
assert.match(request, /max_uses\?: number \| null;/);
assert.doesNotMatch(request, /workspace_id|token|share_url|role|is_active|use_count|created_at/);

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
assert.doesNotMatch(shareLink, /expires_in_days|admin|owner|is_active/);

const response = matchBlock(
  types,
  /export interface TeamsCreateWorkspaceShareLinkResponse extends TeamsWorkspaceShareLink \{/
);
assert.match(response, /is_active: true;/);
assert.doesNotMatch(response, /expires_in_days|admin|owner/);

const failureType = matchDeclaration(
  types,
  /export type TeamsCreateWorkspaceShareLinkFailureType =/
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

const createWorkspaceShareLink = matchMethodBlock(
  teamsApi,
  /  createWorkspaceShareLink\(\n\s+workspaceId: string,\n\s+body: TeamsCreateWorkspaceShareLinkRequest = \{\},\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<TeamsCreateWorkspaceShareLinkResponse>> \{/
);
assert.match(createWorkspaceShareLink, /mergeValidationResults\(/);
assert.match(createWorkspaceShareLink, /validateWorkspaceIdInput\(workspaceId\)/);
assert.match(createWorkspaceShareLink, /const requestBody = omitUndefinedFields\(body\)/);
assert.match(createWorkspaceShareLink, /validateCreateWorkspaceShareLinkInput\(requestBody\)/);
assert.match(
  createWorkspaceShareLink,
  /validationFailure<TeamsCreateWorkspaceShareLinkResponse>\(validation\.errors\)/
);
assert.match(
  createWorkspaceShareLink,
  /`\$\{TEAMS_BASE\}\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}\/share-links`/
);
assert.match(createWorkspaceShareLink, /method: "POST"/);
assert.match(createWorkspaceShareLink, /body: requestBody/);
assert.match(createWorkspaceShareLink, /token: credential/);
assert.match(createWorkspaceShareLink, /auth: credential === undefined/);
assert.match(createWorkspaceShareLink, /signal,/);
assert.match(createWorkspaceShareLink, /expectedStatuses: \[201\]/);
assert.doesNotMatch(
  createWorkspaceShareLink,
  /method: "GET"|method: "DELETE"|method: "PATCH"|expectedStatuses: \[200\]|expectedStatuses: \[204\]/
);

assert.match(shareLinksPage, /getAccessToken: readAccessToken/);
assert.match(shareLinksPage, /createWorkspaceShareLink\(workspace\?\.id \?\? ""/);

const classifier = matchMethodBlock(
  teamsApi,
  /  classifyCreateWorkspaceShareLinkFailure\(\n\s+failure: ApiFailure\n\s+\): TeamsCreateWorkspaceShareLinkFailureType \{/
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
  /200|204|current_owner_required|owner_role_required|workspace_membership_missing|member_not_found/
);

const workspaceValidator = matchBlock(
  teamsApi,
  /function validateWorkspaceIdInput\(workspaceId: string\): ValidationResult \{/
);
assert.match(workspaceValidator, /workspace_id is required/);
assert.match(workspaceValidator, /workspace_id must be a UUID/);

const shareLinkValidator = matchBlock(
  teamsApi,
  /function validateCreateWorkspaceShareLinkInput\(\n\s+body: TeamsCreateWorkspaceShareLinkRequest\n\): ValidationResult \{/
);
assert.match(shareLinkValidator, /new Set\(\["label", "expires_in_days", "max_uses"\]\)/);
assert.match(shareLinkValidator, /label must be a string/);
assert.match(shareLinkValidator, /label must be at most 120 characters/);
assert.match(shareLinkValidator, /expires_in_days must be an integer or null/);
assert.match(shareLinkValidator, /expires_in_days must be at least 1/);
assert.match(shareLinkValidator, /expires_in_days must be at most 365/);
assert.match(shareLinkValidator, /max_uses must be an integer or null/);
assert.match(shareLinkValidator, /max_uses must be at least 1/);
assert.match(shareLinkValidator, /max_uses must be at most 100000/);
assert.doesNotMatch(shareLinkValidator, /target_user_id|email|role is required|workspace_id/);

const omitUndefinedFields = matchBlock(
  teamsApi,
  /function omitUndefinedFields<T extends object>\(body: T\): T \{/
);
assert.match(omitUndefinedFields, /Object\.entries\(body\)/);
assert.match(omitUndefinedFields, /value\]\) => value !== undefined/);

assert.ok(
  packageJson.scripts["test:teams-create-workspace-share-link"],
  "package includes route contract script"
);
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-create-workspace-share-link"),
  "aggregate teams script runs create workspace share link contract"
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

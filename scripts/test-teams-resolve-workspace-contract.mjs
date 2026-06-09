import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeDoc = sectionBetween(
  teamsDoc,
  "#### GET /workspaces/{workspace_id}/resolve",
  "#### PATCH /workspaces/{workspace_id}/subdomain"
);

assert.match(routeDoc, /Requires viewer access to the requested workspace/);
assert.match(
  routeDoc,
  /Accepts interactive workspace-scoped access tokens, workspace-scoped API keys, and share-link guest sessions/
);
assert.match(routeDoc, /Rejects account-scoped tokens and credentials scoped to another workspace/);
assert.match(routeDoc, /Does not accept a request body or query parameters/);
assert.match(routeDoc, /Returns `subdomain: null` and `redirect_url: null`/);
assert.match(routeDoc, /\| `workspace_id` \| UUID string \| Yes \|/);

for (const field of ["workspace_id", "subdomain", "redirect_url"]) {
  assert.ok(routeDoc.includes(`\`${field}\``), `doc includes ${field}`);
}
for (const status of ["200", "401", "403", "404", "422", "500", "503"]) {
  assert.match(routeDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
for (const detail of [
  "Token is not scoped to this workspace.",
  "Share-link guests have viewer-only workspace access.",
  "Not a member of this active workspace.",
  "Workspace not found.",
]) {
  assert.ok(routeDoc.includes(detail), `doc includes error detail ${detail}`);
  assert.ok(teamsApi.includes(detail), `TeamsApi classifies ${detail}`);
}

const response = matchBlock(types, /export interface TeamsResolveWorkspaceResponse \{/);
for (const field of [
  "workspace_id: string;",
  "subdomain: string | null;",
  "redirect_url: string | null;",
]) {
  assert.ok(response.includes(field), `resolve response includes ${field}`);
}
assert.doesNotMatch(response, /name|slug|billing_tier|role|created_at|access_token/);

const failureType = matchDeclaration(types, /export type TeamsResolveWorkspaceFailureType =/);
for (const failure of [
  "TeamsAccountAuthFailureType",
  "workspace_scope_mismatch",
  "share_guest_workspace_scope_mismatch",
  "workspace_membership_missing",
  "workspace_not_found",
  "validation",
  "unknown",
]) {
  assert.match(failureType, new RegExp(failure), `failure type includes ${failure}`);
}
assert.doesNotMatch(
  failureType,
  /interactive_account_access_required|share_guest_forbidden|rate_limited/
);

const resolveWorkspace = matchBlock(
  teamsApi,
  /  resolveWorkspace\(\n\s+workspaceId: string,\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<TeamsResolveWorkspaceResponse>> \{/
);
assert.match(resolveWorkspace, /validateWorkspaceIdInput\(workspaceId\)/);
assert.match(
  resolveWorkspace,
  /validationFailure<TeamsResolveWorkspaceResponse>\(validation\.errors\)/
);
assert.match(
  resolveWorkspace,
  /`\$\{TEAMS_BASE\}\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}\/resolve`/
);
assert.match(resolveWorkspace, /method: "GET"/);
assert.match(resolveWorkspace, /token: credential/);
assert.match(resolveWorkspace, /auth: credential === undefined/);
assert.match(resolveWorkspace, /signal,/);
assert.match(resolveWorkspace, /expectedStatuses: \[200\]/);
assert.doesNotMatch(resolveWorkspace, /body:/);

const classifier = matchBlock(
  teamsApi,
  /  classifyResolveWorkspaceFailure\(failure: ApiFailure\): TeamsResolveWorkspaceFailureType \{/
);
assert.match(classifier, /classifyTeamsAccountAuthFailure\(failure\)/);
assert.match(classifier, /return accountAuthFailure/);
assert.match(classifier, /return "workspace_scope_mismatch"/);
assert.match(classifier, /return "share_guest_workspace_scope_mismatch"/);
assert.match(classifier, /return "workspace_membership_missing"/);
assert.match(classifier, /return "workspace_not_found"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(
  classifier,
  /201|interactive_account_access_required|share_guest_forbidden|rate_limited/
);

const validator = matchBlock(
  teamsApi,
  /function validateWorkspaceIdInput\(workspaceId: string\): ValidationResult \{/
);
assert.match(teamsApi, /const UUID_PATTERN = /);
assert.match(validator, /workspace_id is required/);
assert.match(validator, /workspace_id must be a UUID/);

assert.ok(
  packageJson.scripts["test:teams-resolve-workspace"],
  "package includes route contract script"
);
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-resolve-workspace"),
  "aggregate teams script runs resolve workspace contract"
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

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
  if (open === -1) return matchDeclaration(source, startPattern);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail(`Missing closing brace for: ${startPattern}`);
}

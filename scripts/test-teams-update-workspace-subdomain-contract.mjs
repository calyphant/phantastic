import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeDoc = sectionBetween(
  teamsDoc,
  "#### PATCH /workspaces/{workspace_id}/subdomain",
  "#### DELETE /workspaces/{workspace_id}"
);

assert.match(routeDoc, /Requires owner role on the requested workspace/);
assert.match(
  routeDoc,
  /Requires the workspace billing tier to be `team`, `mega_team`, or `enterprise`/
);
assert.match(routeDoc, /Accepts `subdomain: null` to auto-allocate/);
assert.match(routeDoc, /Accepts `subdomain: string` to set a caller-provided subdomain/);
assert.match(routeDoc, /Commits the selected subdomain before returning/);
assert.match(routeDoc, /\| `workspace_id` \| UUID string \| Yes \|/);
assert.match(routeDoc, /\| `subdomain` \| string or `null` \| No \|/);

for (const field of ["updated", "subdomain", "workspace_id"]) {
  assert.ok(routeDoc.includes(`\`${field}\``), `doc includes ${field}`);
}
for (const status of ["200", "401", "403", "404", "409", "422", "500", "503"]) {
  assert.match(routeDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
for (const detail of [
  "Token is not scoped to this workspace.",
  "Share-link guests have viewer-only workspace access.",
  "Not a member of this active workspace.",
  "Requires owner role.",
  "Subdomains are available on Team tier and above.",
  "Workspace not found.",
  "Subdomain unavailable:",
  "Subdomain must contain at least 3 valid characters after sanitization.",
]) {
  assert.ok(routeDoc.includes(detail), `doc includes error detail ${detail}`);
  if (detail !== "Subdomain must contain at least 3 valid characters after sanitization.") {
    assert.ok(teamsApi.includes(detail), `TeamsApi classifies ${detail}`);
  }
}

const request = matchBlock(types, /export interface TeamsUpdateWorkspaceSubdomainRequest \{/);
assert.match(request, /subdomain\?: string \| null;/);
assert.doesNotMatch(request, /workspace_id|updated|redirect_url/);

const response = matchBlock(types, /export interface TeamsUpdateWorkspaceSubdomainResponse \{/);
for (const field of ["updated: true;", "subdomain: string;"]) {
  assert.ok(response.includes(field), `subdomain response includes ${field}`);
}
assert.doesNotMatch(response, /workspace_id|redirect_url|name|slug|billing_tier|role|created_at/);

const failureType = matchDeclaration(
  types,
  /export type TeamsUpdateWorkspaceSubdomainFailureType =/
);
for (const failure of [
  "TeamsAccountAuthFailureType",
  "workspace_scope_mismatch",
  "share_guest_workspace_forbidden",
  "workspace_membership_missing",
  "owner_role_required",
  "subdomain_tier_unavailable",
  "workspace_not_found",
  "subdomain_unavailable",
  "validation",
  "unknown",
]) {
  assert.match(failureType, new RegExp(failure), `failure type includes ${failure}`);
}
assert.doesNotMatch(
  failureType,
  /interactive_account_access_required|share_guest_forbidden|rate_limited/
);

const updateWorkspaceSubdomain = matchMethodBlock(
  teamsApi,
  /  updateWorkspaceSubdomain\(\n\s+workspaceId: string,\n\s+body: TeamsUpdateWorkspaceSubdomainRequest = \{\},\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<TeamsUpdateWorkspaceSubdomainResponse>> \{/
);
assert.match(updateWorkspaceSubdomain, /mergeValidationResults\(/);
assert.match(updateWorkspaceSubdomain, /validateWorkspaceIdInput\(workspaceId\)/);
assert.match(updateWorkspaceSubdomain, /validateUpdateWorkspaceSubdomainInput\(body\)/);
assert.match(
  updateWorkspaceSubdomain,
  /validationFailure<TeamsUpdateWorkspaceSubdomainResponse>\(validation\.errors\)/
);
assert.match(
  updateWorkspaceSubdomain,
  /`\$\{TEAMS_BASE\}\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}\/subdomain`/
);
assert.match(updateWorkspaceSubdomain, /method: "PATCH"/);
assert.match(updateWorkspaceSubdomain, /body,/);
assert.match(updateWorkspaceSubdomain, /token: credential/);
assert.match(updateWorkspaceSubdomain, /auth: credential === undefined/);
assert.match(updateWorkspaceSubdomain, /signal,/);
assert.match(updateWorkspaceSubdomain, /expectedStatuses: \[200\]/);

const classifier = matchBlock(
  teamsApi,
  /  classifyUpdateWorkspaceSubdomainFailure\(\n\s+failure: ApiFailure\n\s+\): TeamsUpdateWorkspaceSubdomainFailureType \{/
);
assert.match(classifier, /classifyTeamsAccountAuthFailure\(failure\)/);
assert.match(classifier, /return accountAuthFailure/);
assert.match(classifier, /return "workspace_scope_mismatch"/);
assert.match(classifier, /return "share_guest_workspace_forbidden"/);
assert.match(classifier, /return "workspace_membership_missing"/);
assert.match(classifier, /return "owner_role_required"/);
assert.match(classifier, /return "subdomain_tier_unavailable"/);
assert.match(classifier, /return "workspace_not_found"/);
assert.match(classifier, /detail\.startsWith\("Subdomain unavailable:"\)/);
assert.match(classifier, /return "subdomain_unavailable"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(classifier, /201|interactive_account_access_required|rate_limited/);

const validator = matchBlock(
  teamsApi,
  /function validateUpdateWorkspaceSubdomainInput\(\n\s+body: TeamsUpdateWorkspaceSubdomainRequest\n\): ValidationResult \{/
);
assert.match(validator, /new Set\(\["subdomain"\]\)/);
assert.match(validator, /hasOwnProperty\.call\(recordBody, "subdomain"\)/);
assert.match(validator, /subdomain must be a string or null/);
assert.match(validator, /SUBDOMAIN_MIN_LENGTH/);
assert.match(validator, /subdomain must be at least 3 characters/);
assert.match(validator, /SUBDOMAIN_MAX_LENGTH/);
assert.match(validator, /subdomain must be at most 48 characters/);
assert.doesNotMatch(validator, /subdomain is required/);
assert.match(teamsApi, /const SUBDOMAIN_MIN_LENGTH = 3;/);
assert.match(teamsApi, /const SUBDOMAIN_MAX_LENGTH = 48;/);
assert.match(
  teamsApi,
  /function mergeValidationResults\(\.\.\.results: ValidationResult\[\]\): ValidationResult \{/
);

assert.ok(
  packageJson.scripts["test:teams-update-workspace-subdomain"],
  "package includes route contract script"
);
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-update-workspace-subdomain"),
  "aggregate teams script runs update workspace subdomain contract"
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

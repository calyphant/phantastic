import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const newWorkspacePage = readFileSync("src/routes/(app)/workspaces/new/+page.svelte", "utf8");
const onboardingPage = readFileSync("src/routes/(app)/onboarding/+page.svelte", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

assert.match(teamsDoc, /#### POST \/workspaces/);
assert.match(teamsDoc, /Requires `Authorization: Bearer <access_token>` with an interactive account-scoped JWT access token/);
assert.match(teamsDoc, /Requires a JSON body with `name`/);
assert.match(teamsDoc, /Creates one active workspace with `billing_tier` defaulting to `explorer`/);
assert.match(teamsDoc, /Creates the initial workspace membership for the authenticated user with role `owner`/);
assert.match(teamsDoc, /Does not create invites, share links, API keys, notifications, billing subscriptions, or workspace-scoped JWTs/);
for (const field of ["name", "id", "slug", "subdomain", "billing_tier"]) {
  assert.ok(teamsDoc.includes(`\`${field}\``), `doc includes ${field}`);
}
for (const status of ["201", "401", "403", "422", "500", "503"]) {
  assert.match(teamsDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
for (const detail of [
  "Authorization header missing.",
  "Token has expired.",
  "Invalid token.",
  "Invalid token type. Use an access token.",
  "User is no longer active.",
  "Token has been revoked.",
  "Invalid or expired API key.",
  "Invalid or expired share guest session.",
  "Interactive account access token required for workspace creation.",
  "Share-link guests cannot perform account operations.",
  "Database not ready.",
]) {
  assert.ok(teamsDoc.includes(detail), `doc includes error detail ${detail}`);
  assert.ok(teamsApi.includes(detail), `TeamsApi classifies ${detail}`);
}

const request = matchBlock(types, /export interface TeamsCreateWorkspaceRequest \{/);
assert.match(request, /name: string;/);

const response = matchBlock(types, /export interface TeamsCreateWorkspaceResponse \{/);
for (const field of [
  "id: string;",
  "name: string;",
  "slug: string;",
  "subdomain: string | null;",
  "billing_tier: string;",
]) {
  assert.ok(response.includes(field), `create response includes ${field}`);
}
assert.doesNotMatch(response, /role|created_at|access_token|refresh_token/);

const failureType = matchDeclaration(types, /export type TeamsCreateWorkspaceFailureType =/);
for (const failure of [
  "TeamsAccountAuthFailureType",
  "interactive_account_access_required",
  "share_guest_forbidden",
  "validation",
  "unknown",
]) {
  assert.match(failureType, new RegExp(failure), `failure type includes ${failure}`);
}
assert.doesNotMatch(failureType, /not_found|rate_limited/);


const createWorkspace = matchBlock(
  teamsApi,
  /  createWorkspace\(\n\s+body: TeamsCreateWorkspaceRequest,\n\s+interactiveAccessToken\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<TeamsCreateWorkspaceResponse>> \{/
);
assert.match(createWorkspace, /validateCreateWorkspaceInput\(body\)/);
assert.match(createWorkspace, /validationFailure<TeamsCreateWorkspaceResponse>\(validation\.errors\)/);
assert.match(createWorkspace, /`\$\{TEAMS_BASE\}\/workspaces`/);
assert.match(createWorkspace, /method: "POST"/);
assert.match(createWorkspace, /body,/);
assert.match(createWorkspace, /token: interactiveAccessToken/);
assert.match(createWorkspace, /auth: interactiveAccessToken === undefined/);
assert.match(createWorkspace, /signal,/);
assert.match(createWorkspace, /expectedStatuses: \[201\]/);
assert.match(newWorkspacePage, /refreshAccountSession\(\)/);
assert.match(
  newWorkspacePage,
  /createWorkspace\(\n\s+\{ name: name\.trim\(\) \},\n\s+accountSession\.accessToken\n\s+\)/
);
assert.match(onboardingPage, /refreshAccountSession\(\)/);
assert.match(
  onboardingPage,
  /createWorkspace\(\n\s+\{ name: workspaceName\.trim\(\) \},\n\s+accountSession\.accessToken\n\s+\)/
);

const classifier = matchBlock(
  teamsApi,
  /  classifyCreateWorkspaceFailure\(failure: ApiFailure\): TeamsCreateWorkspaceFailureType \{/
);
assert.match(classifier, /classifyTeamsAccountAuthFailure\(failure\)/);
assert.match(classifier, /return accountAuthFailure/);
assert.match(classifier, /return "interactive_account_access_required"/);
assert.match(classifier, /return "share_guest_forbidden"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(classifier, /404|not_found|429|rate_limited/);

const validator = matchBlock(
  teamsApi,
  /function validateCreateWorkspaceInput\(body: TeamsCreateWorkspaceRequest\): ValidationResult \{/
);
assert.match(validator, /name is required/);
assert.match(validator, /name must be a string/);
assert.match(validator, /name must be at least 1 character/);
assert.match(validator, /name must be at most 120 characters/);
assert.match(validator, /name"\]\)/);
assert.match(teamsApi, /const WORKSPACE_NAME_MAX_LENGTH = 120;/);
assert.match(teamsApi, /function validationFailure<T>\(errors: string\[\]\): ApiResult<T> \{/);
assert.ok(packageJson.scripts["test:teams-create-workspace"], "package includes route contract script");
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-create-workspace"),
  "aggregate teams script runs create workspace contract"
);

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

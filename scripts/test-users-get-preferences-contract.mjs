import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const usersDoc = readFileSync("src/docs/api/users.md", "utf8");
const usersApi = readFileSync("src/lib/api/iam/users.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");

assert.match(usersDoc, /#### GET \/me\/preferences/);
assert.match(
  usersDoc,
  /Return the authenticated account user's UI preferences as a complete backend-shaped object\./
);
assert.match(usersDoc, /Does not accept a request body, query parameters, or path parameters\./);
assert.match(usersDoc, /Response — `200 OK`/);
for (const field of [
  "theme",
  "default_schema",
  "query_limit",
  "auto_save_queries",
  "show_row_counts",
  "notifications.email",
  "notifications.in_app",
  "notifications.security_alerts",
  "notifications.team_activity",
  "notifications.schema_migrations",
  "notifications.backup_alerts",
  "notifications.billing_alerts",
  "notifications.platform_updates",
]) {
  assert.ok(usersDoc.includes(`\`${field}\``), `doc includes ${field}`);
}
for (const status of ["200", "401", "403", "404"]) {
  assert.match(usersDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}

const theme = matchDeclaration(types, /export type UserPreferencesTheme =/);
assert.match(theme, /"light" \| "dark" \| "system"/);

const notifications = matchBlock(types, /export interface UserNotificationPreferences \{/);
for (const field of [
  "email",
  "in_app",
  "security_alerts",
  "team_activity",
  "schema_migrations",
  "backup_alerts",
  "billing_alerts",
  "platform_updates",
]) {
  assert.ok(notifications.includes(`${field}: boolean;`), `notifications includes ${field}`);
}

const preferences = matchBlock(types, /export interface UserPreferences \{/);
for (const field of [
  "theme: UserPreferencesTheme;",
  "default_schema: string;",
  "query_limit: number;",
  "auto_save_queries: boolean;",
  "show_row_counts: boolean;",
  "notifications: UserNotificationPreferences;",
]) {
  assert.ok(preferences.includes(field), `preferences includes ${field}`);
}

const failureType = matchDeclaration(types, /export type UserPreferencesFailureType =/);
for (const failure of [
  "auth_missing",
  "auth_invalid",
  "share_guest_forbidden",
  "user_not_found",
  "unknown",
]) {
  assert.ok(failureType.includes(`"${failure}"`), `preferences failure type includes ${failure}`);
}
assert.doesNotMatch(failureType, /validation|file_too_large|custom_avatar_cleanup_failed/);

const getPreferences = matchBlock(
  usersApi,
  /  getPreferences\(\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<UserPreferences>> \{/
);
assert.match(getPreferences, /`\$\{USERS_BASE\}\/me\/preferences`/);
assert.match(getPreferences, /method: "GET"/);
assert.match(getPreferences, /token: credential/);
assert.match(getPreferences, /auth: credential === undefined/);
assert.match(getPreferences, /signal,/);
assert.match(getPreferences, /expectedStatuses: \[200\]/);
assert.doesNotMatch(getPreferences, /body:/);

const classifier = matchBlock(
  usersApi,
  /  classifyPreferencesFailure\(failure: ApiFailure\): UserPreferencesFailureType \{/
);
assert.match(classifier, /Authorization header missing\./);
assert.match(classifier, /return "auth_missing"/);
assert.match(classifier, /failure\.meta\.status === 401/);
assert.match(classifier, /return "auth_invalid"/);
assert.match(classifier, /Share-link guests cannot perform account operations\./);
assert.match(classifier, /return "share_guest_forbidden"/);
assert.match(classifier, /User not found\./);
assert.match(classifier, /return "user_not_found"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(classifier, /422|413|415|503|validation/);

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

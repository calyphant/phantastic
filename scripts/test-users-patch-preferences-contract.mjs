import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const usersDoc = readFileSync("src/docs/api/users.md", "utf8");
const usersApi = readFileSync("src/lib/api/iam/users.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");

assert.match(usersDoc, /#### PATCH \/me\/preferences/);
assert.match(usersDoc, /Accepts only the `updates` object shown below/);
assert.match(usersDoc, /`updates` must contain at least one supported preference field/);
assert.match(usersDoc, /`null` is not accepted for any supported field/);
assert.match(usersDoc, /`query_limit` is response-only compatibility data/);
assert.match(usersDoc, /Nested `notifications` updates are partial/);
assert.match(usersDoc, /Returns the same complete preferences shape as `GET \/me\/preferences`/);
for (const field of [
  "updates.theme",
  "updates.default_schema",
  "updates.auto_save_queries",
  "updates.show_row_counts",
  "updates.notifications.email",
  "updates.notifications.in_app",
  "updates.notifications.security_alerts",
  "updates.notifications.team_activity",
  "updates.notifications.schema_migrations",
  "updates.notifications.backup_alerts",
  "updates.notifications.billing_alerts",
  "updates.notifications.platform_updates",
]) {
  assert.ok(usersDoc.includes(`\`${field}\``), `doc includes ${field}`);
}
for (const status of ["200", "401", "403", "404", "422"]) {
  assert.match(usersDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}

const notificationUpdates = matchDeclaration(
  types,
  /export type UserNotificationPreferenceUpdates =/
);
assert.match(notificationUpdates, /Partial<UserNotificationPreferences>/);

const preferenceUpdates = matchBlock(types, /export interface UserPreferenceUpdates \{/);
for (const field of [
  "theme?: UserPreferencesTheme;",
  "default_schema?: string;",
  "auto_save_queries?: boolean;",
  "show_row_counts?: boolean;",
  "notifications?: UserNotificationPreferenceUpdates;",
]) {
  assert.ok(preferenceUpdates.includes(field), `preference updates includes ${field}`);
}
assert.doesNotMatch(preferenceUpdates, /query_limit/);

const patchRequest = matchBlock(types, /export interface UserPatchPreferencesRequest \{/);
assert.match(patchRequest, /updates: UserPreferenceUpdates;/);

const failureType = matchDeclaration(types, /export type UserPatchPreferencesFailureType =/);
assert.match(failureType, /UserPreferencesFailureType \| "validation"/);

const patchPreferences = matchBlock(
  usersApi,
  /  patchPreferences\(\n\s+body: UserPatchPreferencesRequest,\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<UserPreferences>> \{/
);
assert.match(patchPreferences, /compactPatchPreferencesRequest\(body\)/);
assert.match(patchPreferences, /validatePatchPreferencesInput\(requestBody\)/);
assert.match(patchPreferences, /validationFailure<UserPreferences>/);
assert.match(patchPreferences, /`\$\{USERS_BASE\}\/me\/preferences`/);
assert.match(patchPreferences, /method: "PATCH"/);
assert.match(patchPreferences, /body: requestBody/);
assert.match(patchPreferences, /token: credential/);
assert.match(patchPreferences, /auth: credential === undefined/);
assert.match(patchPreferences, /signal,/);
assert.match(patchPreferences, /expectedStatuses: \[200\]/);

const classifier = matchBlock(
  usersApi,
  /  classifyPatchPreferencesFailure\(failure: ApiFailure\): UserPatchPreferencesFailureType \{/
);
assert.match(classifier, /classifyPreferencesFailure\(failure\)/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);

const compact = matchBlock(
  usersApi,
  /function compactPatchPreferencesRequest\(\n\s+body: UserPatchPreferencesRequest\n\): UserPatchPreferencesRequest \{/
);
assert.match(compact, /value !== undefined/);
assert.match(compact, /requestBody\.updates = updates/);
assert.match(compact, /updates\.notifications = Object\.fromEntries/);

const validator = matchBlock(
  usersApi,
  /function validatePatchPreferencesInput\(body: UserPatchPreferencesRequest\): ValidationResult \{/
);
for (const expected of [
  "updates is required",
  "updates must contain at least one preference field",
  "updates.theme must be light, dark, or system",
  "updates.default_schema must be at least 1 character",
  "updates.default_schema must be at most 63 characters",
  "updates.notifications cannot be null",
  "updates.notifications must contain at least one notification field",
]) {
  assert.ok(validator.includes(expected), `validator includes ${expected}`);
}
assert.match(validator, /PREFERENCE_UPDATE_FIELDS/);
assert.match(validator, /NOTIFICATION_PREFERENCE_FIELDS/);
assert.match(validator, /validateBooleanPreference\(updates, "auto_save_queries", errors\)/);
assert.match(validator, /validateBooleanPreference\(updates, "show_row_counts", errors\)/);
assert.match(validator, /updates\.\$\{field\} is not supported/);
assert.match(validator, /updates\.notifications\.\$\{field\} is not supported/);

const scalarValidator = matchBlock(
  usersApi,
  /function validatePreferenceScalar\(\n\s+updates: Record<string, unknown>,/
);
assert.match(scalarValidator, /updates\.\$\{field\} cannot be null/);

assert.match(usersApi, /function validateBooleanPreference/);
assert.match(usersApi, /\$\{path\} must be a boolean/);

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

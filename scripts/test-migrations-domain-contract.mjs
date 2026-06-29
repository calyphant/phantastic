import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const doc = readFileSync("src/docs/api/migrations.md", "utf8");
const api = readFileSync("src/lib/api/engine/migrations.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const errors = readFileSync("src/lib/api/errors.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");

for (const route of [
  "GET /{connection_id}",
  "GET /{connection_id}/apply-status",
  "POST /{connection_id}/validate",
  "GET /{connection_id}/conflicts",
  "POST /{connection_id}",
  "GET /{connection_id}/{migration_id}",
  "DELETE /{connection_id}/{migration_id}",
  "POST /{connection_id}/{migration_id}/apply",
  "POST /{connection_id}/{migration_id}/rollback",
  "POST /{connection_id}/{migration_id}/resolve",
  "POST /{connection_id}/apply-all",
]) {
  assert.match(doc, new RegExp(`## ${escapeRegExp(route)}`));
}

for (const method of [
  "list", "applyStatus", "validate", "conflicts", "create", "get", "delete", "apply", "rollback",
  "resolve", "applyAll", "export", "createApprovalRequest", "listApplyWindows", "updateGovernancePolicy",
  "dispatchNotifications", "listEnvironments", "createPromotionRun", "listSeries", "rebaseSeries",
  "diagnostics", "conflictDiff", "explainConflicts", "split", "suggestRenameResolution",
]) {
  assert.match(api, new RegExp(`${method}\\(`), `missing MigrationsApi.${method}`);
}

assert.match(api, /const MIGRATIONS_BASE = "\/migrations"/);
assert.match(api, /expectedStatuses: \[201\]/);
assert.match(api, /expectedStatuses: \[204\]/);
assert.match(api, /auth: true/);
assert.match(api, /classifyFailure\(failure: ApiFailure\): MigrationFailureType/);
assert.match(api, /domainCode\(failure\)/);

for (const typeName of [
  "MigrationResponse", "CreateMigrationRequest", "ApplyMigrationRequest", "ResolveMigrationRequest",
  "MigrationConflictsResponse", "ValidateMigrationResponse", "MigrationFailureType", "DomainErrorDetail",
]) {
  assert.match(types, new RegExp(`export (interface|type) ${typeName}`), `missing ${typeName}`);
}

for (const code of [
  "INSUFFICIENT_ROLE", "APPLY_LOCK_CONTENTION", "STALE_IDEMPOTENCY_KEY", "UNRESOLVED_CONFLICTS",
  "PENDING_PREDECESSORS", "CONFIRMATION_REQUIRED", "BACKUP_REQUIRED", "BASELINE_ROLLBACK_FORBIDDEN",
]) {
  assert.match(doc, new RegExp(code));
  assert.match(api, new RegExp(code.toLowerCase()));
}

assert.match(errors, /isDomainErrorDetail/);
assert.match(errors, /next_actions/);
assert.match(index, /engine: \{/);
assert.match(index, /migrations: new MigrationsApi\(client\)/);
assert.match(index, /export \{[^}]*ApiClient[^}]*AuthApi[^}]*MigrationsApi[^}]*TeamsApi[^}]*UsersApi[^}]*\}/);

for (const typeName of [
  "MigrationApprovalRequest",
  "MigrationApprovalReviewRequest",
  "MigrationApplyWindowRequest",
  "MigrationGovernancePolicyRequest",
  "MigrationNotificationDispatchRequest",
  "MigrationEnvironmentRequest",
  "MigrationPromotionRunRequest",
  "MigrationSeriesOperationRequest",
  "MigrationSplitRequest",
]) {
  assert.match(types, new RegExp(`export (interface|type) ${typeName}`), `missing typed migration contract ${typeName}`);
}

for (const signature of [
  "createApprovalRequest(connectionId: string, migrationId: string, body: MigrationApprovalRequest",
  "reviewApproval(connectionId: string, migrationId: string, body: MigrationApprovalReviewRequest",
  "createApplyWindow(connectionId: string, body: MigrationApplyWindowRequest",
  "updateGovernancePolicy(connectionId: string, body: MigrationGovernancePolicyRequest",
  "dispatchNotifications(connectionId: string, body: MigrationNotificationDispatchRequest",
  "createEnvironment(body: MigrationEnvironmentRequest",
  "createPromotionRun(sourceConnectionId: string, seriesId: string, body: MigrationPromotionRunRequest",
  "rebaseSeries(connectionId: string, sourceSeriesId: string, body: MigrationSeriesOperationRequest",
  "split(connectionId: string, migrationId: string, body: MigrationSplitRequest",
]) {
  assert.match(api, new RegExp(escapeRegExp(signature)), `missing typed method signature: ${signature}`);
}

assert.doesNotMatch(api, /Idempotency-Key/, "migrations doc requires idempotency in request bodies, not headers");
assert.match(types, /migration_version: string \| null/);
assert.match(types, /user_id: string \| null/);

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const doc = readFileSync("src/docs/api/migrations.md", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");

// ─── GET /{connection_id} ───────────────────────────────────────────────────

const listSection = doc.match(/## GET \/\{connection_id\}.*?(?=---)/s)?.[0] ?? "";
assert.match(listSection, /List all migrations/);
assert.match(listSection, /Bearer token required/);
assert.match(listSection, /Minimum workspace role: \*\*viewer\*\*/);
assert.match(listSection, /\| `applied`/);
assert.match(listSection, /\| `limit`/);
assert.match(listSection, /\| `offset`/);
assert.match(listSection, /Status: `200`/);
assert.match(listSection, /Returns a JSON array of `MigrationResponse`/);
assert.match(listSection, /"id": "uuid"/);
assert.match(listSection, /"status": "pending"/);
assert.match(listSection, /is_active_series/);
assert.match(listSection, /is_archived_series/);
assert.match(listSection, /pending_predecessor_count/);
assert.match(listSection, /apply_lease_state/);
assert.match(listSection, /403.*Insufficient workspace role/);
assert.match(listSection, /404.*Connection not found/);
assert.match(listSection, /refetch after any apply, rollback, resolve, or delete/);

console.log("✓ GET /{connection_id} route contract verified");

// ─── GET /{connection_id}/apply-status ───────────────────────────────────

const applyStatusSection = doc.match(/## GET \/\{connection_id\}\/apply-status.*?(?=---)/s)?.[0] ?? "";
assert.match(applyStatusSection, /Check whether a migration is currently being applied/);
assert.match(applyStatusSection, /Bearer token required/);
assert.match(applyStatusSection, /Minimum workspace role: \*\*viewer\*\*/);
assert.match(applyStatusSection, /applying/);
assert.match(applyStatusSection, /migration_id/);
assert.match(applyStatusSection, /migration_version/);
assert.match(applyStatusSection, /started_at/);
assert.match(applyStatusSection, /user_id/);
assert.match(applyStatusSection, /Poll every 2–5 seconds/);

assert.match(types, /export interface MigrationApplyStatusResponse/);
assert.match(types, /applying: boolean/);
assert.match(types, /migration_id: string \| null/);
assert.match(types, /migration_version: string \| null/);
assert.match(types, /started_at: string \| null/);
assert.match(types, /user_id: string \| null/);

console.log("✓ GET /{connection_id}/apply-status route contract verified");

// ─── POST /{connection_id}/validate ─────────────────────────────────────

const validateSection = doc.match(/## POST \/\{connection_id\}\/validate.*?(?=---)/s)?.[0] ?? "";
assert.match(validateSection, /Validate migration SQL syntax/);
assert.match(validateSection, /Bearer token required/);
assert.match(validateSection, /Minimum workspace role: \*\*viewer\*\*/);
assert.match(validateSection, /up_sql/);
assert.match(validateSection, /syntax_valid/);
assert.match(validateSection, /validation_error/);
assert.match(validateSection, /Gate the "Create Migration" button/);

assert.match(types, /export interface ValidateMigrationRequest/);
assert.match(types, /up_sql: string/);
assert.match(types, /export interface ValidateMigrationResponse/);
assert.match(types, /syntax_valid: boolean/);
assert.match(types, /validation_error: string \| null/);

console.log("✓ POST /{connection_id}/validate route contract verified");

// ─── GET /{connection_id}/conflicts ─────────────────────────────────────

const conflictsSection = doc.match(/## GET \/\{connection_id\}\/conflicts.*?(?=---)/s)?.[0] ?? "";
assert.match(conflictsSection, /Get a consolidated conflict analysis/);
assert.match(conflictsSection, /Bearer token required/);
assert.match(conflictsSection, /Minimum workspace role: \*\*viewer\*\*/);
assert.match(conflictsSection, /pending_count/);
assert.match(conflictsSection, /conflicted_count/);
assert.match(conflictsSection, /has_divergent_heads/);
assert.match(conflictsSection, /conflicts/);
assert.match(conflictsSection, /resolution_options/);
assert.match(conflictsSection, /summary/);

assert.match(types, /export interface MigrationConflict/);
assert.match(types, /export interface MigrationConflictsResponse/);

console.log("✓ GET /{connection_id}/conflicts route contract verified");

// ─── POST /{connection_id} ───────────────────────────────────────────────

const createSection = doc.match(/## POST \/\{connection_id\}.*?(?=##)/s)?.[0] ?? "";
assert.match(createSection, /Create a new migration record/);
assert.match(createSection, /Bearer token required/);
assert.match(createSection, /Minimum workspace role: \*\*editor\*\*/);
assert.match(createSection, /label/);
assert.match(createSection, /up_sql/);
assert.match(createSection, /down_sql/);
assert.match(createSection, /generated_by/);
assert.match(createSection, /Status: `201`/);
assert.match(createSection, /UNSUPPORTED_GENERATED_BY/);
assert.match(createSection, /MIGRATION_SAFETY_CHECKS_REQUIRED/);
assert.match(createSection, /INSUFFICIENT_PRIVILEGES/);

assert.match(types, /export interface CreateMigrationRequest/);
assert.match(types, /label: string/);
assert.match(types, /up_sql: string/);
assert.match(types, /down_sql\?: string \| null/);
assert.match(types, /generated_by\?: MigrationCreateGeneratedBy/);

console.log("✓ POST /{connection_id} route contract verified");

// ─── GET /{connection_id}/{migration_id} ─────────────────────────────────

const getSection = doc.match(/## GET \/\{connection_id\}\/\{migration_id\}.*?(?=---)/s)?.[0] ?? "";
assert.match(getSection, /Retrieve a single migration/);
assert.match(getSection, /Bearer token required/);
assert.match(getSection, /Minimum workspace role: \*\*viewer\*\*/);
assert.match(getSection, /Returns a single `MigrationResponse`/);
assert.match(getSection, /pending_predecessor_count.*show "waiting on N predecessors"/);
assert.match(getSection, /use governance fields to gate the apply button/);

console.log("✓ GET /{connection_id}/{migration_id} route contract verified");

// ─── DELETE /{connection_id}/{migration_id} ──────────────────────────────

const deleteSection = doc.match(/## DELETE \/\{connection_id\}\/\{migration_id\}.*?(?=---)/s)?.[0] ?? "";
assert.match(deleteSection, /Delete an unapplied migration/);
assert.match(deleteSection, /Bearer token required/);
assert.match(deleteSection, /Minimum workspace role: \*\*editor\*\*/);
assert.match(deleteSection, /Status: `204 No Content`/);
assert.match(deleteSection, /already applied.*must be rolled back/);
assert.match(deleteSection, /INSUFFICIENT_ROLE.*403.*Caller lacks editor role/);

console.log("✓ DELETE /{connection_id}/{migration_id} route contract verified");

// ─── POST /{connection_id}/{migration_id}/apply ─────────────────────────

const applySection = doc.match(/## POST \/\{connection_id\}\/\{migration_id\}\/apply.*?(?=---)/s)?.[0] ?? "";
assert.match(applySection, /Apply a single migration/);
assert.match(applySection, /Bearer token required/);
assert.match(applySection, /Minimum workspace role: \*\*admin\*\*/);
assert.match(applySection, /force_apply.*boolean.*No.*Default.*false.*Override conflict/);
assert.match(applySection, /force_reason.*string or null.*Conditional.*1–2000 chars/);
assert.match(applySection, /confirmed.*boolean.*No.*Default.*false.*Required for destructive/);
assert.match(applySection, /confirm_token.*string or null.*No.*8–512 chars/);
assert.match(applySection, /backup_id.*UUID or null.*No.*Required when backup-before-apply/);
assert.match(applySection, /idempotency_key.*string or null.*No.*8–160 chars.*retrying/);
assert.match(applySection, /APPLY_LOCK_CONTENTION.*409.*Another apply in progress/);
assert.match(applySection, /UNRESOLVED_CONFLICTS.*409.*Unresolved conflicts/);
assert.match(applySection, /PENDING_PREDECESSORS.*409.*Earlier migrations/);
assert.match(applySection, /OUTSIDE_APPLY_WINDOW.*409.*scheduled apply window/);
assert.match(applySection, /CONFIRMATION_REQUIRED.*409.*confirmation token/);
assert.match(applySection, /BACKUP_REQUIRED.*409.*fresh backup required/);
assert.match(applySection, /STALE_IDEMPOTENCY_KEY.*409.*already completed/);

assert.match(types, /export interface ApplyMigrationRequest/);
assert.match(types, /force_apply\?: boolean/);
assert.match(types, /force_reason\?: string \| null/);
assert.match(types, /confirmed\?: boolean/);
assert.match(types, /confirm_token\?: string \| null/);
assert.match(types, /backup_id\?: string \| null/);
assert.match(types, /idempotency_key\?: string \| null/);

console.log("✓ POST /{connection_id}/{migration_id}/apply route contract verified");

// ─── POST /{connection_id}/{migration_id}/rollback ────────────────────────

const rollbackSection = doc.match(/## POST \/\{connection_id\}\/\{migration_id\}\/rollback.*?(?=---)/s)?.[0] ?? "";
assert.match(rollbackSection, /Roll back an applied migration/);
assert.match(rollbackSection, /Bearer token required/);
assert.match(rollbackSection, /Minimum workspace role: \*\*admin\*\*/);
assert.match(rollbackSection, /executing its `down_sql`/);
assert.match(rollbackSection, /applied: false.*rolled_back_at populated/);
assert.match(rollbackSection, /BASELINE_ROLLBACK_FORBIDDEN.*409.*Baseline migrations cannot/);
assert.match(rollbackSection, /PARENT_NOT_APPLIED.*409.*Parent migration/);

console.log("✓ POST /{connection_id}/{migration_id}/rollback route contract verified");

// ─── POST /{connection_id}/{migration_id}/resolve ────────────────────────

const resolveSection = doc.match(/## POST \/\{connection_id\}\/\{migration_id\}\/resolve.*?(?=---)/s)?.[0] ?? "";
assert.match(resolveSection, /Resolve a migration conflict/);
assert.match(resolveSection, /Bearer token required/);
assert.match(resolveSection, /Minimum workspace role: \*\*editor\*\*/);
assert.match(resolveSection, /strategy.*string.*Yes.*accept.*rebase.*skip.*squash.*split.*convert_to_rename/s);
assert.match(resolveSection, /target_migration_id.*string or null.*Conditional/);
assert.match(resolveSection, /comment.*string or null.*No/);
assert.match(resolveSection, /split_groups.*number.*null.*For split strategy/);
assert.match(resolveSection, /rename_suggestion_index.*integer.*For convert_to_rename/);
assert.match(resolveSection, /For `split`: returns a `SplitMigrationResponse`/);
assert.match(resolveSection, /contract.*migration_split\.v1/);

assert.match(types, /export interface ResolveMigrationRequest/);
assert.match(types, /strategy: MigrationConflictStrategy/);
assert.match(types, /target_migration_id\?: string \| null/);
assert.match(types, /comment\?: string \| null/);
assert.match(types, /split_groups\?: number\[\]\[\] \| null/);
assert.match(types, /rename_suggestion_index\?: number/);

assert.match(types, /export interface SplitMigrationResponse/);
assert.match(types, /contract: "migration_split.v1"/);
assert.match(types, /migrations: MigrationResponse\[\]/);

console.log("✓ POST /{connection_id}/{migration_id}/resolve route contract verified");

console.log("\n✅ Primary route contract tests passed!");
console.log("   Verified: list, applyStatus, validate, conflicts, create, get, delete, apply, rollback, resolve");
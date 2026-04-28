// src/lib/api/migrations.ts
/**
 * Calyphant API — Migrations
 *
 * Covers:
 *  - GET  /api/v1/migrations/:conn_id
 *  - GET  /api/v1/migrations/:conn_id/conflicts
 *  - POST /api/v1/migrations/:conn_id
 *  - GET  /api/v1/migrations/:conn_id/:migration_id
 *  - DELETE /api/v1/migrations/:conn_id/:migration_id
 *  - POST /api/v1/migrations/:conn_id/:migration_id/apply
 *  - POST /api/v1/migrations/:conn_id/:migration_id/rollback
 *  - POST /api/v1/migrations/:conn_id/:migration_id/resolve
 *  - POST /api/v1/migrations/:conn_id/apply-all
 *  - GET  /api/v1/migrations/:conn_id/:migration_id/export
 */

import { get, post, del } from './client.ts';

// ─── Core migration type ──────────────────────────────────────────────────────

export type MigrationGeneratedBy = 'manual' | 'diff' | 'ai' | 'auto' | 'restore';

export interface Migration {
	id: string;
	connection_id: string;
	version: string;
	label: string;
	checksum: string;
	up_sql: string;
	down_sql: string | null;
	applied: boolean;
	applied_at: string | null;
	rolled_back_at: string | null;
	error: string | null;
	order_index: number;
	generated_by: MigrationGeneratedBy;
	syntax_valid: boolean;
	has_conflict: boolean;
	conflict_report: unknown | null;
	created_at: string;
}

// ─── List & filter ────────────────────────────────────────────────────────────

export interface ListMigrationsParams {
	applied?: boolean;
	limit?: number;
	offset?: number;
	[key: string]: string | number | boolean | null | undefined;
}

/** List all migrations for a connection. */
export function listMigrations(
	connection_id: string,
	params?: ListMigrationsParams
): Promise<Migration[]> {
	return get<Migration[]>(`/api/v1/migrations/${connection_id}`, params);
}

// ─── Conflicts ────────────────────────────────────────────────────────────────

export type ConflictResolutionStrategy = 'accept' | 'rebase' | 'skip' | 'squash';

export interface MigrationConflict {
	migration_id: string;
	migration_version: string;
	migration_label: string;
	blocker_id: string;
	blocker_version: string;
	blocker_label: string;
	conflict_type: string;
	affected_objects: string[];
	description: string;
}

export interface ConflictsResponse {
	pending_count: number;
	conflicted_count: number;
	has_divergent_heads: boolean;
	divergent_head_versions: string[];
	conflicts: MigrationConflict[];
	resolution_options: ConflictResolutionStrategy[];
	summary: string;
}

/** Get a conflict analysis for all pending migrations. */
export function getMigrationConflicts(connection_id: string): Promise<ConflictsResponse> {
	return get<ConflictsResponse>(`/api/v1/migrations/${connection_id}/conflicts`);
}

// ─── Create ───────────────────────────────────────────────────────────────────

export interface CreateMigrationInput {
	label: string;
	up_sql: string;
	down_sql?: string;
	generated_by?: MigrationGeneratedBy;
	skip_validation?: boolean;
	skip_conflict_check?: boolean;
}

/**
 * Create a new migration record (not yet applied).
 *
 * - If `has_conflict: true` in the response, apply is blocked until resolved.
 * - If `syntax_valid: false`, the SQL failed dry-run — delete and fix before applying.
 */
export function createMigration(
	connection_id: string,
	input: CreateMigrationInput
): Promise<Migration> {
	return post<Migration>(`/api/v1/migrations/${connection_id}`, input);
}

// ─── Single migration ─────────────────────────────────────────────────────────

/** Get a single migration by ID. */
export function getMigration(connection_id: string, migration_id: string): Promise<Migration> {
	return get<Migration>(`/api/v1/migrations/${connection_id}/${migration_id}`);
}

/** Delete an unapplied migration (204). Throws if the migration has been applied. */
export function deleteMigration(connection_id: string, migration_id: string): Promise<null> {
	return del<null>(`/api/v1/migrations/${connection_id}/${migration_id}`);
}

// ─── Apply & rollback ─────────────────────────────────────────────────────────

export interface ApplyMigrationInput {
	/** Set true to override conflict blocking after manual review. */
	force_apply?: boolean;
}

/**
 * Apply a single migration to the target database.
 * Emits WebSocket `migration_applied` event on success.
 */
export function applyMigration(
	connection_id: string,
	migration_id: string,
	input: ApplyMigrationInput = {}
): Promise<Migration> {
	return post<Migration>(`/api/v1/migrations/${connection_id}/${migration_id}/apply`, input);
}

/**
 * Rollback an applied migration using its down_sql.
 * Emits WebSocket `migration_rolled_back` event on success.
 */
export function rollbackMigration(connection_id: string, migration_id: string): Promise<Migration> {
	return post<Migration>(`/api/v1/migrations/${connection_id}/${migration_id}/rollback`);
}

// ─── Conflict resolution ──────────────────────────────────────────────────────

export interface ResolveConflictInput {
	strategy: ConflictResolutionStrategy;
	/** Required for 'rebase' and 'squash' strategies. */
	target_migration_id?: string;
}

/**
 * Resolve a conflict on a pending migration.
 *
 * Strategies:
 * - accept  — clear conflict flag, allow apply
 * - rebase  — move after target_migration_id
 * - skip    — mark applied without executing SQL
 * - squash  — merge into target_migration_id and delete this record
 */
export function resolveConflict(
	connection_id: string,
	migration_id: string,
	input: ResolveConflictInput
): Promise<Migration> {
	return post<Migration>(`/api/v1/migrations/${connection_id}/${migration_id}/resolve`, input);
}

// ─── Apply all ────────────────────────────────────────────────────────────────

export interface ApplyAllInput {
	force_apply?: boolean;
}

/** Apply all pending migrations in order. */
export function applyAllMigrations(
	connection_id: string,
	input: ApplyAllInput = {}
): Promise<Migration[]> {
	return post<Migration[]>(`/api/v1/migrations/${connection_id}/apply-all`, input);
}

// ─── Export ───────────────────────────────────────────────────────────────────

export interface MigrationExportResponse {
	filename: string;
	content: string;
}

/** Export a migration as an Alembic-compatible .py file. */
export function exportMigration(
	connection_id: string,
	migration_id: string
): Promise<MigrationExportResponse> {
	return get<MigrationExportResponse>(
		`/api/v1/migrations/${connection_id}/${migration_id}/export`
	);
}

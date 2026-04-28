// src/lib/api/schema-intelligence.ts
/**
 * Calyphant API — Schema Intelligence & Diff
 *
 * Covers:
 *  - POST /api/v1/schema/:conn_id/diff
 *  - POST /api/v1/schema/:conn_id/diff-against-sql
 *  - POST /api/v1/schema/:conn_id/diff-against-calyph
 *  - GET  /api/v1/schema/:conn_id/export
 *  - GET  /api/v1/schema/:conn_id/tables/:name/export
 *  - POST /api/v1/schema/:conn_id/snapshot
 *  - POST /api/v1/schema/:conn_id/auto-migrate
 *  - POST /api/v1/schema/:conn_id/history-diff
 */

import { get, post, postForm } from './client.ts';

// ─── Shared diff types ────────────────────────────────────────────────────────

export interface DiffChange {
	kind: string;
	object_type: string;
	object_name: string;
	table_name: string | null;
	detail: string | null;
	is_destructive: boolean;
	sql: string;
}

export type DiffSource = 'live' | 'schema_only';

export interface DiffResponse {
	source_label: string;
	target_label: string;
	changes: DiffChange[];
	sql: string;
	has_destructive_changes: boolean;
	summary: string;
	diff_source: DiffSource;
	error: string | null;
}

// ─── Diff ─────────────────────────────────────────────────────────────────────

export interface DiffAgainstConnectionInput {
	target_connection_id: string;
	source_label?: string;
	target_label?: string;
	schema_name?: string;
}

/** Compare this connection's live schema against another live connection. */
export function diffAgainstConnection(
	connection_id: string,
	input: DiffAgainstConnectionInput
): Promise<DiffResponse> {
	return post<DiffResponse>(`/api/v1/schema/${connection_id}/diff`, input);
}

export interface DiffAgainstSqlInput {
	schema_sql: string;
	live_label?: string;
	sql_label?: string;
	schema_name?: string;
}

/** Compare the live DB schema against a raw SQL schema string. */
export function diffAgainstSql(
	connection_id: string,
	input: DiffAgainstSqlInput
): Promise<DiffResponse> {
	return post<DiffResponse>(`/api/v1/schema/${connection_id}/diff-against-sql`, input);
}

export interface DiffAgainstCalyphInput {
	backup_file: File;
	live_label?: string;
	calyph_label?: string;
	schema_name?: string;
}

/**
 * Compare the live DB schema against DDL embedded in a .calyph.gz backup file.
 * Sends multipart/form-data.
 */
export function diffAgainstCalyph(
	connection_id: string,
	input: DiffAgainstCalyphInput
): Promise<DiffResponse> {
	const fd = new FormData();
	fd.append('backup_file', input.backup_file);
	if (input.live_label) fd.append('live_label', input.live_label);
	if (input.calyph_label) fd.append('calyph_label', input.calyph_label);
	if (input.schema_name) fd.append('schema_name', input.schema_name);

	return postForm<DiffResponse>(`/api/v1/schema/${connection_id}/diff-against-calyph`, fd);
}

// ─── Export ───────────────────────────────────────────────────────────────────

export interface SchemaExportStats {
	tables: number;
	views: number;
	materialized_views: number;
	enums: number;
	extensions: number;
}

export interface SchemaExportResponse {
	sql: string;
	database: string;
	stats: SchemaExportStats;
}

/** Export the full schema as executable SQL. */
export function exportSchema(
	connection_id: string,
	schema_name = 'public'
): Promise<SchemaExportResponse> {
	return get<SchemaExportResponse>(`/api/v1/schema/${connection_id}/export`, { schema_name });
}

export interface TableExportParams {
	schema_name?: string;
	include_indexes?: boolean;
	include_constraints?: boolean;
	include_drop?: boolean;
	[key: string]: string | number | boolean | null | undefined;
}

export interface TableExportResponse {
	table: string;
	schema: string;
	kind: string;
	row_count_estimate: number;
	sql: string;
	columns: unknown[];
	primary_key: string[];
	indexes: unknown[];
	foreign_keys: unknown[];
	check_constraints: unknown[];
	unique_constraints: unknown[];
}

/** Export DDL for a single table. */
export function exportTable(
	connection_id: string,
	table_name: string,
	params: TableExportParams = {}
): Promise<TableExportResponse> {
	return get<TableExportResponse>(
		`/api/v1/schema/${connection_id}/tables/${table_name}/export`,
		params
	);
}

// ─── Snapshot ─────────────────────────────────────────────────────────────────

export interface SnapshotResponse {
	snapshot_id: string;
	captured_at: string;
	table_count: number;
	/** false means Redis is unavailable; use manual migration workflow instead. */
	redis_available: boolean;
}

/**
 * Capture a pre-edit schema snapshot.
 * Call BEFORE making visual edits in the schema editor.
 * Snapshots expire after 2 hours.
 */
export function captureSnapshot(
	connection_id: string,
	schema_name = 'public'
): Promise<SnapshotResponse> {
	return post<SnapshotResponse>(`/api/v1/schema/${connection_id}/snapshot?schema_name=${encodeURIComponent(schema_name)}`);
	// schema_name is a query param
}

export function captureSnapshotForSchema(
	connection_id: string,
	schema_name = 'public'
): Promise<SnapshotResponse> {
	// The endpoint uses a query param, not a body field
	return post<SnapshotResponse>(
		`/api/v1/schema/${connection_id}/snapshot?schema_name=${encodeURIComponent(schema_name)}`
	);
}

// ─── Auto-migrate ─────────────────────────────────────────────────────────────

export interface AutoMigrateInput {
	snapshot_id: string;
	label: string;
	schema_name?: string;
}

export interface AutoMigrateCreated {
	created: true;
	migration_id: string;
	version: string;
	label: string;
	up_sql: string;
	down_sql: string;
	changes: unknown[];
	message: string;
}

export interface AutoMigrateNoop {
	created: false;
	message: string;
}

export type AutoMigrateResponse = AutoMigrateCreated | AutoMigrateNoop;

/**
 * Diff the current schema against a pre-captured snapshot and auto-create a migration.
 * Returns AutoMigrateNoop when no changes are detected.
 */
export function autoMigrate(
	connection_id: string,
	input: AutoMigrateInput
): Promise<AutoMigrateResponse> {
	return post<AutoMigrateResponse>(`/api/v1/schema/${connection_id}/auto-migrate`, input);
}

// ─── History diff ─────────────────────────────────────────────────────────────

export interface HistoryDiffInput {
	from_order_index?: number;
	to_order_index?: number;
	from_version?: string;
	to_version?: string;
	semantic?: boolean;
	scratch_url?: string | null;
}

export interface HistoryDiffResponse {
	from_version: string;
	to_version: string;
	migration_count: number;
	changes: unknown[];
	up_sql: string;
	down_sql: string;
	has_destructive_changes: boolean;
	summary: string;
}

/**
 * Diff the schema at two points in migration history.
 * Use from/to order indexes or version strings.
 * Set semantic: true with scratch_url for a full migra-powered diff.
 */
export function historyDiff(
	connection_id: string,
	input: HistoryDiffInput
): Promise<HistoryDiffResponse> {
	return post<HistoryDiffResponse>(`/api/v1/schema/${connection_id}/history-diff`, input);
}

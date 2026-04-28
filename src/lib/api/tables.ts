// src/lib/api/tables.ts
/**
 * Calyphant API — Tables (Spreadsheet Editor)
 *
 * Covers:
 *  - GET  /api/v1/tables/:conn_id
 *  - POST /api/v1/tables/:conn_id/:table/rows/query
 *  - GET  /api/v1/tables/:conn_id/:table/stream        (async generator)
 *  - POST /api/v1/tables/:conn_id/:table/rows
 *  - PATCH/DELETE /api/v1/tables/:conn_id/:table/rows/:pk
 *  - POST /api/v1/tables/:conn_id/:table/rows/bulk-delete
 *  - POST /api/v1/tables/:conn_id/:table/rows/bulk-update
 *  - POST /api/v1/tables/:conn_id/:table/rows/:pk/undo
 *  - GET  /api/v1/tables/:conn_id/:table/pk
 *  - POST/PUT/DELETE /api/v1/tables/:conn_id/:table/rows/:pk/lock
 *  - GET  /api/v1/tables/:conn_id/:table/locks
 *  - POST /api/v1/tables/:conn_id/import/parse
 *  - POST /api/v1/tables/:conn_id/import/execute
 *  - POST /api/v1/tables/:conn_id/import/sheets
 *  - GET  /api/v1/tables/:conn_id/:table/export/csv|json
 */

import { get, post, patch, put, del, postForm, streamSSE } from './client.ts';

// ─── Table list ───────────────────────────────────────────────────────────────

export interface TableMeta {
	table_name: string;
	table_type: string;
	size: string;
	row_estimate: number;
	column_count: number;
}

export interface TableMetaListResponse {
	tables: TableMeta[];
}

/** List all tables with size and row count estimates. */
export function listTablesMeta(
	connection_id: string,
	schema_name = 'public'
): Promise<TableMetaListResponse> {
	return get<TableMetaListResponse>(`/api/v1/tables/${connection_id}`, { schema_name });
}

// ─── Row query ────────────────────────────────────────────────────────────────

export type FilterOperator =
	| 'eq'
	| 'neq'
	| 'gt'
	| 'gte'
	| 'lt'
	| 'lte'
	| 'like'
	| 'ilike'
	| 'is_null'
	| 'is_not_null'
	| 'in';

export interface RowFilter {
	column: string;
	operator: FilterOperator;
	value: unknown;
}

export interface RowSort {
	column: string;
	direction: 'asc' | 'desc';
}

export interface QueryRowsInput {
	filters?: RowFilter[];
	sort?: RowSort[];
	limit?: number;
	offset?: number;
	columns?: string[];
}

export interface QueryRowsResponse {
	rows: Record<string, unknown>[];
	total: number;
	columns: string[];
	limit: number;
	offset: number;
}

/** Fetch rows with filtering, sorting, and pagination. */
export function queryRows(
	connection_id: string,
	table_name: string,
	input: QueryRowsInput,
	schema_name = 'public'
): Promise<QueryRowsResponse> {
	return post<QueryRowsResponse>(
		`/api/v1/tables/${connection_id}/${table_name}/rows/query?schema_name=${encodeURIComponent(schema_name)}`,
		input
	);
}

// ─── Stream table ─────────────────────────────────────────────────────────────

export interface TableStreamChunk {
	chunk: number;
	rows: Record<string, unknown>[];
	count: number;
}

export interface TableStreamDone {
	done: true;
}

export type TableStreamEvent = TableStreamChunk | TableStreamDone;

/**
 * Stream all rows from a table as Server-Sent Events.
 */
export function streamTable(
	connection_id: string,
	table_name: string,
	schema_name = 'public',
	signal?: AbortSignal
): AsyncGenerator<TableStreamEvent, void, unknown> {
	return streamTableInternal(connection_id, table_name, schema_name, signal);
}

async function* streamTableInternal(
	connection_id: string,
	table_name: string,
	schema_name: string,
	signal?: AbortSignal
): AsyncGenerator<TableStreamEvent, void, unknown> {
	yield* streamSSE<TableStreamEvent>(
		`/api/v1/tables/${connection_id}/${table_name}/stream?schema_name=${encodeURIComponent(schema_name)}`,
		{},
		signal
	);
}

// ─── Row mutations ────────────────────────────────────────────────────────────

export interface InsertRowInput {
	data: Record<string, unknown>;
}

/** Insert a single row. Returns the full inserted row via RETURNING *. */
export function insertRow(
	connection_id: string,
	table_name: string,
	input: InsertRowInput,
	schema_name = 'public'
): Promise<Record<string, unknown>> {
	return post<Record<string, unknown>>(
		`/api/v1/tables/${connection_id}/${table_name}/rows?schema_name=${encodeURIComponent(schema_name)}`,
		input
	);
}

export interface UpdateRowInput {
	data: Record<string, unknown>;
	row_version?: Record<string, unknown>;
}

/** Update a single row by primary key. */
export function updateRow(
	connection_id: string,
	table_name: string,
	pk_value: string,
	input: UpdateRowInput,
	params: { schema_name?: string; pk_column?: string } = {}
): Promise<Record<string, unknown>> {
	const { schema_name = 'public', pk_column = 'id' } = params;
	return patch<Record<string, unknown>>(
		`/api/v1/tables/${connection_id}/${table_name}/rows/${pk_value}?schema_name=${encodeURIComponent(schema_name)}&pk_column=${encodeURIComponent(pk_column)}`,
		input
	);
}

// ─── Row delete (two-phase) ───────────────────────────────────────────────────

export interface DeleteRowPhase1Response {
	confirmed: false;
	row: Record<string, unknown>;
	message: string;
}

export interface DeleteRowPhase2Response {
	confirmed: true;
	deleted: true;
	row: Record<string, unknown>;
}

export type DeleteRowResponse = DeleteRowPhase1Response | DeleteRowPhase2Response;

/**
 * Delete a single row — two-phase.
 * Phase 1: confirmed=false → preview.
 * Phase 2: confirmed=true → executes.
 *
 * Pass cascade=true to delete referencing rows in child tables
 * (relies on ON DELETE CASCADE or explicit SQL CASCADE).
 */
export function deleteRow(
	connection_id: string,
	table_name: string,
	pk_value: string,
	confirmed: boolean,
	params: { schema_name?: string; pk_column?: string; cascade?: boolean } = {}
): Promise<DeleteRowResponse> {
	const { schema_name = 'public', pk_column = 'id', cascade = false } = params;
	const qs = new URLSearchParams({
		schema_name,
		pk_column,
		confirmed: String(confirmed),
		cascade: String(cascade),
	}).toString();

	return del<DeleteRowResponse>(
		`/api/v1/tables/${connection_id}/${table_name}/rows/${pk_value}?${qs}`
	);
}

// ─── Bulk delete (two-phase) ──────────────────────────────────────────────────

export interface BulkDeleteInput {
	pk_column: string;
	pk_values: unknown[];
	confirmed: boolean;
	/**
	 * When true, also deletes rows in child tables that reference these rows
	 * via ON DELETE CASCADE foreign keys.
	 */
	cascade?: boolean;
}

export interface BulkDeletePhase1Response {
	confirmed: false;
	would_delete: number;
	sample_pks: unknown[];
	message: string;
}

export interface BulkDeletePhase2Response {
	confirmed: true;
	deleted: number;
}

export type BulkDeleteResponse = BulkDeletePhase1Response | BulkDeletePhase2Response;

/** Bulk delete rows by primary key — two-phase. */
export function bulkDeleteRows(
	connection_id: string,
	table_name: string,
	input: BulkDeleteInput,
	schema_name = 'public'
): Promise<BulkDeleteResponse> {
	return post<BulkDeleteResponse>(
		`/api/v1/tables/${connection_id}/${table_name}/rows/bulk-delete?schema_name=${encodeURIComponent(schema_name)}`,
		input
	);
}

// ─── Bulk update (two-phase) ──────────────────────────────────────────────────

export interface BulkUpdateRow {
	[key: string]: unknown;
	__version__?: Record<string, unknown>;
}

export interface BulkUpdateInput {
	pk_column: string;
	rows: BulkUpdateRow[];
	confirmed: boolean;
}

export interface BulkUpdatePreviewItem {
	pk: unknown;
	status: 'would_update' | 'not_found' | 'locked' | 'stale';
	current: Record<string, unknown> | null;
	proposed: Record<string, unknown>;
	changes: Record<string, { from: unknown; to: unknown }>;
	lock_holder: unknown | null;
	stale_conflicts: unknown[];
}

export interface BulkUpdatePreviewSummary {
	would_update: number;
	not_found: number;
	locked: number;
	stale: number;
}

export interface BulkUpdatePhase1Response {
	confirmed: false;
	preview: BulkUpdatePreviewItem[];
	summary: BulkUpdatePreviewSummary;
}

export interface BulkUpdatePhase2Result {
	pk: unknown;
	status: 'updated' | string;
}

export interface BulkUpdatePhase2Response {
	updated: number;
	results: BulkUpdatePhase2Result[];
}

export type BulkUpdateResponse = BulkUpdatePhase1Response | BulkUpdatePhase2Response;

/** Bulk update rows — two-phase preview then confirm. */
export function bulkUpdateRows(
	connection_id: string,
	table_name: string,
	input: BulkUpdateInput,
	schema_name = 'public'
): Promise<BulkUpdateResponse> {
	return post<BulkUpdateResponse>(
		`/api/v1/tables/${connection_id}/${table_name}/rows/bulk-update?schema_name=${encodeURIComponent(schema_name)}`,
		input
	);
}

// ─── Undo ─────────────────────────────────────────────────────────────────────

export interface UndoRowResponse {
	undone: boolean;
	pk_column: string;
	pk_value: unknown;
	table: string;
	schema: string;
	restored_row: Record<string, unknown>;
}

/** Undo the most recent UPDATE for a row (single-level undo). */
export function undoRowUpdate(
	connection_id: string,
	table_name: string,
	pk_value: string,
	params: { schema_name?: string; pk_column?: string } = {}
): Promise<UndoRowResponse> {
	const { schema_name = 'public', pk_column = 'id' } = params;
	return post<UndoRowResponse>(
		`/api/v1/tables/${connection_id}/${table_name}/rows/${pk_value}/undo?schema_name=${encodeURIComponent(schema_name)}&pk_column=${encodeURIComponent(pk_column)}`
	);
}

// ─── PK detection ─────────────────────────────────────────────────────────────

export interface PkDetectResponse {
	pk_column: string;
	columns: string[];
}

/** Detect the primary key column for a table. */
export function detectPrimaryKey(
	connection_id: string,
	table_name: string,
	schema_name = 'public'
): Promise<PkDetectResponse> {
	return get<PkDetectResponse>(
		`/api/v1/tables/${connection_id}/${table_name}/pk`,
		{ schema_name }
	);
}

// ─── Row editing presence (collaborative locking) ─────────────────────────────

export interface LockHolder {
	user_id: string;
	user_email: string;
	claimed_at: string;
	ttl: number;
}

export interface ClaimLockResponse {
	conflict: boolean;
	holder: LockHolder;
	lock_key: string;
	ttl: number;
	redis_available: boolean;
}

/** Claim editing intent for a row before the user submits. */
export function claimRowLock(
	connection_id: string,
	table_name: string,
	pk_value: string,
	schema_name = 'public'
): Promise<ClaimLockResponse> {
	return post<ClaimLockResponse>(
		`/api/v1/tables/${connection_id}/${table_name}/rows/${pk_value}/lock?schema_name=${encodeURIComponent(schema_name)}`
	);
}

export interface RenewLockResponse {
	renewed: boolean;
}

/** Heartbeat — renew an existing lock claim (call every ~15s while editing). */
export function renewRowLock(
	connection_id: string,
	table_name: string,
	pk_value: string,
	schema_name = 'public'
): Promise<RenewLockResponse> {
	return put<RenewLockResponse>(
		`/api/v1/tables/${connection_id}/${table_name}/rows/${pk_value}/lock?schema_name=${encodeURIComponent(schema_name)}`
	);
}

export interface ReleaseLockResponse {
	released: boolean;
}

/** Release a row lock on submit or cancel. */
export function releaseRowLock(
	connection_id: string,
	table_name: string,
	pk_value: string,
	schema_name = 'public'
): Promise<ReleaseLockResponse> {
	return del<ReleaseLockResponse>(
		`/api/v1/tables/${connection_id}/${table_name}/rows/${pk_value}/lock?schema_name=${encodeURIComponent(schema_name)}`
	);
}

export interface ActiveLock {
	user_id: string;
	user_email: string;
	claimed_at: string;
	pk_value: unknown;
	ttl: number;
}

export interface ActiveLocksResponse {
	locks: ActiveLock[];
}

/** List all active row editing claims for a table. */
export function listRowLocks(
	connection_id: string,
	table_name: string,
	schema_name = 'public'
): Promise<ActiveLocksResponse> {
	return get<ActiveLocksResponse>(
		`/api/v1/tables/${connection_id}/${table_name}/locks`,
		{ schema_name }
	);
}

// ─── Import ───────────────────────────────────────────────────────────────────

export type ImportFormat = 'csv' | 'json' | 'ndjson' | 'excel';

export interface ColumnMapping {
	source_name: string;
	target_name: string;
	inferred_type: string;
	skip: boolean;
	sample_values?: unknown[];
	null_count?: number;
	non_null_count?: number;
	null_pct?: number;
}

export interface ParseImportInput {
	file: File;
	table_name: string;
	schema_name?: string;
	sheet_name?: string;
}

export interface ParseImportResponse {
	parse_session_id: string;
	filename: string;
	format: ImportFormat;
	total_rows: number;
	table_name: string;
	schema_name: string;
	table_exists: boolean;
	column_mappings: ColumnMapping[];
	sample_rows: Record<string, unknown>[];
	table_columns: { name: string; data_type: string }[];
	warnings: string[];
	session_expires_in_seconds: number;
}

/**
 * Phase 1: Parse an uploaded file and return a preview.
 */
export function parseImport(
	connection_id: string,
	input: ParseImportInput
): Promise<ParseImportResponse> {
	const fd = new FormData();
	fd.append('file', input.file);
	fd.append('table_name', input.table_name);
	if (input.schema_name) fd.append('schema_name', input.schema_name);
	if (input.sheet_name) fd.append('sheet_name', input.sheet_name);

	return postForm<ParseImportResponse>(`/api/v1/tables/${connection_id}/import/parse`, fd);
}

export type ImportConflictStrategy = 'skip' | 'overwrite' | 'error';

export interface ExecuteImportInput {
	table_name: string;
	schema_name?: string;
	column_mappings: Pick<ColumnMapping, 'source_name' | 'target_name' | 'inferred_type' | 'skip'>[];
	conflict_strategy: ImportConflictStrategy;
	pk_column?: string;
	create_table_if_missing?: boolean;
	parse_session_id: string;
}

export interface ImportResult {
	success: boolean;
	table_name: string;
	schema_name: string;
	table_created: boolean;
	total: number;
	inserted: number;
	updated: number;
	skipped: number;
	error_count: number;
	errors: unknown[];
	duration_ms: number;
	rows_per_second: number;
}

/** Phase 2: Execute a confirmed import using the parsed session ID. */
export function executeImport(
	connection_id: string,
	input: ExecuteImportInput
): Promise<ImportResult> {
	return post<ImportResult>(`/api/v1/tables/${connection_id}/import/execute`, input);
}

export interface ListSheetsInput {
	file: File;
}

export interface ListSheetsResponse {
	sheets: string[];
	default_sheet: string;
}

/** List all sheet names in an Excel file before import. */
export function listExcelSheets(
	connection_id: string,
	input: ListSheetsInput
): Promise<ListSheetsResponse> {
	const fd = new FormData();
	fd.append('file', input.file);
	return postForm<ListSheetsResponse>(`/api/v1/tables/${connection_id}/import/sheets`, fd);
}

// ─── Export ───────────────────────────────────────────────────────────────────

export function getTableCsvExportUrl(
	apiBaseUrl: string,
	connection_id: string,
	table_name: string,
	params: { schema_name?: string; limit?: number; token: string }
): string {
	const { schema_name = 'public', limit = 100000, token } = params;
	const qs = new URLSearchParams({ schema_name, limit: String(limit), token }).toString();
	return `${apiBaseUrl.replace(/\/$/, '')}/api/v1/tables/${connection_id}/${table_name}/export/csv?${qs}`;
}

export function getTableJsonExportUrl(
	apiBaseUrl: string,
	connection_id: string,
	table_name: string,
	params: { schema_name?: string; limit?: number; token: string }
): string {
	const { schema_name = 'public', limit = 100000, token } = params;
	const qs = new URLSearchParams({ schema_name, limit: String(limit), token }).toString();
	return `${apiBaseUrl.replace(/\/$/, '')}/api/v1/tables/${connection_id}/${table_name}/export/json?${qs}`;
}

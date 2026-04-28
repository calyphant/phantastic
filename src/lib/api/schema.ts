// src/lib/api/schema.ts
/**
 * Calyphant API — Schema (Introspection & Editor)
 *
 * Covers:
 *  - GET /api/v1/schema/:conn_id                  — full snapshot
 *  - GET /api/v1/schema/:conn_id/tables            — table list
 *  - GET /api/v1/schema/:conn_id/tables/:name      — single table
 *  - GET /api/v1/schema/:conn_id/enums             — enum list
 *  - GET /api/v1/schema/column-types               — static catalogue
 *  - GET /api/v1/schema/index-methods              — static catalogue
 *  - POST   /api/v1/schema/:conn_id/tables         — create table
 *  - PATCH  /api/v1/schema/:conn_id/tables/:name/rename
 *  - DELETE /api/v1/schema/:conn_id/tables/:name   — two-phase drop
 *  - POST   /api/v1/schema/:conn_id/columns
 *  - PATCH  /api/v1/schema/:conn_id/columns
 *  - DELETE /api/v1/schema/:conn_id/columns        — two-phase drop
 *  - POST/DELETE /api/v1/schema/:conn_id/indexes/:name
 *  - POST   /api/v1/schema/:conn_id/constraints/fk|check|unique
 *  - DELETE /api/v1/schema/:conn_id/constraints/:name
 *  - POST   /api/v1/schema/:conn_id/enums
 *  - POST/PATCH /api/v1/schema/:conn_id/enums/:name/values
 *  - DELETE /api/v1/schema/:conn_id/enums/:name
 *  - PUT    /api/v1/schema/:conn_id/tables/:name/comment
 *  - PUT    /api/v1/schema/:conn_id/tables/:name/columns/:col/comment
 */

import { get, post, patch, put, del } from './client.ts';

// ─── Shared sub-types ─────────────────────────────────────────────────────────

export interface ColumnInfo {
	name: string;
	data_type: string;
	nullable: boolean;
	default: string | null;
	is_primary_key: boolean;
	comment: string | null;
	is_array: boolean;
	element_type: string | null;
}

export interface ForeignKey {
	name: string;
	columns: string[];
	ref_table: string;
	ref_columns: string[];
	on_delete: string;
	on_update: string;
}

export interface IndexInfo {
	name: string;
	columns: string[];
	unique: boolean;
	method: string;
	predicate: string | null;
}

export interface ConstraintInfo {
	name: string;
	definition?: string;
}

export interface TableInfo {
	name: string;
	schema: string;
	kind: 'table' | 'view' | 'materialized_view';
	columns: ColumnInfo[];
	primary_key: string[];
	foreign_keys: ForeignKey[];
	indexes: IndexInfo[];
	unique_constraints: ConstraintInfo[];
	check_constraints: ConstraintInfo[];
	row_count_estimate: number;
	view_definition: string | null;
}

export interface EnumInfo {
	name: string;
	schema: string;
	values: string[];
}

export interface SchemaSnapshot {
	database: string;
	pg_version: string;
	schemas: string[];
	tables: TableInfo[];
	enums: EnumInfo[];
	sequences: unknown[];
	extensions: unknown[];
}

// ─── Two-phase DDL confirmation response ─────────────────────────────────────

export interface SqlPreviewResponse {
	sql: string[];
	dry_run: boolean;
	error: string | null;
	requires_confirmation: boolean;
	confirm_token: string | null;
	message: string | null;
	extensions_required?: string[];
}

// ─── Introspection ────────────────────────────────────────────────────────────

/** Full structural snapshot of the database schema. */
export function getSchemaSnapshot(
	connection_id: string,
	schema_name = 'public'
): Promise<SchemaSnapshot> {
	return get<SchemaSnapshot>(`/api/v1/schema/${connection_id}`, { schema_name });
}

export interface TableSummary {
	name: string;
	schema: string;
	kind: 'table' | 'view' | 'materialized_view';
	column_count: number;
	row_count_estimate: number;
}

export interface TableListResponse {
	tables: TableSummary[];
	total: number;
}

/** List all tables with summary info — faster than a full snapshot. */
export function listTables(
	connection_id: string,
	schema_name = 'public'
): Promise<TableListResponse> {
	return get<TableListResponse>(`/api/v1/schema/${connection_id}/tables`, { schema_name });
}

/** Get full introspection for a single table. */
export function getTable(
	connection_id: string,
	table_name: string,
	schema_name = 'public'
): Promise<TableInfo> {
	return get<TableInfo>(`/api/v1/schema/${connection_id}/tables/${table_name}`, { schema_name });
}

export interface EnumListResponse {
	enums: EnumInfo[];
	total: number;
}

/** List all enum types in the schema. */
export function listEnums(
	connection_id: string,
	schema_name = 'public'
): Promise<EnumListResponse> {
	return get<EnumListResponse>(`/api/v1/schema/${connection_id}/enums`, { schema_name });
}

// ─── Static catalogues ────────────────────────────────────────────────────────

export interface SmartDefault {
	label: string;
	value: string;
}

export interface ColumnType {
	type: string;
	name: string;
	requires_extension: string | null;
	smart_defaults: SmartDefault[];
	vector_dimension_presets?: Record<string, number>;
	vector_dimensions_min?: number;
	vector_dimensions_max?: number;
	note?: string;
}

export interface ColumnTypesResponse {
	column_types: ColumnType[];
}

/** Static catalogue of all supported PostgreSQL column types with smart default suggestions. */
export function getColumnTypes(): Promise<ColumnTypesResponse> {
	return get<ColumnTypesResponse>('/api/v1/schema/column-types');
}

export interface IndexMethod {
	method: string;
	requires_extension: string | null;
	description: string;
	with_options: string[];
}

export interface IndexMethodsResponse {
	index_methods: IndexMethod[];
}

/** Static catalogue of all supported index methods with extension requirements. */
export function getIndexMethods(): Promise<IndexMethodsResponse> {
	return get<IndexMethodsResponse>('/api/v1/schema/index-methods');
}

// ─── Table DDL ────────────────────────────────────────────────────────────────

export interface ColumnDefinition {
	name: string;
	data_type: string;
	nullable?: boolean;
	default?: string;
	primary_key?: boolean;
	vector_dimensions?: number;
}

export interface CreateTableInput {
	table_name: string;
	schema_name?: string;
	columns: ColumnDefinition[];
	if_not_exists?: boolean;
	composite_pk?: string[];
	dry_run?: boolean;
	confirm_token?: string | null;
}

/** Create a new table. */
export function createTable(
	connection_id: string,
	input: CreateTableInput
): Promise<SqlPreviewResponse> {
	return post<SqlPreviewResponse>(`/api/v1/schema/${connection_id}/tables`, input);
}

export interface RenameTableInput {
	new_name: string;
	schema_name?: string;
	dry_run?: boolean;
}

/** Rename a table. */
export function renameTable(
	connection_id: string,
	table_name: string,
	input: RenameTableInput
): Promise<SqlPreviewResponse> {
	return patch<SqlPreviewResponse>(
		`/api/v1/schema/${connection_id}/tables/${table_name}/rename`,
		input
	);
}

export interface DropTableParams {
	schema_name?: string;
	cascade?: boolean;
	dry_run?: boolean;
	confirmed?: boolean;
	confirm_token?: string;
}

/**
 * Drop a table — two-phase.
 *
 * Phase 1: call with confirmed=false → get confirm_token back.
 * Phase 2: call with confirmed=true + confirm_token → executes.
 */
export function dropTable(
	connection_id: string,
	table_name: string,
	params?: DropTableParams
): Promise<SqlPreviewResponse> {
	return dropTableWithParams(connection_id, table_name, params);
}

/**
 * Drop a table with full param control.
 * Uses GET-style query params on a DELETE request.
 */
export function dropTableWithParams(
	connection_id: string,
	table_name: string,
	params: DropTableParams = {}
): Promise<SqlPreviewResponse> {
	const {
		schema_name = 'public',
		cascade = false,
		dry_run = false,
		confirmed = false,
		confirm_token
	} = params;

	const url = new URL(`/api/v1/schema/${connection_id}/tables/${table_name}`, 'http://x');
	url.searchParams.set('schema_name', schema_name);
	url.searchParams.set('cascade', String(cascade));
	url.searchParams.set('dry_run', String(dry_run));
	url.searchParams.set('confirmed', String(confirmed));
	if (confirm_token) url.searchParams.set('confirm_token', confirm_token);

	// Re-use del() but build path with query string manually
	return del<SqlPreviewResponse>(
		`/api/v1/schema/${connection_id}/tables/${table_name}?${url.searchParams.toString()}`
	);
}

// ─── Column DDL ───────────────────────────────────────────────────────────────

export interface AddColumnInput {
	table_name: string;
	schema_name?: string;
	column: ColumnDefinition;
	dry_run?: boolean;
}

/** Add a column to an existing table. */
export function addColumn(
	connection_id: string,
	input: AddColumnInput
): Promise<SqlPreviewResponse> {
	return post<SqlPreviewResponse>(`/api/v1/schema/${connection_id}/columns`, input);
}

export interface AlterColumnInput {
	table_name: string;
	column_name: string;
	schema_name?: string;
	new_name?: string;
	new_type?: string;
	set_nullable?: boolean;
	set_default?: string;
	drop_default?: boolean;
	dry_run?: boolean;
}

/** Alter a column — rename, change type, set/drop default, set/drop NOT NULL. */
export function alterColumn(
	connection_id: string,
	input: AlterColumnInput
): Promise<SqlPreviewResponse> {
	return patch<SqlPreviewResponse>(`/api/v1/schema/${connection_id}/columns`, input);
}

export interface DropColumnInput {
	table_name: string;
	column_name: string;
	schema_name?: string;
	cascade?: boolean;
	dry_run?: boolean;
	confirmed?: boolean;
	confirm_token?: string | null;
}

/** Drop a column — two-phase confirmation (same token flow as DROP TABLE). */
export function dropColumn(
	connection_id: string,
	input: DropColumnInput
): Promise<SqlPreviewResponse> {
	return del<SqlPreviewResponse>(`/api/v1/schema/${connection_id}/columns`, input);
}

// ─── Index DDL ────────────────────────────────────────────────────────────────

export interface IndexDefinition {
	name: string;
	columns: string[];
	unique?: boolean;
	method?: string;
	predicate?: string | null;
	vector_m?: number;
	vector_ef_construction?: number;
}

export interface CreateIndexInput {
	table_name: string;
	schema_name?: string;
	index: IndexDefinition;
	dry_run?: boolean;
}

/** Create an index (supports btree, hnsw, ivfflat, etc.). */
export function createIndex(
	connection_id: string,
	input: CreateIndexInput
): Promise<SqlPreviewResponse> {
	return post<SqlPreviewResponse>(`/api/v1/schema/${connection_id}/indexes`, input);
}

export interface DropIndexInput {
	schema_name?: string;
	dry_run?: boolean;
	confirmed?: boolean;
	confirm_token?: string;
}

/** Drop an index — two-phase confirmation. */
export function dropIndex(
	connection_id: string,
	index_name: string,
	input: DropIndexInput = {}
): Promise<SqlPreviewResponse> {
	return del<SqlPreviewResponse>(`/api/v1/schema/${connection_id}/indexes/${index_name}`, input);
}

// ─── Constraints ──────────────────────────────────────────────────────────────

export type FKAction = 'NO ACTION' | 'RESTRICT' | 'CASCADE' | 'SET NULL' | 'SET DEFAULT';

export interface AddForeignKeyInput {
	table: string;
	name: string;
	columns: string[];
	ref_table: string;
	ref_columns: string[];
	on_delete?: FKAction;
	on_update?: FKAction;
	schema_name?: string;
	dry_run?: boolean;
}

/** Add a foreign key constraint. */
export function addForeignKey(
	connection_id: string,
	input: AddForeignKeyInput
): Promise<SqlPreviewResponse> {
	return post<SqlPreviewResponse>(`/api/v1/schema/${connection_id}/constraints/fk`, input);
}

export interface AddCheckConstraintInput {
	table: string;
	name: string;
	expression: string;
	schema_name?: string;
	dry_run?: boolean;
}

/** Add a check constraint. */
export function addCheckConstraint(
	connection_id: string,
	input: AddCheckConstraintInput
): Promise<SqlPreviewResponse> {
	return post<SqlPreviewResponse>(`/api/v1/schema/${connection_id}/constraints/check`, input);
}

export interface AddUniqueConstraintInput {
	table: string;
	name: string;
	columns: string[];
	schema_name?: string;
	dry_run?: boolean;
}

/** Add a unique constraint. */
export function addUniqueConstraint(
	connection_id: string,
	input: AddUniqueConstraintInput
): Promise<SqlPreviewResponse> {
	return post<SqlPreviewResponse>(`/api/v1/schema/${connection_id}/constraints/unique`, input);
}

export interface DropConstraintInput {
	table: string;
	schema_name?: string;
	cascade?: boolean;
	dry_run?: boolean;
	confirmed?: boolean;
	confirm_token?: string | null;
}

/** Drop a constraint — two-phase confirmation. */
export function dropConstraint(
	connection_id: string,
	constraint_name: string,
	input: DropConstraintInput
): Promise<SqlPreviewResponse> {
	return del<SqlPreviewResponse>(
		`/api/v1/schema/${connection_id}/constraints/${constraint_name}`,
		input
	);
}

// ─── Enum DDL ─────────────────────────────────────────────────────────────────

export interface CreateEnumInput {
	name: string;
	values: string[];
	schema_name?: string;
	dry_run?: boolean;
}

/** Create an enum type. */
export function createEnum(
	connection_id: string,
	input: CreateEnumInput
): Promise<SqlPreviewResponse> {
	return post<SqlPreviewResponse>(`/api/v1/schema/${connection_id}/enums`, input);
}

export interface AddEnumValueInput {
	value: string;
	after?: string;
	schema_name?: string;
	dry_run?: boolean;
}

/** Add a value to an existing enum. */
export function addEnumValue(
	connection_id: string,
	enum_name: string,
	input: AddEnumValueInput
): Promise<SqlPreviewResponse> {
	return post<SqlPreviewResponse>(
		`/api/v1/schema/${connection_id}/enums/${enum_name}/values`,
		input
	);
}

export interface RenameEnumValueInput {
	old_value: string;
	new_value: string;
	schema_name?: string;
	dry_run?: boolean;
}

/** Rename an enum value (PostgreSQL 10+). */
export function renameEnumValue(
	connection_id: string,
	enum_name: string,
	input: RenameEnumValueInput
): Promise<SqlPreviewResponse> {
	return patch<SqlPreviewResponse>(
		`/api/v1/schema/${connection_id}/enums/${enum_name}/values`,
		input
	);
}

export interface DropEnumInput {
	schema_name?: string;
	cascade?: boolean;
	dry_run?: boolean;
	confirmed?: boolean;
	confirm_token?: string | null;
}

/** Drop an enum type — two-phase confirmation. */
export function dropEnum(
	connection_id: string,
	enum_name: string,
	input: DropEnumInput
): Promise<SqlPreviewResponse> {
	return del<SqlPreviewResponse>(`/api/v1/schema/${connection_id}/enums/${enum_name}`, input);
}

// ─── Comments ─────────────────────────────────────────────────────────────────

export interface SetCommentInput {
	comment: string | null;
	schema_name?: string;
	dry_run?: boolean;
}

/** Set or clear a table comment. Pass comment: null to clear. */
export function setTableComment(
	connection_id: string,
	table_name: string,
	input: SetCommentInput
): Promise<SqlPreviewResponse> {
	return put<SqlPreviewResponse>(
		`/api/v1/schema/${connection_id}/tables/${table_name}/comment`,
		input
	);
}

/** Set or clear a column comment. Pass comment: null to clear. */
export function setColumnComment(
	connection_id: string,
	table_name: string,
	column_name: string,
	input: SetCommentInput
): Promise<SqlPreviewResponse> {
	return put<SqlPreviewResponse>(
		`/api/v1/schema/${connection_id}/tables/${table_name}/columns/${column_name}/comment`,
		input
	);
}

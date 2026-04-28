// src/lib/api/monitoring.ts
/**
 * Calyphant API — Monitoring
 *
 * All endpoints return a consistent shape with `restricted` and `restriction_message`
 * when the DB role lacks the required privileges.
 *
 * Covers:
 *  - GET /api/v1/monitoring/:conn_id/overview
 *  - GET /api/v1/monitoring/:conn_id/tables
 *  - GET /api/v1/monitoring/:conn_id/indexes
 *  - GET /api/v1/monitoring/:conn_id/queries
 *  - GET /api/v1/monitoring/:conn_id/locks
 *  - GET /api/v1/monitoring/:conn_id/connections
 *  - GET /api/v1/monitoring/:conn_id/cache
 *  - GET /api/v1/monitoring/:conn_id/bloat
 *  - POST /api/v1/monitoring/:conn_id/recommendations
 *  - POST /api/v1/monitoring/:conn_id/recommendations/apply
 */

import { get, post } from './client.ts';

// ─── Shared restriction wrapper ───────────────────────────────────────────────

export interface MonitoringResult<T> {
	data: T | null;
	restricted: boolean;
	restriction_message: string | null;
	required_role: string | null;
}

// ─── Overview ─────────────────────────────────────────────────────────────────

export interface MonitoringOverview {
	total_size: string;
	total_bytes: number;
	active_connections: number | null;
	max_connections: number | null;
	tables: number;
	indexes: number;
	cache_hit_ratio: number | null;
	database_name: string;
	pg_version: string;
	monitoring_available: boolean;
	restricted_features: string[];
	restriction_message?: string;
}

/** High-level database dashboard summary. */
export function getMonitoringOverview(connection_id: string): Promise<MonitoringOverview> {
	return get<MonitoringOverview>(`/api/v1/monitoring/${connection_id}/overview`);
}

// ─── Tables ───────────────────────────────────────────────────────────────────

export interface TableSizeStat {
	table_name: string;
	total_size: string;
	table_size: string;
	index_size: string;
	total_bytes: number;
	row_estimate: number;
	has_indexes: boolean;
	xid_age: number;
}

export interface TablesMonitoringResponse {
	tables: TableSizeStat[];
	restricted: boolean;
}

/** Table sizes and row estimates. */
export function getTableStats(
	connection_id: string,
	schema_name = 'public'
): Promise<TablesMonitoringResponse> {
	return get<TablesMonitoringResponse>(`/api/v1/monitoring/${connection_id}/tables`, {
		schema_name
	});
}

// ─── Indexes ──────────────────────────────────────────────────────────────────

export interface IndexStat {
	index_name: string;
	table_name: string;
	size: string;
	size_bytes: number;
	scans: number;
	tuples_read: number;
	tuples_fetched: number;
	is_unique: boolean;
	is_primary: boolean;
	is_unused: boolean;
}

export interface IndexStatsResponse {
	indexes: IndexStat[];
	restricted: boolean;
}

/** Index usage statistics. */
export function getIndexStats(
	connection_id: string,
	schema_name?: string
): Promise<IndexStatsResponse> {
	return get<IndexStatsResponse>(`/api/v1/monitoring/${connection_id}/indexes`, { schema_name });
}

// ─── Slow queries ─────────────────────────────────────────────────────────────

export interface SlowQuery {
	query: string;
	calls: number;
	avg_ms: number;
	total_ms: number;
	min_ms: number;
	max_ms: number;
	rows: number;
	cache_hit_pct: number;
}

export interface SlowQueriesResponse {
	queries: SlowQuery[];
	restricted: boolean;
}

export interface SlowQueriesParams {
	min_ms?: number;
	limit?: number;
	[key: string]: string | number | boolean | null | undefined;
}

/**
 * Slow queries from pg_stat_statements.
 * Returns restricted: true when pg_stat_statements is not installed.
 */
export function getSlowQueries(
	connection_id: string,
	params?: SlowQueriesParams
): Promise<SlowQueriesResponse> {
	return get<SlowQueriesResponse>(`/api/v1/monitoring/${connection_id}/queries`, params);
}

// ─── Locks ────────────────────────────────────────────────────────────────────

export interface LockInfo {
	pid: number;
	mode: string;
	granted: boolean;
	locktype: string;
	table_name: string | null;
	query: string;
	state: string;
	duration: string;
	wait_event_type: string | null;
	wait_event: string | null;
}

export interface LocksResponse {
	locks: LockInfo[];
	restricted: boolean;
}

/** Active locks and blocked queries. */
export function getActiveLocks(connection_id: string): Promise<LocksResponse> {
	return get<LocksResponse>(`/api/v1/monitoring/${connection_id}/locks`);
}

// ─── Connection pool stats ────────────────────────────────────────────────────

export interface ConnectionPoolStats {
	active: number;
	idle: number;
	idle_in_transaction: number;
	waiting_on_lock: number;
	total: number;
	max_connections: number;
}

/** Connection pool statistics. May return restricted shape. */
export function getConnectionPoolStats(
	connection_id: string
): Promise<ConnectionPoolStats | MonitoringResult<ConnectionPoolStats>> {
	return get<ConnectionPoolStats | MonitoringResult<ConnectionPoolStats>>(
		`/api/v1/monitoring/${connection_id}/connections`
	);
}

// ─── Cache ────────────────────────────────────────────────────────────────────

export interface CacheStats {
	heap_read: number;
	heap_hit: number;
	table_cache_hit_ratio: number;
	idx_read: number;
	idx_hit: number;
	index_cache_hit_ratio: number;
}

/** Buffer cache hit ratios. */
export function getCacheStats(connection_id: string): Promise<CacheStats> {
	return get<CacheStats>(`/api/v1/monitoring/${connection_id}/cache`);
}

// ─── Bloat ────────────────────────────────────────────────────────────────────

export interface BloatEntry {
	schemaname: string;
	tablename: string;
	real_size: string;
	bloat_size: string;
	bloat_ratio_pct: number;
}

export interface BloatResponse {
	bloat: BloatEntry[];
	restricted: boolean;
}

/** Table and index bloat estimates. */
export function getBloatStats(
	connection_id: string,
	schema_name?: string
): Promise<BloatResponse> {
	return get<BloatResponse>(`/api/v1/monitoring/${connection_id}/bloat`, { schema_name });
}

// ─── AI recommendations ───────────────────────────────────────────────────────

export type RecommendationImpact = 'high' | 'medium' | 'low';

export interface IndexRecommendation {
	title: string;
	reason: string;
	impact: RecommendationImpact;
	sql: string;
	table: string;
	affected_queries: string[];
}

export interface RecommendationsResponse {
	connection_id: string;
	schema: string;
	recommendation_count: number;
	recommendations: IndexRecommendation[];
	note: string;
}

export interface RecommendationsParams {
	schema_name?: string;
	min_ms?: number;
}

/** AI-powered index recommendations based on slow queries and schema analysis. */
export function getIndexRecommendations(
	connection_id: string,
	params?: RecommendationsParams
): Promise<RecommendationsResponse> {
	let url = `/api/v1/monitoring/${connection_id}/recommendations`;
	if (params) {
		const searchParams = new URLSearchParams();
		if (params.schema_name) searchParams.set('schema_name', params.schema_name);
		if (params.min_ms) searchParams.set('min_ms', String(params.min_ms));
		url += `?${searchParams.toString()}`;
	}
	return post<RecommendationsResponse>(url);
}

export function getIndexRecommendationsWithParams(
	connection_id: string,
	params: RecommendationsParams = {}
): Promise<RecommendationsResponse> {
	const { schema_name = 'public', min_ms = 100 } = params;
	return post<RecommendationsResponse>(
		`/api/v1/monitoring/${connection_id}/recommendations?schema_name=${encodeURIComponent(schema_name)}&min_ms=${min_ms}`
	);
}

// ─── Apply recommendation ─────────────────────────────────────────────────────

export interface ApplyRecommendationInput {
	sql: string;
	label: string;
	apply_immediately?: boolean;
}

export interface ApplyRecommendationResponse {
	migration_id: string;
	version: string;
	label: string;
	sql: string;
	syntax_valid: boolean;
	applied: boolean;
	apply_error: string | null;
	message: string;
}

/**
 * Apply an AI index recommendation by creating (and optionally executing) a migration.
 */
export function applyIndexRecommendation(
	connection_id: string,
	input: ApplyRecommendationInput
): Promise<ApplyRecommendationResponse> {
	return post<ApplyRecommendationResponse>(
		`/api/v1/monitoring/${connection_id}/recommendations/apply`,
		input
	);
}

// src/lib/api/ai.ts
/**
 * Calyphant API — AI Assistant
 *
 * Covers:
 *  - GET  /api/v1/ai/quota
 *  - POST /api/v1/ai/:conn_id/sql
 *  - POST /api/v1/ai/:conn_id/explain
 *  - POST /api/v1/ai/:conn_id/optimize
 */

import { get, post } from './client.ts';

export interface AiQuota {
	tier: string;
	daily_limit: number;
	used_today: number;
	remaining: number;
	unlimited: boolean;
	resets_at: string;
}

/** Get the current user's daily AI request quota status. */
export function getAiQuota(): Promise<AiQuota> {
	return get<AiQuota>('/api/v1/ai/quota');
}

export interface NlToSqlInput {
	natural_language: string;
	connection_id: string;
	schema_context?: string | null;
}

export interface NlToSqlResponse {
	sql: string;
	provider: string;
}

/**
 * Translate natural language to a SQL query.
 * Throws CalyphantError (429) when the daily quota is exceeded.
 */
export function naturalLanguageToSql(
	connection_id: string,
	input: NlToSqlInput
): Promise<NlToSqlResponse> {
	return post<NlToSqlResponse>(`/api/v1/ai/${connection_id}/sql`, input);
}

export interface ExplainSqlInput {
	sql: string;
}

export interface ExplainSqlResponse {
	explanation: string;
}

/** Explain a SQL query in plain English. */
export function explainSql(
	connection_id: string,
	input: ExplainSqlInput
): Promise<ExplainSqlResponse> {
	return post<ExplainSqlResponse>(`/api/v1/ai/${connection_id}/explain`, input);
}

export interface OptimizeSqlInput {
	sql: string;
	connection_id: string;
	schema_context?: string | null;
}

export interface OptimizeSqlSuggestions {
	indexes: string[];
	rewrites: string[];
	warnings: string[];
}

export interface OptimizeSqlResponse {
	suggestions: OptimizeSqlSuggestions;
	provider: string;
}

/** Suggest indexes and query rewrites for a SQL query. */
export function optimizeSql(
	connection_id: string,
	input: OptimizeSqlInput
): Promise<OptimizeSqlResponse> {
	return post<OptimizeSqlResponse>(`/api/v1/ai/${connection_id}/optimize`, input);
}

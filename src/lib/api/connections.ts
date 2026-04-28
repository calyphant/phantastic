// src/lib/api/connections.ts
/**
 * Calyphant API — Connections
 *
 * Covers:
 *  - POST /api/v1/connections/test
 *  - GET/POST /api/v1/connections
 *  - GET/PATCH/DELETE /api/v1/connections/:id
 *  - POST /api/v1/connections/:id/ping
 *  - POST /api/v1/connections/:id/refresh
 */

import { get, post, patch, del } from './client.ts';

// ─── Shared types ─────────────────────────────────────────────────────────────

export type CloudProvider =
	| 'neon'
	| 'supabase'
	| 'railway'
	| 'render'
	| 'aws_rds'
	| 'google_cloud_sql'
	| 'azure'
	| 'local'
	| 'unknown';

export type ConnectionStatus = 'active' | 'inactive' | 'error';

export interface ConnectionPrivileges {
	is_read_only: boolean;
	can_create_schema: boolean;
	can_manage_extensions: boolean;
	can_read_stats: boolean;
	current_role: string;
	missing_roles: string[];
	privilege_warnings: string[];
}

export interface ConnectionCapabilities {
	has_pgvector: boolean;
	has_postgis: boolean;
	has_pg_trgm: boolean;
	has_uuid_ossp: boolean;
	has_pg_stat_statements: boolean;
	extensions: unknown[];
	privileges: ConnectionPrivileges;
}

// ─── Test (ephemeral — nothing persisted) ────────────────────────────────────

export interface TestConnectionInput {
	url: string;
}

export interface TestConnectionResponse {
	success: boolean;
	host: string | null;
	port: number | null;
	database: string | null;
	pg_version: string | null;
	pg_version_num: number | null;
	cloud_provider: CloudProvider | null;
	capabilities: ConnectionCapabilities | null;
	was_sleeping: boolean;
	/** Populated when success is false — safe to show in the UI. */
	error: string | null;
}

/**
 * Test a PostgreSQL URL without persisting anything.
 * Always returns HTTP 200; check `success` field for the result.
 */
export function testConnection(input: TestConnectionInput): Promise<TestConnectionResponse> {
	return post<TestConnectionResponse>('/api/v1/connections/test', input);
}

// ─── Connections CRUD ─────────────────────────────────────────────────────────

export interface Connection {
	id: string;
	workspace_id: string;
	name: string;
	slug: string;
	host: string;
	port: number;
	database: string;
	pg_version: string;
	cloud_provider: CloudProvider;
	status: ConnectionStatus;
	last_connected_at: string | null;
	keep_alive_enabled: boolean;
	keep_alive_interval_seconds: number;
	capabilities: ConnectionCapabilities;
	created_at: string;
}

export interface CreateConnectionInput {
	url: string;
	name: string;
	keep_alive_enabled?: boolean;
	keep_alive_interval_seconds?: number;
}

/**
 * Test a URL and persist it as a named connection (201).
 * Throws CalyphantError (422) if the connection test fails or the URL is invalid.
 */
export function createConnection(input: CreateConnectionInput): Promise<Connection> {
	return post<Connection>('/api/v1/connections', input);
}

export interface ConnectionListResponse {
	items: Connection[];
	total: number;
	limit: number;
	offset: number;
}

export interface ListConnectionsParams {
	limit?: number;
	offset?: number;
	[key: string]: string | number | boolean | null | undefined;
}

/** List all active connections in the current workspace. */
export function listConnections(params?: ListConnectionsParams): Promise<ConnectionListResponse> {
	return get<ConnectionListResponse>('/api/v1/connections', params);
}

/** Get a single connection by ID. */
export function getConnection(connection_id: string): Promise<Connection> {
	return get<Connection>(`/api/v1/connections/${connection_id}`);
}

export interface UpdateConnectionInput {
	name?: string;
	keep_alive_enabled?: boolean;
	keep_alive_interval_seconds?: number;
}

/** Update connection name or keep-alive config. Does not change the DB URL. */
export function updateConnection(
	connection_id: string,
	input: UpdateConnectionInput
): Promise<Connection> {
	return patch<Connection>(`/api/v1/connections/${connection_id}`, input);
}

/** Soft-delete a connection (204). */
export function deleteConnection(connection_id: string): Promise<null> {
	return del<null>(`/api/v1/connections/${connection_id}`);
}

// ─── Actions ──────────────────────────────────────────────────────────────────

export interface PingResponse {
	success: boolean;
	message: string;
}

/** Manual keep-alive ping. Fires SELECT 1 and updates connection status. */
export function pingConnection(connection_id: string): Promise<PingResponse> {
	return post<PingResponse>(`/api/v1/connections/${connection_id}/ping`);
}

/**
 * Re-test the connection and update stored metadata
 * (version, capabilities, cloud provider).
 */
export function refreshConnection(connection_id: string): Promise<Connection> {
	return post<Connection>(`/api/v1/connections/${connection_id}/refresh`);
}

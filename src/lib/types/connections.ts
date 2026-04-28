// src/lib/types/connections.ts
// ── Connections ───────────────────────────────────────────────────────────────

export type CloudProvider =
  | "neon"
  | "supabase"
  | "railway"
  | "render"
  | "aws_rds"
  | "google_cloud_sql"
  | "azure"
  | "local"
  | "unknown";

export type ConnectionStatus = "active" | "sleeping" | "unreachable" | "degraded";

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
  extensions: string[];
  privileges: ConnectionPrivileges;
}

export interface ConnectionResponse {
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

export interface ConnectionsListResponse {
  items: ConnectionResponse[];
  total: number;
  limit: number;
  offset: number;
}

export interface ConnectionTestRequest {
  url: string;
}

/**
 * NOTE: `success: false` is NOT an HTTP error — the request succeeded.
 * Always check `success` and `error` fields explicitly.
 */
export interface ConnectionTestResponse {
  success: boolean;
  host: string;
  port: number;
  database: string;
  pg_version: string;
  pg_version_num: number;
  cloud_provider: CloudProvider;
  capabilities: ConnectionCapabilities;
  was_sleeping: boolean;
  error: string | null;
}

export interface CreateConnectionRequest {
  url: string;
  name: string;
  keep_alive_enabled: boolean;
  keep_alive_interval_seconds: number;
}

export interface UpdateConnectionRequest {
  name?: string;
  keep_alive_enabled?: boolean;
  keep_alive_interval_seconds?: number;
}

export interface ConnectionPingResponse {
  success: boolean;
  message: string;
}

/** Returns 202 immediately; fires ping in background via Redis cache */
export interface ConnectionHeartbeatResponse {
  status: "acknowledged";
}
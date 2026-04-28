export interface ConnectionCapabilities {
  has_pgvector?: boolean;
  has_postgis?: boolean;
  extensions?: string[];
  privileges?: {
    is_read_only?: boolean;
    can_create_schema?: boolean;
    can_manage_extensions?: boolean;
    can_read_stats?: boolean;
    current_role?: string;
    missing_roles?: string[];
    privilege_warnings?: string[];
  };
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
  cloud_provider: string;
  status: "active" | "sleeping" | "unreachable" | "degraded";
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

export interface ConnectionTestResponse {
  success: boolean;
  host: string;
  port: number;
  database: string;
  pg_version: string;
  cloud_provider: string;
  capabilities: ConnectionCapabilities;
  was_sleeping: boolean;
  error: string | null;
}

import type { ApiClient } from "../client";

export class MonitoringApi {
  constructor(private client: ApiClient) {}

  overview(connectionId: string, schema_name = "public") {
    return this.client.request<{
      total_size: string;
      total_bytes?: number;
      active_connections?: number;
      max_connections?: number;
      tables?: number;
      indexes?: number;
      cache_hit_ratio?: number;
      database_name?: string;
      pg_version?: string;
      monitoring_available: boolean;
      restricted_features?: string[];
      restriction_message?: string;
    }>(`/monitoring/${connectionId}/overview`, { query: { schema_name } });
  }

  tables(connectionId: string, schema_name = "public") {
    return this.client.request<{
      tables: Array<{
        table_name: string;
        total_size: string;
        table_size: string;
        index_size: string;
        total_bytes: number;
        row_estimate: number;
        has_indexes: boolean;
        xid_age: number;
      }>;
      restricted: boolean;
      restriction_message?: string;
    }>(`/monitoring/${connectionId}/tables`, { query: { schema_name } });
  }

  indexes(connectionId: string, schema_name = "public") {
    return this.client.request<{
      indexes: Array<{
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
      }>;
      restricted: boolean;
      restriction_message?: string;
    }>(`/monitoring/${connectionId}/indexes`, { query: { schema_name } });
  }

  queries(connectionId: string, query?: { min_ms?: number; limit?: number }) {
    return this.client.request<{
      queries: Array<{
        query: string;
        calls: number;
        avg_ms: number;
        total_ms: number;
        min_ms: number;
        max_ms: number;
        rows: number;
        cache_hit_pct: number;
      }>;
      restricted: boolean;
      restriction_message?: string;
    }>(`/monitoring/${connectionId}/queries`, { query });
  }

  locks(connectionId: string) {
    return this.client.request<{
      locks: Array<{
        pid: number;
        mode: string;
        granted: boolean;
        locktype: string;
        table_name: string | null;
        query: string | null;
        state: string | null;
        duration: string;
        wait_event_type: string | null;
        wait_event: string | null;
      }>;
      restricted?: boolean;
      restriction_message?: string;
    }>(`/monitoring/${connectionId}/locks`);
  }

  connections(connectionId: string) {
    return this.client.request<{
      active: number;
      idle: number;
      idle_in_transaction: number;
      waiting_on_lock: number;
      total: number;
      max_connections: number;
    }>(`/monitoring/${connectionId}/connections`);
  }

  cache(connectionId: string) {
    return this.client.request<{
      heap_read: number;
      heap_hit: number;
      table_cache_hit_ratio: number;
      idx_read: number;
      idx_hit: number;
      index_cache_hit_ratio: number;
    }>(`/monitoring/${connectionId}/cache`);
  }

  bloat(connectionId: string, schema_name = "public") {
    return this.client.request<{
      bloat: Array<{
        schemaname: string;
        tablename: string;
        real_size: string;
        bloat_size: string;
        bloat_ratio_pct: number;
      }>;
      restricted: boolean;
      restriction_message?: string;
    }>(`/monitoring/${connectionId}/bloat`, { query: { schema_name } });
  }

  recommendations(connectionId: string, query?: { schema_name?: string; min_ms?: number }) {
    return this.client.request<{
      connection_id: string;
      schema: string;
      recommendation_count: number;
      recommendations: Array<{
        title: string;
        reason: string;
        impact: "low" | "medium" | "high";
        sql: string;
        table: string;
        affected_queries: string[];
      }>;
      note: string;
    }>(`/monitoring/${connectionId}/recommendations`, {
      method: "POST",
      query,
    });
  }

  applyRecommendation(
    connectionId: string,
    body: { sql: string; label: string; apply_immediately?: boolean }
  ) {
    return this.client.request<{
      migration_id: string;
      version: string;
      label: string;
      sql: string;
      syntax_valid: boolean;
      applied: boolean;
      apply_error: string | null;
      message: string;
    }>(`/monitoring/${connectionId}/recommendations/apply`, {
      method: "POST",
      body,
    });
  }
}

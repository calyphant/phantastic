import type {
  ActionExecuteResponse,
  ActionPreviewResponse,
  ActiveLocksResponse,
  AppliedRecommendationResponse,
  BloatResponse,
  CacheStatsResponse,
  CheckpointResponse,
  ConnectionStatsResponse,
  HealthReport,
  HistoryResponse,
  IndexRecommendationsResponse,
  IndexStatsResponse,
  LongTxnResponse,
  MonitoringOverview,
  ReplicationResponse,
  SeqScanResponse,
  SlowQueriesResponse,
  TableSizesResponse,
  TempFileResponse,
  VacuumResponse,
  XidResponse,
} from "#lib/api/generated/types.gen.ts";
import { CONNECTION_ID, MIGRATION_ID } from "./backups.ts";

export { CONNECTION_ID, MIGRATION_ID };

export const monitoringOverviewResponse: MonitoringOverview = {
  database_name: "app_prod",
  pg_version: "16.4",
  total_size: "1.2 GB",
  total_bytes: 1_288_490_188,
  tables: 24,
  indexes: 48,
  active_connections: 12,
  total_connections: 18,
  max_connections: 100,
  cache_hit_ratio: 99.4,
  monitoring_available: true,
  restricted_features: [],
  restriction_message: null,
};

export const monitoringHealthReportResponse: HealthReport = {
  connection_id: CONNECTION_ID,
  collected_at: "2026-12-30T12:00:00+00:00",
  overall_status: "warning",
  score: 82,
  pg_version: "16.4",
  total_bytes: 1_288_490_188,
  partial: false,
  status_counts: { healthy: 8, warning: 1, critical: 0, unknown: 0 },
  category_scores: [
    { category: "Storage", score: 85, status: "warning", metric_count: 3 },
    { category: "Performance", score: 95, status: "healthy", metric_count: 4 },
  ],
  gauges: [
    {
      label: "Cache Hit Ratio",
      value: 97.5,
      unit: "%",
      display: "97.5%",
      status: "warning",
      threshold_warning: 99,
      threshold_critical: 95,
      range_min: 0,
      range_max: 100,
    },
  ],
  findings: [
    {
      metric: "cache_hit_ratio",
      title: "Cache hit ratio below 99%",
      detail: "Buffer cache hit ratio is 97.5%.",
      status: "warning",
      remediation: "Consider increasing shared_buffers.",
      sql_hint: null,
      actions: [
        {
          kind: "analyze_table",
          title: "Run ANALYZE on orders",
          sql_preview: 'ANALYZE "public"."orders";',
          risk: "low",
          reversible: true,
          rollback_sql: null,
          requires_confirm: false,
          automatable: true,
          restart_required: false,
        },
      ],
    },
  ],
  counters: null,
};

export const monitoringHistoryResponse: HistoryResponse = {
  connection_id: CONNECTION_ID,
  hours: 24,
  count: 2,
  truncated: false,
  snapshots: [
    {
      id: "snap-1",
      collected_at: "2026-12-30T11:45:00+00:00",
      score: 80,
      overall_status: "warning",
      finding_count: 2,
    },
    {
      id: "snap-2",
      collected_at: "2026-12-30T12:00:00+00:00",
      score: 82,
      overall_status: "warning",
      finding_count: 1,
    },
  ],
  trend: [
    { t: "2026-12-30T11:45:00+00:00", score: 80, status: "warning" },
    { t: "2026-12-30T12:00:00+00:00", score: 82, status: "warning" },
  ],
};

export const monitoringRecommendationsResponse: IndexRecommendationsResponse = {
  connection_id: CONNECTION_ID,
  schema: "public",
  recommendation_count: 1,
  note: "Generated from slow query patterns.",
  recommendations: [
    {
      table: "public.orders",
      title: "Index orders.customer_id",
      reason: "Sequential scans on orders filtered by customer_id",
      impact: "high",
      sql: 'CREATE INDEX CONCURRENTLY idx_orders_customer_id ON "public"."orders" ("customer_id");',
      affected_queries: ["SELECT * FROM orders WHERE customer_id = $1"],
    },
  ],
};

export const monitoringAppliedRecommendationResponse: AppliedRecommendationResponse = {
  migration_id: MIGRATION_ID,
  version: "20261230003",
  label: "Index orders.customer_id",
  sql: 'CREATE INDEX CONCURRENTLY idx_orders_customer_id ON "public"."orders" ("customer_id");',
  syntax_valid: true,
  applied: false,
  apply_error: null,
  error: null,
  message: "Saved as migration",
};

export const monitoringActionPreviewResponse: ActionPreviewResponse = {
  connection_id: CONNECTION_ID,
  metric: "cache_hit_ratio",
  actions: monitoringHealthReportResponse.findings[0]!.actions!,
};

export const monitoringActionExecuteResponse: ActionExecuteResponse = {
  connection_id: CONNECTION_ID,
  metric: "cache_hit_ratio",
  action_kind: "analyze_table",
  executed: true,
  idempotency_key: "exec-1",
  sql: 'ANALYZE "public"."orders";',
  result: "ANALYZE completed",
  verification: { stale_table_count: 0 },
};

export const monitoringTablesResponse: TableSizesResponse = {
  restricted: false,
  required_role: null,
  restriction_message: null,
  data: [],
};

export const monitoringIndexesResponse: IndexStatsResponse = {
  restricted: false,
  required_role: null,
  restriction_message: null,
  data: [],
};

export const monitoringQueriesResponse: SlowQueriesResponse = {
  restricted: true,
  required_role: "pg_monitor",
  restriction_message: "Enable pg_stat_statements to inspect query timings.",
  data: null,
};

export const monitoringLocksResponse: ActiveLocksResponse = {
  restricted: false,
  required_role: null,
  restriction_message: null,
  data: [],
};

export const monitoringConnectionsResponse: ConnectionStatsResponse = {
  restricted: false,
  required_role: null,
  restriction_message: null,
  data: {
    active: 8,
    idle: 10,
    idle_in_transaction: 0,
    max_connections: 100,
    sessions_total: 400,
    total: 18,
    waiting_on_lock: 0,
  },
};

export const monitoringCacheResponse: CacheStatsResponse = {
  restricted: false,
  required_role: null,
  restriction_message: null,
  data: {
    heap_hit: 99_000,
    heap_read: 600,
    idx_hit: 50_000,
    idx_read: 100,
    index_cache_hit_ratio: 99.8,
    table_cache_hit_ratio: 99.4,
  },
};

export const monitoringBloatResponse: BloatResponse = {
  restricted: false,
  required_role: null,
  restriction_message: null,
  data: [],
  toast: [],
};

export const monitoringVacuumResponse: VacuumResponse = {
  restricted: false,
  required_role: null,
  restriction_message: null,
  data: [],
};

export const monitoringReplicationResponse: ReplicationResponse = {
  restricted: false,
  required_role: null,
  restriction_message: null,
  data: [],
};

export const monitoringXidResponse: XidResponse = {
  restricted: false,
  required_role: null,
  restriction_message: null,
  data: {
    datname: "app_prod",
    xid_age: 120_000_000,
    xid_percent_used: 6,
    xids_remaining: 1_880_000_000,
    mxid_age: 5_000_000,
    mxid_percent_used: 0.25,
    mxid_tables: [],
  },
};

export const monitoringTransactionsResponse: LongTxnResponse = {
  restricted: false,
  required_role: null,
  restriction_message: null,
  data: [],
};

export const monitoringSeqScansResponse: SeqScanResponse = {
  restricted: false,
  required_role: null,
  restriction_message: null,
  data: [],
};

export const monitoringCheckpointsResponse: CheckpointResponse = {
  restricted: false,
  required_role: null,
  restriction_message: null,
  data: {
    buffers_backend: 10,
    buffers_checkpoint: 1000,
    buffers_clean: 100,
    checkpoint_sync_seconds: 0.2,
    checkpoint_write_seconds: 2.5,
    checkpoints_req: 1,
    checkpoints_timed: 24,
    requested_checkpoint_pct: 4,
  },
};

export const monitoringTempFilesResponse: TempFileResponse = {
  restricted: false,
  required_role: null,
  restriction_message: null,
  data: {
    blk_read_time: 10,
    blk_write_time: 4,
    conflicts: 0,
    deadlocks: 0,
    temp_bytes: 0,
    temp_files: 0,
    temp_size: "0 B",
    uptime_seconds: 86_400,
  },
};

import type { Client } from "./client";
import {
  activeLocksApiV1MonitoringConnectionIdLocksGet,
  applyRecommendationApiV1MonitoringConnectionIdRecommendationsApplyPost,
  bloatEstimatesApiV1MonitoringConnectionIdBloatGet,
  cacheStatsApiV1MonitoringConnectionIdCacheGet,
  checkpointStatsApiV1MonitoringConnectionIdCheckpointsGet,
  connectionStatsApiV1MonitoringConnectionIdConnectionsGet,
  executeFindingActionApiV1MonitoringConnectionIdFindingsMetricActionsExecutePost,
  getIndexRecommendationsApiV1MonitoringConnectionIdRecommendationsPost,
  healthReportApiV1MonitoringConnectionIdHealthReportGet,
  indexStatsApiV1MonitoringConnectionIdIndexesGet,
  longRunningTxnsApiV1MonitoringConnectionIdTransactionsGet,
  overviewApiV1MonitoringConnectionIdOverviewGet,
  previewFindingActionsApiV1MonitoringConnectionIdFindingsMetricActionsPreviewGet,
  replicationLagApiV1MonitoringConnectionIdReplicationGet,
  seqScanStatsApiV1MonitoringConnectionIdSeqScansGet,
  slowQueriesApiV1MonitoringConnectionIdQueriesGet,
  snapshotHistoryApiV1MonitoringConnectionIdHistoryGet,
  tableSizesApiV1MonitoringConnectionIdTablesGet,
  tempFileUsageApiV1MonitoringConnectionIdTempFilesGet,
  vacuumHealthApiV1MonitoringConnectionIdVacuumGet,
  xidWraparoundApiV1MonitoringConnectionIdXidGet,
} from "./generated/sdk.gen";
import type {
  ActionExecuteRequest,
  ActionExecuteResponse,
  ActionPreviewResponse,
  ActionRisk,
  ActionVerification,
  ActiveLockItem,
  ActiveLocksResponse,
  AppliedRecommendationResponse,
  ApplyRecommendationRequest,
  BloatItem,
  BloatResponse,
  CacheStats,
  CacheStatsResponse,
  CategoryScore,
  CheckpointResponse,
  CheckpointStats,
  ConnectionStats,
  ConnectionStatsResponse,
  DiagnosticFinding,
  GaugeMetric,
  HealthCounters,
  HealthReport,
  HistoryResponse,
  IndexRecommendation,
  IndexRecommendationsResponse,
  IndexStatItem,
  IndexStatsResponse,
  LongTxnItem,
  LongTxnResponse,
  MetricStatus,
  MonitoringErrorDetail,
  MonitoringErrorResponse,
  MonitoringOverview,
  MxidTableItem,
  RemediationAction,
  ReplicaItem,
  ReplicationResponse,
  SeqScanItem,
  SeqScanResponse,
  SlowQueriesResponse,
  SlowQueryItem,
  SnapshotSummary,
  TableSizeItem,
  TableSizesResponse,
  TempFileResponse,
  TempFileStats,
  ToastBloatItem,
  TrendPoint,
  VacuumItem,
  VacuumResponse,
  XidData,
  XidResponse,
} from "./generated/types.gen";

export type {
  ActionExecuteRequest,
  ActionExecuteResponse,
  ActionPreviewResponse,
  ActionRisk,
  ActionVerification,
  ActiveLockItem,
  ActiveLocksResponse,
  AppliedRecommendationResponse,
  ApplyRecommendationRequest,
  BloatItem,
  BloatResponse,
  CacheStats,
  CacheStatsResponse,
  CategoryScore,
  CheckpointResponse,
  CheckpointStats,
  ConnectionStats,
  ConnectionStatsResponse,
  DiagnosticFinding,
  GaugeMetric,
  HealthCounters,
  HealthReport,
  HistoryResponse,
  IndexRecommendation,
  IndexRecommendationsResponse,
  IndexStatItem,
  IndexStatsResponse,
  LongTxnItem,
  LongTxnResponse,
  MetricStatus,
  MonitoringErrorDetail,
  MonitoringErrorResponse,
  MonitoringOverview,
  MxidTableItem,
  RemediationAction,
  ReplicaItem,
  ReplicationResponse,
  SeqScanItem,
  SeqScanResponse,
  SlowQueriesResponse,
  SlowQueryItem,
  SnapshotSummary,
  TableSizeItem,
  TableSizesResponse,
  TempFileResponse,
  TempFileStats,
  ToastBloatItem,
  TrendPoint,
  VacuumItem,
  VacuumResponse,
  XidData,
  XidResponse,
};

// Database monitoring, health report, recommendations, finding actions, and 15 metric endpoints
// (monitoring.md). Every call takes a workspace-scoped client and AbortSignal.

export async function getMonitoringHealthReport(
  client: Client,
  connectionId: string,
  query?: { schema_name?: string },
  signal?: AbortSignal
): Promise<HealthReport> {
  const { data } = await healthReportApiV1MonitoringConnectionIdHealthReportGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query,
    signal,
  });
  return data;
}

export async function getMonitoringHistory(
  client: Client,
  connectionId: string,
  query?: { hours?: number },
  signal?: AbortSignal
): Promise<HistoryResponse> {
  const { data } = await snapshotHistoryApiV1MonitoringConnectionIdHistoryGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query,
    signal,
  });
  return data;
}

export async function getMonitoringRecommendations(
  client: Client,
  connectionId: string,
  query?: { schema_name?: string; min_ms?: number },
  signal?: AbortSignal
): Promise<IndexRecommendationsResponse> {
  const { data } = await getIndexRecommendationsApiV1MonitoringConnectionIdRecommendationsPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query,
    signal,
  });
  return data;
}

export async function applyMonitoringRecommendation(
  client: Client,
  connectionId: string,
  body: ApplyRecommendationRequest,
  signal?: AbortSignal
): Promise<AppliedRecommendationResponse> {
  const { data } = await applyRecommendationApiV1MonitoringConnectionIdRecommendationsApplyPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

export async function previewFindingActions(
  client: Client,
  connectionId: string,
  metric: string,
  query?: { schema_name?: string },
  signal?: AbortSignal
): Promise<ActionPreviewResponse> {
  const { data } =
    await previewFindingActionsApiV1MonitoringConnectionIdFindingsMetricActionsPreviewGet({
      client,
      throwOnError: true,
      path: { connection_id: connectionId, metric },
      query,
      signal,
    });
  return data;
}

export async function executeFindingAction(
  client: Client,
  connectionId: string,
  metric: string,
  body: ActionExecuteRequest,
  query?: { schema_name?: string },
  signal?: AbortSignal
): Promise<ActionExecuteResponse> {
  const { data } =
    await executeFindingActionApiV1MonitoringConnectionIdFindingsMetricActionsExecutePost({
      client,
      throwOnError: true,
      path: { connection_id: connectionId, metric },
      query,
      body,
      signal,
    });
  return data;
}

export async function getMonitoringOverview(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<MonitoringOverview> {
  const { data } = await overviewApiV1MonitoringConnectionIdOverviewGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

export async function getMonitoringTables(
  client: Client,
  connectionId: string,
  query?: { schema_name?: string },
  signal?: AbortSignal
): Promise<TableSizesResponse> {
  const { data } = await tableSizesApiV1MonitoringConnectionIdTablesGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query,
    signal,
  });
  return data;
}

export async function getMonitoringIndexes(
  client: Client,
  connectionId: string,
  query?: { schema_name?: string },
  signal?: AbortSignal
): Promise<IndexStatsResponse> {
  const { data } = await indexStatsApiV1MonitoringConnectionIdIndexesGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query,
    signal,
  });
  return data;
}

export async function getMonitoringQueries(
  client: Client,
  connectionId: string,
  query?: { min_ms?: number; limit?: number },
  signal?: AbortSignal
): Promise<SlowQueriesResponse> {
  const { data } = await slowQueriesApiV1MonitoringConnectionIdQueriesGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query,
    signal,
  });
  return data;
}

export async function getMonitoringLocks(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<ActiveLocksResponse> {
  const { data } = await activeLocksApiV1MonitoringConnectionIdLocksGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

export async function getMonitoringConnections(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<ConnectionStatsResponse> {
  const { data } = await connectionStatsApiV1MonitoringConnectionIdConnectionsGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

export async function getMonitoringCache(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<CacheStatsResponse> {
  const { data } = await cacheStatsApiV1MonitoringConnectionIdCacheGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

export async function getMonitoringBloat(
  client: Client,
  connectionId: string,
  query?: { schema_name?: string },
  signal?: AbortSignal
): Promise<BloatResponse> {
  const { data } = await bloatEstimatesApiV1MonitoringConnectionIdBloatGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query,
    signal,
  });
  return data;
}

export async function getMonitoringVacuum(
  client: Client,
  connectionId: string,
  query?: { schema_name?: string },
  signal?: AbortSignal
): Promise<VacuumResponse> {
  const { data } = await vacuumHealthApiV1MonitoringConnectionIdVacuumGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query,
    signal,
  });
  return data;
}

export async function getMonitoringReplication(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<ReplicationResponse> {
  const { data } = await replicationLagApiV1MonitoringConnectionIdReplicationGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

export async function getMonitoringXid(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<XidResponse> {
  const { data } = await xidWraparoundApiV1MonitoringConnectionIdXidGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

export async function getMonitoringTransactions(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<LongTxnResponse> {
  const { data } = await longRunningTxnsApiV1MonitoringConnectionIdTransactionsGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

export async function getMonitoringSeqScans(
  client: Client,
  connectionId: string,
  query?: { schema_name?: string },
  signal?: AbortSignal
): Promise<SeqScanResponse> {
  const { data } = await seqScanStatsApiV1MonitoringConnectionIdSeqScansGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query,
    signal,
  });
  return data;
}

export async function getMonitoringCheckpoints(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<CheckpointResponse> {
  const { data } = await checkpointStatsApiV1MonitoringConnectionIdCheckpointsGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

export async function getMonitoringTempFiles(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<TempFileResponse> {
  const { data } = await tempFileUsageApiV1MonitoringConnectionIdTempFilesGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

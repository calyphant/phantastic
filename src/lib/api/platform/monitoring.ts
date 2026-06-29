import type { ApiClient } from "../client";
import type {
  ApiResult,
  MonitoringApplyRecommendationRequest,
  MonitoringApplyRecommendationResponse,
  MonitoringBloatMetric,
  MonitoringCacheMetric,
  MonitoringCheckpointsMetric,
  MonitoringConnectionsMetric,
  MonitoringHealthReport,
  MonitoringHistory,
  MonitoringHistoryParams,
  MonitoringIndexMetric,
  MonitoringLockMetric,
  MonitoringOverview,
  MonitoringQueriesParams,
  MonitoringQueryMetric,
  MonitoringRecommendationParams,
  MonitoringRecommendationsResponse,
  MonitoringReplicationMetric,
  MonitoringRestrictedEnvelope,
  MonitoringSchemaParams,
  MonitoringSeqScanMetric,
  MonitoringTableMetric,
  MonitoringTempFilesMetric,
  MonitoringTransactionMetric,
  MonitoringVacuumMetric,
  MonitoringXidMetric,
} from "../types";

const MONITORING_BASE = "/monitoring";

export class MonitoringApi {
  constructor(private readonly client: ApiClient) {}

  getOverview(connectionId: string, token?: string | null, signal?: AbortSignal) {
    return this.get<MonitoringOverview>(connectionId, "/overview", token, signal);
  }

  listTables(
    connectionId: string,
    params: MonitoringSchemaParams = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.get<MonitoringRestrictedEnvelope<MonitoringTableMetric[]>>(
      connectionId,
      `/tables${query(params)}`,
      token,
      signal
    );
  }

  listIndexes(
    connectionId: string,
    params: MonitoringSchemaParams = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.get<MonitoringRestrictedEnvelope<MonitoringIndexMetric[]>>(
      connectionId,
      `/indexes${query(params)}`,
      token,
      signal
    );
  }

  listQueries(
    connectionId: string,
    params: MonitoringQueriesParams = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.get<MonitoringRestrictedEnvelope<MonitoringQueryMetric[]>>(
      connectionId,
      `/queries${query(params)}`,
      token,
      signal
    );
  }

  listLocks(connectionId: string, token?: string | null, signal?: AbortSignal) {
    return this.get<MonitoringRestrictedEnvelope<MonitoringLockMetric[]>>(
      connectionId,
      "/locks",
      token,
      signal
    );
  }

  getConnections(connectionId: string, token?: string | null, signal?: AbortSignal) {
    return this.get<MonitoringRestrictedEnvelope<MonitoringConnectionsMetric>>(
      connectionId,
      "/connections",
      token,
      signal
    );
  }

  getCache(connectionId: string, token?: string | null, signal?: AbortSignal) {
    return this.get<MonitoringRestrictedEnvelope<MonitoringCacheMetric>>(
      connectionId,
      "/cache",
      token,
      signal
    );
  }

  listBloat(
    connectionId: string,
    params: MonitoringSchemaParams = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.get<MonitoringRestrictedEnvelope<MonitoringBloatMetric[]>>(
      connectionId,
      `/bloat${query(params)}`,
      token,
      signal
    );
  }

  listReplication(connectionId: string, token?: string | null, signal?: AbortSignal) {
    return this.get<MonitoringRestrictedEnvelope<MonitoringReplicationMetric[]>>(
      connectionId,
      "/replication",
      token,
      signal
    );
  }

  getXid(connectionId: string, token?: string | null, signal?: AbortSignal) {
    return this.get<MonitoringRestrictedEnvelope<MonitoringXidMetric>>(connectionId, "/xid", token, signal);
  }

  listVacuum(
    connectionId: string,
    params: MonitoringSchemaParams = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.get<MonitoringRestrictedEnvelope<MonitoringVacuumMetric[]>>(
      connectionId,
      `/vacuum${query(params)}`,
      token,
      signal
    );
  }

  listTransactions(connectionId: string, token?: string | null, signal?: AbortSignal) {
    return this.get<MonitoringRestrictedEnvelope<MonitoringTransactionMetric[]>>(
      connectionId,
      "/transactions",
      token,
      signal
    );
  }

  listSeqScans(
    connectionId: string,
    params: MonitoringSchemaParams = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.get<MonitoringRestrictedEnvelope<MonitoringSeqScanMetric[]>>(
      connectionId,
      `/seq-scans${query(params)}`,
      token,
      signal
    );
  }

  getCheckpoints(connectionId: string, token?: string | null, signal?: AbortSignal) {
    return this.get<MonitoringRestrictedEnvelope<MonitoringCheckpointsMetric>>(
      connectionId,
      "/checkpoints",
      token,
      signal
    );
  }

  getTempFiles(connectionId: string, token?: string | null, signal?: AbortSignal) {
    return this.get<MonitoringRestrictedEnvelope<MonitoringTempFilesMetric>>(
      connectionId,
      "/temp-files",
      token,
      signal
    );
  }

  getHealthReport(
    connectionId: string,
    params: MonitoringSchemaParams = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.get<MonitoringHealthReport>(connectionId, `/health-report${query(params)}`, token, signal);
  }

  getHistory(
    connectionId: string,
    params: MonitoringHistoryParams = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.get<MonitoringHistory>(connectionId, `/history${query(params)}`, token, signal);
  }

  createRecommendations(
    connectionId: string,
    params: MonitoringRecommendationParams = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.post<MonitoringRecommendationsResponse>(
      connectionId,
      `/recommendations${query(params)}`,
      undefined,
      token,
      signal
    );
  }

  applyRecommendation(
    connectionId: string,
    body: MonitoringApplyRecommendationRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.post<MonitoringApplyRecommendationResponse>(
      connectionId,
      "/recommendations/apply",
      body,
      token,
      signal
    );
  }

  private get<T>(
    connectionId: string,
    path: string,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<T>> {
    return this.client.request<T>(`${MONITORING_BASE}/${encodeURIComponent(connectionId)}${path}`, {
      method: "GET",
      token,
      auth: token === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  private post<T>(
    connectionId: string,
    path: string,
    body: unknown,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<T>> {
    return this.client.request<T>(`${MONITORING_BASE}/${encodeURIComponent(connectionId)}${path}`, {
      method: "POST",
      body,
      token,
      auth: token === undefined,
      signal,
      expectedStatuses: [200],
    });
  }
}

function query(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params) as Array<[string, string | number | boolean | null | undefined]>) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const value = search.toString();
  return value ? `?${value}` : "";
}

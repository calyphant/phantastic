import { describe, expect, it } from "vitest";
import {
  applyMonitoringRecommendation,
  createApiClient,
  executeFindingAction,
  getMonitoringBloat,
  getMonitoringCache,
  getMonitoringCheckpoints,
  getMonitoringConnections,
  getMonitoringHealthReport,
  getMonitoringHistory,
  getMonitoringIndexes,
  getMonitoringLocks,
  getMonitoringOverview,
  getMonitoringQueries,
  getMonitoringRecommendations,
  getMonitoringReplication,
  getMonitoringSeqScans,
  getMonitoringTables,
  getMonitoringTempFiles,
  getMonitoringTransactions,
  getMonitoringVacuum,
  getMonitoringXid,
  previewFindingActions,
} from "#lib/api/index.ts";
import {
  CONNECTION_ID,
  monitoringActionExecuteResponse,
  monitoringActionPreviewResponse,
  monitoringAppliedRecommendationResponse,
  monitoringBloatResponse,
  monitoringCacheResponse,
  monitoringCheckpointsResponse,
  monitoringConnectionsResponse,
  monitoringHealthReportResponse,
  monitoringHistoryResponse,
  monitoringIndexesResponse,
  monitoringLocksResponse,
  monitoringOverviewResponse,
  monitoringQueriesResponse,
  monitoringRecommendationsResponse,
  monitoringReplicationResponse,
  monitoringSeqScansResponse,
  monitoringTablesResponse,
  monitoringTempFilesResponse,
  monitoringTransactionsResponse,
  monitoringVacuumResponse,
  monitoringXidResponse,
} from "#lib/testing/api/fixtures/monitoring.ts";
import { handle, op } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";

const client = createApiClient({ baseUrl: "http://api.test" });

describe("monitoring API wrappers", () => {
  it("calls health report, history, recommendations, finding actions, and all 15 metric endpoints", async () => {
    server.use(
      handle(
        op.healthReportApiV1MonitoringConnectionIdHealthReportGet,
        () => monitoringHealthReportResponse
      ),
      handle(
        op.snapshotHistoryApiV1MonitoringConnectionIdHistoryGet,
        () => monitoringHistoryResponse
      ),
      handle(
        op.getIndexRecommendationsApiV1MonitoringConnectionIdRecommendationsPost,
        () => monitoringRecommendationsResponse
      ),
      handle(
        op.applyRecommendationApiV1MonitoringConnectionIdRecommendationsApplyPost,
        () => monitoringAppliedRecommendationResponse
      ),
      handle(
        op.previewFindingActionsApiV1MonitoringConnectionIdFindingsMetricActionsPreviewGet,
        () => monitoringActionPreviewResponse
      ),
      handle(
        op.executeFindingActionApiV1MonitoringConnectionIdFindingsMetricActionsExecutePost,
        () => monitoringActionExecuteResponse
      ),
      handle(op.overviewApiV1MonitoringConnectionIdOverviewGet, () => monitoringOverviewResponse),
      handle(op.tableSizesApiV1MonitoringConnectionIdTablesGet, () => monitoringTablesResponse),
      handle(op.indexStatsApiV1MonitoringConnectionIdIndexesGet, () => monitoringIndexesResponse),
      handle(op.slowQueriesApiV1MonitoringConnectionIdQueriesGet, () => monitoringQueriesResponse),
      handle(op.activeLocksApiV1MonitoringConnectionIdLocksGet, () => monitoringLocksResponse),
      handle(
        op.connectionStatsApiV1MonitoringConnectionIdConnectionsGet,
        () => monitoringConnectionsResponse
      ),
      handle(op.cacheStatsApiV1MonitoringConnectionIdCacheGet, () => monitoringCacheResponse),
      handle(op.bloatEstimatesApiV1MonitoringConnectionIdBloatGet, () => monitoringBloatResponse),
      handle(op.vacuumHealthApiV1MonitoringConnectionIdVacuumGet, () => monitoringVacuumResponse),
      handle(
        op.replicationLagApiV1MonitoringConnectionIdReplicationGet,
        () => monitoringReplicationResponse
      ),
      handle(op.xidWraparoundApiV1MonitoringConnectionIdXidGet, () => monitoringXidResponse),
      handle(
        op.longRunningTxnsApiV1MonitoringConnectionIdTransactionsGet,
        () => monitoringTransactionsResponse
      ),
      handle(
        op.seqScanStatsApiV1MonitoringConnectionIdSeqScansGet,
        () => monitoringSeqScansResponse
      ),
      handle(
        op.checkpointStatsApiV1MonitoringConnectionIdCheckpointsGet,
        () => monitoringCheckpointsResponse
      ),
      handle(
        op.tempFileUsageApiV1MonitoringConnectionIdTempFilesGet,
        () => monitoringTempFilesResponse
      )
    );

    expect(
      (await getMonitoringHealthReport(client, CONNECTION_ID, { schema_name: "public" })).score
    ).toBe(82);
    expect((await getMonitoringHistory(client, CONNECTION_ID, { hours: 24 })).count).toBe(2);
    expect(
      (await getMonitoringRecommendations(client, CONNECTION_ID, { min_ms: 50 }))
        .recommendation_count
    ).toBe(1);
    expect(
      (
        await applyMonitoringRecommendation(client, CONNECTION_ID, {
          label: "Index orders.customer_id",
          sql: "CREATE INDEX CONCURRENTLY idx ON orders (customer_id);",
          apply_immediately: false,
        })
      ).syntax_valid
    ).toBe(true);
    expect(
      (await previewFindingActions(client, CONNECTION_ID, "cache_hit_ratio")).actions
    ).toHaveLength(1);
    expect(
      (
        await executeFindingAction(client, CONNECTION_ID, "cache_hit_ratio", {
          action_kind: "analyze_table",
          confirm: true,
          idempotency_key: "exec-1",
        })
      ).executed
    ).toBe(true);

    expect((await getMonitoringOverview(client, CONNECTION_ID)).database_name).toBe("app_prod");
    expect((await getMonitoringTables(client, CONNECTION_ID)).restricted).toBe(false);
    expect((await getMonitoringIndexes(client, CONNECTION_ID)).restricted).toBe(false);
    expect(
      (await getMonitoringQueries(client, CONNECTION_ID, { min_ms: 100, limit: 10 })).restricted
    ).toBe(true);
    expect((await getMonitoringLocks(client, CONNECTION_ID)).data).toEqual([]);
    expect((await getMonitoringConnections(client, CONNECTION_ID)).data?.total).toBe(18);
    expect((await getMonitoringCache(client, CONNECTION_ID)).data?.table_cache_hit_ratio).toBe(
      99.4
    );
    expect((await getMonitoringBloat(client, CONNECTION_ID)).toast).toEqual([]);
    expect((await getMonitoringVacuum(client, CONNECTION_ID)).data).toEqual([]);
    expect((await getMonitoringReplication(client, CONNECTION_ID)).data).toEqual([]);
    expect((await getMonitoringXid(client, CONNECTION_ID)).data?.xid_percent_used).toBe(6);
    expect((await getMonitoringTransactions(client, CONNECTION_ID)).data).toEqual([]);
    expect((await getMonitoringSeqScans(client, CONNECTION_ID)).data).toEqual([]);
    expect((await getMonitoringCheckpoints(client, CONNECTION_ID)).data?.checkpoints_timed).toBe(
      24
    );
    expect((await getMonitoringTempFiles(client, CONNECTION_ID)).data?.temp_files).toBe(0);
  });

  it("requires connectionId and metric path parameters", () => {
    const check = () => {
      // @ts-expect-error connectionId required
      void getMonitoringOverview(client);
      // @ts-expect-error metric required
      void previewFindingActions(client, CONNECTION_ID);
    };
    expect(typeof check).toBe("function");
  });
});

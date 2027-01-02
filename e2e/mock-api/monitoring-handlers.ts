import { http, HttpResponse, type HttpHandler } from "msw";
import type { ActionExecuteRequest, WorkspaceRole } from "#lib/api/index.ts";
import { ROLE_RANK } from "#lib/domain/access/actions.ts";
import { handle, op, type ResolverInfo } from "#lib/testing/api/handlers.ts";
import {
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
import { state } from "./state.ts";

interface Helpers {
  claimsOf(request: { headers: Headers }): { sub?: string; workspace_id?: string | null } | null;
  unauthorized(): Response;
}

const coded = (status: number, code: string, message = code, detail: unknown = { code, message }) =>
  HttpResponse.json({ code, error: message, detail, request_id: "mock" } as never, { status });

interface MonitoringMockFlags {
  requiredPlanForHealth: "business" | null;
  requiredPlanForTeamTabs: "team" | null;
  rateLimitRetryAfter: number | null;
}

let flags: MonitoringMockFlags = {
  requiredPlanForHealth: null,
  requiredPlanForTeamTabs: null,
  rateLimitRetryAfter: null,
};

export function resetMonitoringMock(): void {
  flags = {
    requiredPlanForHealth: null,
    requiredPlanForTeamTabs: null,
    rateLimitRetryAfter: null,
  };
}

export function monitoringHandlers({ claimsOf, unauthorized }: Helpers): HttpHandler[] {
  function requireConnection(info: ResolverInfo, minRole: WorkspaceRole) {
    const claims = claimsOf(info.request);
    if (!claims?.sub || !claims.workspace_id) return unauthorized();
    const ws = state.workspaces.get(claims.workspace_id);
    if (!ws || ROLE_RANK[ws.role] < ROLE_RANK[minRole]) {
      return coded(403, "INSUFFICIENT_ROLE", `${minRole} role required`);
    }
    const connectionId = String(info.params.connection_id ?? "");
    const conn = state.connections.find(
      (c) => c.id === connectionId && c.workspace_id === claims.workspace_id
    );
    if (!conn) return coded(404, "CONNECTION_NOT_FOUND", "Connection not found.");
    return { workspaceId: claims.workspace_id, connectionId };
  }

  function gateCheck(info: ResolverInfo, minPlan: "team" | "business"): Response | null {
    if (flags.rateLimitRetryAfter !== null) {
      const retry = flags.rateLimitRetryAfter;
      flags.rateLimitRetryAfter = null;
      return new Response(JSON.stringify({ code: "RATE_LIMIT_EXCEEDED", error: "Slow down" }), {
        status: 429,
        headers: { "content-type": "application/json", "retry-after": String(retry) },
      });
    }
    if (minPlan === "business" && flags.requiredPlanForHealth) {
      return coded(403, "ENTITLEMENT_EXCEEDED", "Business plan required.", {
        code: "ENTITLEMENT_EXCEEDED",
        required_plan: flags.requiredPlanForHealth,
      });
    }
    if (flags.requiredPlanForTeamTabs) {
      return coded(403, "ENTITLEMENT_EXCEEDED", "Team plan required.", {
        code: "ENTITLEMENT_EXCEEDED",
        required_plan: flags.requiredPlanForTeamTabs,
      });
    }
    void info;
    return null;
  }

  return [
    http.post("*/__mock/monitoring", async ({ request }) => {
      const patch = (await request.json()) as Partial<MonitoringMockFlags>;
      flags = { ...flags, ...patch };
      return new HttpResponse(null, { status: 204 });
    }),

    handle(op.healthReportApiV1MonitoringConnectionIdHealthReportGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "business");
      if (gated) return gated as never;
      return {
        ...structuredClone(monitoringHealthReportResponse),
        connection_id: ctx.connectionId,
      } as never;
    }),

    handle(op.snapshotHistoryApiV1MonitoringConnectionIdHistoryGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "business");
      if (gated) return gated as never;
      return {
        ...structuredClone(monitoringHistoryResponse),
        connection_id: ctx.connectionId,
      } as never;
    }),

    handle(op.getIndexRecommendationsApiV1MonitoringConnectionIdRecommendationsPost, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "business");
      if (gated) return gated as never;
      return {
        ...structuredClone(monitoringRecommendationsResponse),
        connection_id: ctx.connectionId,
      } as never;
    }),

    handle(op.applyRecommendationApiV1MonitoringConnectionIdRecommendationsApplyPost, (info) => {
      const ctx = requireConnection(info, "editor");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "business");
      if (gated) return gated as never;
      return structuredClone(monitoringAppliedRecommendationResponse) as never;
    }),

    handle(
      op.previewFindingActionsApiV1MonitoringConnectionIdFindingsMetricActionsPreviewGet,
      (info) => {
        const ctx = requireConnection(info, "viewer");
        if (ctx instanceof Response) return ctx as never;
        const gated = gateCheck(info, "business");
        if (gated) return gated as never;
        return {
          ...structuredClone(monitoringActionPreviewResponse),
          connection_id: ctx.connectionId,
          metric: String(info.params.metric ?? "cache_hit_ratio"),
        } as never;
      }
    ),

    handle(
      op.executeFindingActionApiV1MonitoringConnectionIdFindingsMetricActionsExecutePost,
      async (info) => {
        const ctx = requireConnection(info, "editor");
        if (ctx instanceof Response) return ctx as never;
        const gated = gateCheck(info, "business");
        if (gated) return gated as never;
        const body = (await info.request.json()) as ActionExecuteRequest;
        const actionDef = monitoringActionPreviewResponse.actions.find(
          (a) => a.kind === body.action_kind
        );
        const requiresConfirm = Boolean(
          actionDef &&
          (actionDef.requires_confirm ||
            actionDef.risk === "high" ||
            actionDef.risk === "medium" ||
            actionDef.restart_required)
        );
        if (requiresConfirm && body.confirm !== true) {
          return coded(
            409,
            "ACTION_CONFIRMATION_REQUIRED",
            "Confirmation required before executing this action."
          ) as never;
        }
        return {
          ...structuredClone(monitoringActionExecuteResponse),
          connection_id: ctx.connectionId,
          metric: String(info.params.metric ?? "cache_hit_ratio"),
          action_kind: body.action_kind,
        } as never;
      }
    ),

    handle(op.overviewApiV1MonitoringConnectionIdOverviewGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "team");
      if (gated) return gated as never;
      return structuredClone(monitoringOverviewResponse) as never;
    }),

    handle(op.tableSizesApiV1MonitoringConnectionIdTablesGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "team");
      if (gated) return gated as never;
      return structuredClone(monitoringTablesResponse) as never;
    }),

    handle(op.indexStatsApiV1MonitoringConnectionIdIndexesGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "team");
      if (gated) return gated as never;
      return structuredClone(monitoringIndexesResponse) as never;
    }),

    handle(op.slowQueriesApiV1MonitoringConnectionIdQueriesGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "team");
      if (gated) return gated as never;
      return structuredClone(monitoringQueriesResponse) as never;
    }),

    handle(op.activeLocksApiV1MonitoringConnectionIdLocksGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "team");
      if (gated) return gated as never;
      return structuredClone(monitoringLocksResponse) as never;
    }),

    handle(op.connectionStatsApiV1MonitoringConnectionIdConnectionsGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "team");
      if (gated) return gated as never;
      return structuredClone(monitoringConnectionsResponse) as never;
    }),

    handle(op.cacheStatsApiV1MonitoringConnectionIdCacheGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "team");
      if (gated) return gated as never;
      return structuredClone(monitoringCacheResponse) as never;
    }),

    handle(op.bloatEstimatesApiV1MonitoringConnectionIdBloatGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "team");
      if (gated) return gated as never;
      return structuredClone(monitoringBloatResponse) as never;
    }),

    handle(op.vacuumHealthApiV1MonitoringConnectionIdVacuumGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "team");
      if (gated) return gated as never;
      return structuredClone(monitoringVacuumResponse) as never;
    }),

    handle(op.replicationLagApiV1MonitoringConnectionIdReplicationGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "team");
      if (gated) return gated as never;
      return structuredClone(monitoringReplicationResponse) as never;
    }),

    handle(op.xidWraparoundApiV1MonitoringConnectionIdXidGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "team");
      if (gated) return gated as never;
      return structuredClone(monitoringXidResponse) as never;
    }),

    handle(op.longRunningTxnsApiV1MonitoringConnectionIdTransactionsGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "team");
      if (gated) return gated as never;
      return structuredClone(monitoringTransactionsResponse) as never;
    }),

    handle(op.seqScanStatsApiV1MonitoringConnectionIdSeqScansGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "team");
      if (gated) return gated as never;
      return structuredClone(monitoringSeqScansResponse) as never;
    }),

    handle(op.checkpointStatsApiV1MonitoringConnectionIdCheckpointsGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "team");
      if (gated) return gated as never;
      return structuredClone(monitoringCheckpointsResponse) as never;
    }),

    handle(op.tempFileUsageApiV1MonitoringConnectionIdTempFilesGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const gated = gateCheck(info, "team");
      if (gated) return gated as never;
      return structuredClone(monitoringTempFilesResponse) as never;
    }),
  ];
}

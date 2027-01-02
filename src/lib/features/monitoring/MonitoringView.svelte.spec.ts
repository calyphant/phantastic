import { HttpResponse } from "msw";
import { toast } from "svelte-sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import {
  CONNECTION_ID,
  monitoringActionExecuteResponse,
  monitoringActionPreviewResponse,
  monitoringAppliedRecommendationResponse,
  monitoringHealthReportResponse,
  monitoringHistoryResponse,
  monitoringOverviewResponse,
  monitoringRecommendationsResponse,
  monitoringXidResponse,
} from "#lib/testing/api/fixtures/monitoring.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import { m } from "#paraglide/messages.js";
import MonitoringFixture from "./monitoring.fixture.svelte";

vi.mock("$app/state", async () => ({
  page: (await import("#lib/testing/nav.svelte.ts")).nav.page,
}));
vi.mock("$app/navigation", async () => ({
  goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto,
}));

const WS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BASE_PATH = `/w/${WS}/c/${CONNECTION_ID}/monitoring`;

describe("MonitoringView", () => {
  beforeEach(() => {
    nav.reset(BASE_PATH);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders Business health score, findings, and executes a remediation action", async () => {
    worker.use(
      sessionFresh(),
      handle(
        op.healthReportApiV1MonitoringConnectionIdHealthReportGet,
        () => monitoringHealthReportResponse
      ),
      handle(
        op.snapshotHistoryApiV1MonitoringConnectionIdHistoryGet,
        () => monitoringHistoryResponse
      ),
      handle(
        op.previewFindingActionsApiV1MonitoringConnectionIdFindingsMetricActionsPreviewGet,
        () => monitoringActionPreviewResponse
      ),
      handle(
        op.executeFindingActionApiV1MonitoringConnectionIdFindingsMetricActionsExecutePost,
        () => monitoringActionExecuteResponse
      )
    );

    const screen = await render(MonitoringFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      role: "admin",
      guest: false,
      impersonating: false,
      initialOverview: monitoringOverviewResponse,
      initialHealth: monitoringHealthReportResponse,
      initialHistory: monitoringHistoryResponse,
      loadedAt: Date.now(),
    });

    await expect.element(screen.getByTestId("monitoring-score-card")).toHaveTextContent("82");
    await expect.element(screen.getByTestId("monitoring-severity-donut")).toBeVisible();
    await expect.element(screen.getByTestId("monitoring-history-chart")).toBeVisible();
    await expect.element(screen.getByTestId("monitoring-findings-card")).toBeVisible();

    await screen.getByTestId("finding-action-cache_hit_ratio-analyze_table").click();
    await expect.element(screen.getByTestId("finding-action-modal")).toBeVisible();
    await expect.element(screen.getByTestId("finding-action-execute-btn")).toBeEnabled();
    await screen.getByTestId("finding-action-execute-btn").click();
    await expect
      .element(screen.getByTestId("finding-action-result"))
      .toHaveTextContent("ANALYZE completed");
  });

  it("shows PlanUpgradeBanner when 403 ENTITLEMENT_EXCEEDED returns required_plan", async () => {
    worker.use(
      sessionFresh(),
      handle(
        op.healthReportApiV1MonitoringConnectionIdHealthReportGet,
        () =>
          HttpResponse.json(
            {
              code: "ENTITLEMENT_EXCEEDED",
              error: "Business plan required.",
              detail: { code: "ENTITLEMENT_EXCEEDED", required_plan: "business" },
            },
            { status: 403 }
          ) as never
      )
    );

    const screen = await render(MonitoringFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      role: "admin",
      guest: false,
      impersonating: false,
      initialOverview: null,
      initialHealth: null,
      initialHistory: null,
      loadedAt: Date.now(),
    });

    await expect.element(screen.getByTestId("monitoring-plan-gate")).toHaveTextContent("Business");
  });

  it("ticks down 429 Retry-After cooldown to 0 and re-enables Refresh", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    worker.use(
      sessionFresh(),
      handle(
        op.healthReportApiV1MonitoringConnectionIdHealthReportGet,
        () =>
          new Response(JSON.stringify({ code: "RATE_LIMIT_EXCEEDED", error: "Slow down" }), {
            status: 429,
            headers: { "content-type": "application/json", "retry-after": "3" },
          }) as never
      )
    );

    const screen = await render(MonitoringFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      role: "admin",
      guest: false,
      impersonating: false,
      initialOverview: null,
      initialHealth: null,
      initialHistory: null,
      loadedAt: Date.now(),
    });

    const refreshBtn = screen.getByTestId("monitoring-refresh-btn");
    await expect.element(refreshBtn).toBeDisabled();
    await expect.element(refreshBtn).toHaveTextContent(m.monitoring_cooldown({ seconds: 3 }));

    await vi.advanceTimersByTimeAsync(1000);
    await expect.element(refreshBtn).toHaveTextContent(m.monitoring_cooldown({ seconds: 2 }));

    await vi.advanceTimersByTimeAsync(1000);
    await expect.element(refreshBtn).toHaveTextContent(m.monitoring_cooldown({ seconds: 1 }));

    await vi.advanceTimersByTimeAsync(1000);
    await expect.element(refreshBtn).toBeEnabled();
    await expect.element(refreshBtn).toHaveTextContent(m.monitoring_refresh());

    const consoleOutput = [...warnSpy.mock.calls, ...errorSpy.mock.calls].flat().join(" ");
    expect(consoleOutput).not.toContain("state_unsafe_mutation");
  });

  it("renders xid-critical-alert when xid_percent_used is 85", async () => {
    nav.reset(`${BASE_PATH}?tab=xid`);
    worker.use(
      sessionFresh(),
      handle(op.xidWraparoundApiV1MonitoringConnectionIdXidGet, () => ({
        ...monitoringXidResponse,
        data: {
          ...monitoringXidResponse.data!,
          xid_percent_used: 85,
          mxid_tables: [{ schemaname: "public", tablename: "orders", mxid_age: 420_000 }],
        },
      }))
    );

    const screen = await render(MonitoringFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      role: "admin",
      guest: false,
      impersonating: false,
      initialOverview: monitoringOverviewResponse,
      initialHealth: monitoringHealthReportResponse,
      initialHistory: monitoringHistoryResponse,
      loadedAt: Date.now(),
    });

    await expect
      .element(screen.getByTestId("xid-critical-alert"))
      .toHaveTextContent(m.monitoring_xid_critical({ pct: 85 }));
    await expect.element(screen.getByTestId("xid-mxid-tables")).toHaveTextContent("orders");
  });

  it("renders history error state with retry action", async () => {
    let attempts = 0;
    worker.use(
      sessionFresh(),
      handle(
        op.healthReportApiV1MonitoringConnectionIdHealthReportGet,
        () => monitoringHealthReportResponse
      ),
      handle(op.snapshotHistoryApiV1MonitoringConnectionIdHistoryGet, () => {
        attempts += 1;
        if (attempts === 1) {
          return HttpResponse.json(
            { code: "HTTP_ERROR", error: "History unavailable." },
            { status: 503 }
          ) as never;
        }
        return monitoringHistoryResponse;
      })
    );

    const screen = await render(MonitoringFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      role: "admin",
      guest: false,
      impersonating: false,
      initialOverview: monitoringOverviewResponse,
      initialHealth: monitoringHealthReportResponse,
      initialHistory: null,
      loadedAt: Date.now(),
    });

    const historyErr = screen.getByTestId("monitoring-history-error");
    await expect.element(historyErr).toBeVisible();
    await historyErr.getByRole("button", { name: m.state_retry() }).click();
    await expect.element(screen.getByTestId("monitoring-history-chart")).toBeVisible();
    expect(attempts).toBe(2);
  });

  it("does not show success toast when recommendation apply returns syntax_valid false", async () => {
    const successSpy = vi.spyOn(toast, "success");
    const errorSpy = vi.spyOn(toast, "error");

    worker.use(
      sessionFresh(),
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
      handle(op.applyRecommendationApiV1MonitoringConnectionIdRecommendationsApplyPost, () => ({
        ...monitoringAppliedRecommendationResponse,
        syntax_valid: false,
        error: "Syntax error near CONCURRENTLY",
        message: null,
      }))
    );

    const screen = await render(MonitoringFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      role: "admin",
      guest: false,
      impersonating: false,
      initialOverview: monitoringOverviewResponse,
      initialHealth: monitoringHealthReportResponse,
      initialHistory: monitoringHistoryResponse,
      loadedAt: Date.now(),
    });

    await screen.getByTestId("analyze-workload-btn").click();
    await expect.element(screen.getByTestId("apply-recommendation-btn")).toBeVisible();
    await screen.getByTestId("apply-recommendation-btn").click();

    await vi.waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith("Syntax error near CONCURRENTLY");
    });
    expect(successSpy).not.toHaveBeenCalled();
  });

  it("disables Execute when preview fails or omits the action", async () => {
    let omitAction = false;
    let previewRequests = 0;
    worker.use(
      sessionFresh(),
      handle(
        op.healthReportApiV1MonitoringConnectionIdHealthReportGet,
        () => monitoringHealthReportResponse
      ),
      handle(
        op.snapshotHistoryApiV1MonitoringConnectionIdHistoryGet,
        () => monitoringHistoryResponse
      ),
      handle(
        op.previewFindingActionsApiV1MonitoringConnectionIdFindingsMetricActionsPreviewGet,
        () => {
          previewRequests += 1;
          if (omitAction) {
            return { ...monitoringActionPreviewResponse, actions: [] };
          }
          return HttpResponse.json(
            { code: "ACTION_EXECUTION_FAILED", error: "Preview failed." },
            { status: 500 }
          ) as never;
        }
      )
    );

    const screen = await render(MonitoringFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      role: "admin",
      guest: false,
      impersonating: false,
      initialOverview: monitoringOverviewResponse,
      initialHealth: monitoringHealthReportResponse,
      initialHistory: monitoringHistoryResponse,
      loadedAt: Date.now(),
    });

    await screen.getByTestId("finding-action-cache_hit_ratio-analyze_table").click();
    await expect.element(screen.getByTestId("finding-action-preview-unavailable")).toBeVisible();
    await expect.element(screen.getByTestId("finding-action-execute-btn")).toBeDisabled();

    omitAction = true;
    await screen.getByTestId("finding-action-preview-retry-btn").click();
    await vi.waitFor(() => {
      expect(previewRequests).toBe(2);
    });
    await expect.element(screen.getByTestId("finding-action-preview-unavailable")).toBeVisible();
    await expect.element(screen.getByTestId("finding-action-execute-btn")).toBeDisabled();
  });

  it("locks close with a status notice while executing and handles executed false", async () => {
    const successSpy = vi.spyOn(toast, "success");
    const infoSpy = vi.spyOn(toast, "info");
    let resolveExecute!: () => void;
    const executeGate = new Promise<void>((resolve) => {
      resolveExecute = resolve;
    });

    worker.use(
      sessionFresh(),
      handle(
        op.healthReportApiV1MonitoringConnectionIdHealthReportGet,
        () => monitoringHealthReportResponse
      ),
      handle(
        op.snapshotHistoryApiV1MonitoringConnectionIdHistoryGet,
        () => monitoringHistoryResponse
      ),
      handle(
        op.previewFindingActionsApiV1MonitoringConnectionIdFindingsMetricActionsPreviewGet,
        () => monitoringActionPreviewResponse
      ),
      handle(
        op.executeFindingActionApiV1MonitoringConnectionIdFindingsMetricActionsExecutePost,
        async () => {
          await executeGate;
          return {
            ...monitoringActionExecuteResponse,
            executed: false,
            result: null,
            verification: { stale_table_count: null, open_txn_count: 2 },
          };
        }
      )
    );

    const screen = await render(MonitoringFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      role: "admin",
      guest: false,
      impersonating: false,
      initialOverview: monitoringOverviewResponse,
      initialHealth: monitoringHealthReportResponse,
      initialHistory: monitoringHistoryResponse,
      loadedAt: Date.now(),
    });

    await screen.getByTestId("finding-action-cache_hit_ratio-analyze_table").click();
    await expect.element(screen.getByTestId("finding-action-execute-btn")).toBeEnabled();
    await screen.getByTestId("finding-action-execute-btn").click();

    await expect
      .element(screen.getByTestId("finding-action-executing-notice"))
      .toHaveTextContent(m.confirm_cannot_stop());
    expect(document.querySelector('[data-slot="dialog-close"]')).toBeNull();
    await expect.element(screen.getByRole("button", { name: m.confirm_cancel() })).toBeDisabled();

    resolveExecute();

    const resultEl = screen.getByTestId("finding-action-result");
    await expect.element(resultEl).toHaveTextContent(m.monitoring_action_unexecuted());
    await expect.element(resultEl).toHaveTextContent('"open_txn_count":2');
    await expect.element(resultEl).not.toHaveTextContent("stale_table_count");
    expect(successSpy).not.toHaveBeenCalled();
    expect(infoSpy).toHaveBeenCalledWith(m.monitoring_action_unexecuted());
  });
});

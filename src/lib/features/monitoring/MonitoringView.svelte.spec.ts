import { HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import {
  CONNECTION_ID,
  monitoringActionExecuteResponse,
  monitoringActionPreviewResponse,
  monitoringHealthReportResponse,
  monitoringHistoryResponse,
  monitoringOverviewResponse,
} from "#lib/testing/api/fixtures/monitoring.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import MonitoringFixture from "./monitoring.fixture.svelte";

const WS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("MonitoringView", () => {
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
});

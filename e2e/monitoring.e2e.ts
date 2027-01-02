import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean, expectNoSidewaysScroll } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const MONITORING_PATH = `/w/${WS}/c/${CONN}/monitoring`;
const MOCK = "http://localhost:4174";

test.beforeEach(async ({ request }) => resetMock(request));

test("displays health report, executes finding action, inspects restricted queries tab, and passes axe", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(MONITORING_PATH);

  await expect(page.getByTestId("monitoring-score-card")).toContainText("82");
  await expect(page.getByTestId("monitoring-findings-card")).toBeVisible();

  await page.getByTestId("finding-action-cache_hit_ratio-analyze_table").click();
  await expect(page.getByTestId("finding-action-modal")).toBeVisible();
  await page.getByTestId("finding-action-execute-btn").click();
  await expect(page.getByTestId("finding-action-result")).toContainText("ANALYZE completed");
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.getByTestId("monitoring-tab-queries").click();
  await expect(page.getByTestId("monitoring-restricted-notice")).toBeVisible();
  await expect(page.getByTestId("monitoring-extensions-link")).toBeVisible();

  await page.getByTestId("monitoring-tab-connections").click();
  await expect(page.getByTestId("monitoring-panel-connections")).toBeVisible();

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 900, height: 900 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await expectNoSidewaysScroll(page);
    await expectAxeClean(page);
  }
});

test("renders Business upgrade gate on 403 ENTITLEMENT_EXCEEDED required_plan", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await request.post(`${MOCK}/__mock/monitoring`, {
    data: { requiredPlanForHealth: "business" },
  });
  await page.goto(MONITORING_PATH);
  await expect(page.getByTestId("monitoring-plan-gate")).toContainText("Business");
});

import type { APIRequestContext } from "@playwright/test";
import type { ConnectionResponse } from "#lib/api/index.ts";
import {
  baselineRequiredConnection,
  readOnlyConnection,
  readWriteConnection,
  unverifiedConnection,
} from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean, expectNoSidewaysScroll, WIDTHS } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// The connection overview (task 30): a ready connection, a read-only one, a sleeping one woken,
// a new one turning ready through the fallback poll, a failed baseline retried by an admin and
// not offered to an editor, and a guest with no Wake up, Refresh or Retry.

const MOCK = "http://localhost:4174";
const SHOTS = process.env.BOARD_SHOTS;
const WS = workspaces.owner.id;
const overview = (c: { id: string; workspace_id?: string }, ws = c.workspace_id ?? WS) =>
  `/w/${ws}/c/${c.id}`;

const patch = (request: APIRequestContext, id: string, data: object) =>
  request.post(`${MOCK}/__mock/connections/${id}/patch`, { data });

/** A connection whose baseline failed, in the given workspace. */
const failed = (workspaceId: string, id: string): Partial<ConnectionResponse> => ({
  id,
  workspace_id: workspaceId,
  name: "Analytics",
  slug: "analytics",
  host: "db.broken.example.com",
  status: "degraded",
  lifecycle_state: "baseline_required",
  baseline_state: {
    is_ready: false,
    lifecycle_state: "baseline_required",
    last_attempt_status: "failed",
    last_error: "Schema introspection timed out after 20 seconds.",
    last_error_code: "INTROSPECTION_TIMEOUT",
    retry_available: true,
  },
});

test.beforeEach(async ({ request }) => resetMock(request));

test.use({ deviceScaleFactor: SHOTS ? 2 : 1 });

test("a ready connection shows its status, privileges, TLS and extensions", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(overview(readWriteConnection));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Production");
  // No drift and no lease held: neither banner shows (task 81, D8, D22).
  await expect(page.getByTestId("drift-banner")).toHaveCount(0);
  await expect(page.getByTestId("lease-banner")).toHaveCount(0);
  await expect(page.getByTestId("status-card")).toContainText("Active");
  await expect(page.getByTestId("status-card")).toContainText("Ready");
  await expect(page.getByTestId("pg-version")).toHaveText("17.2");
  await expect(page.getByTestId("priv-write")).toHaveText("Yes");
  await expect(page.getByTestId("priv-ddl")).toHaveText("Yes");
  await expect(page.getByTestId("tls-card").getByTestId("tls-mode")).toContainText("verify-full");
  await expect(page.getByTestId("baseline-panel")).toHaveCount(0);
  await expect(page.getByTestId("wake-up")).toHaveCount(0);
  await page.getByTestId("refresh").click();
  await expect(page.getByTestId("refresh-result")).toHaveText(
    "Version and capabilities are up to date."
  );
  await expect(page.getByTestId("pg-version")).toHaveText("17.3");
  await expect(page.getByTestId("connectivity-error")).toHaveCount(0);
});

test("detected drift shows the drift banner with Adopt (task 81, D22)", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const set = await request.post(`${MOCK}/__mock/migrations/drift`, {
    data: { connection_id: readWriteConnection.id, drift: "detected" },
  });
  expect(set.status()).toBe(204);
  await page.goto(overview(readWriteConnection));
  const banner = page.getByTestId("drift-banner");
  await expect(banner).toHaveAttribute("data-state", "detected");
  await expect(banner).toContainText("Changes were made outside Calyphant.");
  await expect(banner.getByTestId("drift-adopt")).toBeVisible();
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/65-overview-drift.png` });
});

test("a held lease shows the lease banner (task 81, D8)", async ({ page, request, signedIn }) => {
  void signedIn;
  const held = await request.post(`${MOCK}/__mock/migrations/lease`, {
    data: { held: true },
  });
  expect(held.status()).toBe(204);
  await page.goto(overview(readWriteConnection));
  const banner = page.getByTestId("lease-banner");
  await expect(banner).toContainText("A migration is being applied");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/66-overview-lease.png` });
});

test("the overview with both banners at 390 px", async ({ page, request, signedIn }) => {
  void signedIn;
  await request.post(`${MOCK}/__mock/migrations/drift`, {
    data: { connection_id: readWriteConnection.id, drift: "detected" },
  });
  await request.post(`${MOCK}/__mock/migrations/lease`, { data: { held: true } });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(overview(readWriteConnection));
  await expect(page.getByTestId("lease-banner")).toBeVisible();
  await expect(page.getByTestId("drift-banner")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/67-overview-banners-mobile.png` });
});

test("a read-only connection says so, and a null TLS mode is Unknown", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await patch(request, readOnlyConnection.id, { ssl_mode: null });
  await page.goto(overview(readOnlyConnection));
  await expect(page.getByTestId("priv-write")).toHaveText("No");
  await expect(page.getByTestId("priv-ddl")).toHaveText("No");
  await expect(page.getByTestId("privileges-card")).toContainText("read-only standby");
  await expect(page.getByTestId("tls-card").getByTestId("tls-mode")).toContainText("Unknown");
});

test("unverified access reads Unknown, not read-only, and says the check repeats", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const caps = unverifiedConnection.capabilities!;
  await patch(request, readWriteConnection.id, {
    capabilities: { ...caps, privileges: { ...caps.privileges, can_manage_extensions: null } },
  });
  await page.goto(overview(readWriteConnection));
  await expect(page.getByTestId("priv-write")).toHaveText("Unknown");
  await expect(page.getByTestId("priv-ddl")).toHaveText("Unknown");
  await expect(page.getByTestId("priv-extensions")).toHaveText("Unknown");
  await expect(page.getByTestId("privileges-card")).not.toContainText("read-only");
  const notices = page.getByRole("region", { name: "Notices" });
  await expect(notices).toContainText("Write access not verified.");
  await expect(notices).not.toContainText("Read-only connection.");
  await expectAxeClean(page);
});

test("a sleeping connection is woken, and the header and banner follow", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await patch(request, readWriteConnection.id, { status: "sleeping" });
  await page.goto(overview(readWriteConnection));
  await expect(page.getByTestId("status-card")).toContainText("Sleeping");
  await page.getByTestId("wake-up").click();
  await expect(page.getByTestId("wake-result")).toHaveText("Database is alive.");
  await expect(page.getByTestId("status-card")).toContainText("Active");
  await expect(page.getByTestId("wake-up")).toHaveCount(0);
});

test("a new connection turns ready through the fallback poll", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await page.clock.install();
  await page.goto(overview(baselineRequiredConnection));
  const panel = page.getByTestId("baseline-panel");
  await expect(panel).toHaveAttribute("data-state", "in-flight");
  // The layout's banner reads the same query (D17).
  await expect(page.getByText("Baseline required.")).toBeVisible();
  await request.post(`${MOCK}/__mock/connections/${baselineRequiredConnection.id}/ready`);
  await page.clock.runFor(31_000);
  await expect(panel).toHaveCount(0);
  await expect(page.getByTestId("status-card")).toContainText("Ready");
  await expect(page.getByText("Baseline required.")).toHaveCount(0);
});

test("after two minutes the poll stops and says it will notify", async ({ page, signedIn }) => {
  void signedIn;
  await page.clock.install();
  await page.goto(overview(baselineRequiredConnection));
  await page.clock.runFor(125_000);
  await expect(page.getByTestId("baseline-notify")).toBeVisible();
});

test("an admin retries a failed baseline; an editor is not offered Retry", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const admin = failed(workspaces.admin.id, "77777777-0000-4000-8000-0000000000a1");
  const editor = failed(workspaces.editor.id, "77777777-0000-4000-8000-0000000000e1");
  await request.post(`${MOCK}/__mock/connections/add`, { data: admin });
  await request.post(`${MOCK}/__mock/connections/add`, { data: editor });

  await page.goto(overview(admin as { id: string; workspace_id: string }));
  const panel = page.getByTestId("baseline-panel");
  await expect(panel).toHaveAttribute("data-state", "failed");
  await expect(panel.getByTestId("baseline-error-code")).toHaveText(
    "Reading the schema took too long."
  );
  await expect(panel.getByTestId("baseline-error")).toContainText("timed out");
  // The host stays broken, so the retry fails again and says so.
  await panel.getByTestId("baseline-retry").click();
  await expect(panel).toHaveAttribute("data-state", "failed");
  await patch(request, admin.id!, { host: "db.fixed.example.com" });
  await panel.getByTestId("baseline-retry").click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByTestId("status-card")).toContainText("Ready");

  await page.goto(overview(editor as { id: string; workspace_id: string }));
  await expect(page.getByTestId("baseline-panel")).toHaveAttribute("data-state", "failed");
  await expect(page.getByTestId("baseline-retry")).toHaveCount(0);
  await expect(page.getByTestId("baseline-panel")).toContainText("An owner or admin can retry it.");
});

test("a share-link guest gets no Wake up, Refresh or Retry", async ({ page, request }) => {
  await patch(request, readWriteConnection.id, { status: "sleeping" });
  await page.goto("/share/share-token-open");
  await page.getByRole("button", { name: "Open shared workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${WS}$`));
  await page.goto(overview(readWriteConnection));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Production");
  await expect(page.getByTestId("wake-up")).toHaveCount(0);
  await expect(page.getByTestId("refresh")).toHaveCount(0);
  await page.goto(overview(baselineRequiredConnection));
  await expect(page.getByTestId("baseline-retry")).toHaveCount(0);
});

test("the open page keeps the database awake with a heartbeat", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await page.goto(overview(readWriteConnection));
  await expect
    .poll(async () => {
      const answer = await request.get(`${MOCK}/__mock/heartbeats/${readWriteConnection.id}`);
      return ((await answer.json()) as { count: number }).count;
    })
    .toBe(1);
});

test("the poll keeps its two-minute limit while the record changes under it", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const id = baselineRequiredConnection.id;
  await page.clock.install();
  await page.goto(overview(baselineRequiredConnection));
  await expect(page.getByTestId("baseline-panel")).toHaveAttribute("data-state", "in-flight");
  for (let minute = 0; minute < 5; minute += 1) {
    // Each read returns a different record, as a status change or a socket refetch would.
    await patch(request, id, {
      last_connected_at: new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString(),
    });
    await page.clock.runFor(30_500);
  }
  await expect(page.getByTestId("baseline-notify")).toBeVisible();
});

test("a plan without keep-alive reads Paused here, as it does in settings", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await request.post(`${MOCK}/__mock/limits`, { data: { can_keep_alive: false } });
  await patch(request, readWriteConnection.id, { keep_alive_enabled: true });
  await page.goto(overview(readWriteConnection));
  await expect(page.getByTestId("keep-alive-state")).toHaveText("Paused on this plan");
  await page.goto(`${overview(readWriteConnection)}/settings`);
  await expect(page.getByTestId("keep-alive-status")).toHaveText("Paused on this plan");
});

test("moving between a connection's pages sends no extra heartbeat", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const beats = async () => {
    const answer = await request.get(`${MOCK}/__mock/heartbeats/${readWriteConnection.id}`);
    return ((await answer.json()) as { count: number }).count;
  };
  await page.goto(overview(readWriteConnection));
  await expect.poll(beats).toBe(1);
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Settings" }).click();
  await page.waitForURL(/\/settings$/);
  await expect(page.getByTestId("tls-section")).toBeVisible();
  await nav.getByRole("link", { name: "Overview" }).click();
  await page.waitForURL((url) => !url.pathname.endsWith("/settings"));
  await expect(page.getByTestId("status-card")).toBeVisible();
  await page.waitForTimeout(1000);
  expect(await beats()).toBe(1);
});

for (const width of WIDTHS) {
  test(`the overview is axe clean with no sideways scroll at ${width} px`, async ({
    page,
    signedIn,
  }) => {
    void signedIn;
    await page.setViewportSize({ width, height: 900 });
    await page.goto(overview(baselineRequiredConnection));
    await expect(page.getByTestId("baseline-panel")).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectAxeClean(page);
  });
}

import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean, expectNoSidewaysScroll, WIDTHS } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Support access (tasks 48 to 50): the grants page and the workspace banner.

test.beforeEach(async ({ request }) => resetMock(request));

const BANNER = /Calyphant support has access until .*, ticket SUP-101\./;

test("an active grant shows the banner on the board and members; Revoke ends it", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${workspaces.owner.id}`);
  await expect(page.getByText(BANNER)).toBeVisible();
  await page.goto(`/w/${workspaces.owner.id}/members`);
  await expect(page.getByText(BANNER)).toBeVisible();
  await page.getByRole("button", { name: "Revoke" }).first().click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByText(BANNER)).toHaveCount(0);
});

test("a failed grant read says support access is unknown, and Retry recovers", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  // A failed read is not "no access" (C24, C47): the banner says the state is unknown.
  await page.route("**/api/v1/workspaces/*/support-access", (route) =>
    route.fulfill({ status: 503, json: { detail: "Service unavailable." } })
  );
  await page.goto(`/w/${workspaces.owner.id}`);
  const unknown = page.getByText("We could not check whether Calyphant support has access");
  // Reads retry twice on a 5xx before they fail.
  await expect(unknown).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(BANNER)).toHaveCount(0);
  await page.unroute("**/api/v1/workspaces/*/support-access");
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.getByText(BANNER)).toBeVisible();
  await expect(unknown).toHaveCount(0);
});

test("pending and active rows offer Revoke; the others do not", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${workspaces.owner.id}/settings/support-access`);
  const rows = page.getByTestId("grant-row");
  await expect(rows).toHaveCount(5);
  for (const ticket of ["SUP-101", "SUP-102"]) {
    await expect(
      page.getByRole("button", { name: `Revoke support access for ticket ${ticket}` })
    ).toBeVisible();
  }
  for (const ticket of ["SUP-103", "SUP-104", "SUP-105"]) {
    await expect(
      page.getByRole("button", { name: `Revoke support access for ticket ${ticket}` })
    ).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Revoke support access for ticket SUP-102" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  await expect(rows.filter({ hasText: "SUP-102" })).toContainText("Revoked");
});

test("an editor sees no banner and no support page", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${workspaces.editor.id}`);
  await expect(page.getByTestId("card-members")).toBeVisible();
  await expect(page.getByText(/Calyphant support has access/)).toHaveCount(0);
  const response = await page.goto(`/w/${workspaces.editor.id}/settings/support-access`);
  expect(response?.status()).toBe(404);
});

test("the banner keeps one focus listener across navigations", async ({ page, signedIn }) => {
  void signedIn;
  let reads = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/support-access") && r.method() === "GET") reads++;
  });
  await page.goto(`/w/${workspaces.owner.id}`);
  await expect(page.getByText(BANNER)).toBeVisible();
  for (const path of ["members", "audit", ""]) {
    await page
      .getByRole("link", {
        name: path === "" ? "Home" : path === "members" ? "Members" : "Audit log",
      })
      .first()
      .click();
    await page.waitForLoadState("networkidle");
  }
  reads = 0;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForLoadState("networkidle");
  expect(reads).toBeLessThanOrEqual(1);
});

test("support access is clean for axe at both widths", async ({ page, signedIn }) => {
  void signedIn;
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/w/${workspaces.owner.id}/settings/support-access`);
    await expect(page.getByTestId("grant-row").first()).toBeVisible();
    await expectAxeClean(page);
    await expectNoSidewaysScroll(page);
  }
});

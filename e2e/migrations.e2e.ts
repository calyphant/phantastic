import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { migrationId } from "#lib/testing/api/fixtures/migrations.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Phase 6 tasks 19 to 26 and 31: the Timeline from the server load, Load more over 230 rows,
// "Database is here", the conflict banner, filters, Delete, and the lease banner.

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const page_ = `/w/${WS}/c/${CONN}/migrations`;
const SHOTS = process.env.MIGRATION_SHOTS;

// Screenshots a person reads are taken at twice the pixels.
test.use({ deviceScaleFactor: SHOTS ? 2 : 1 });
test.beforeEach(async ({ request }) => resetMock(request));

const centre = (page: import("@playwright/test").Page, id: string) =>
  page
    .getByTestId(id)
    .evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));

test("pages the timeline to the database marker, with the conflict banner", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(page_);
  await expect(page.getByRole("heading", { name: "Migrations", level: 1 })).toBeVisible();
  await expect(page.getByTestId("conflict-banner")).toContainText("2 pending migrations conflict");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Migrations", exact: true })).toHaveAttribute(
    "aria-current",
    "page"
  );
  // The first page is all applied, so the marker waits for the page that holds the boundary.
  await expect(page.getByTestId("database-here")).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/01-timeline-top.png` });
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  await expect(page.getByTestId("load-more")).toHaveCount(0);
  const marker = page.getByTestId("database-here");
  await expect(marker).toBeVisible();
  await expect(page.getByTestId(`row-${migrationId(204)}`)).toContainText("Made outside Calyphant");
  await expectAxeClean(page);
  if (SHOTS) {
    await centre(page, "database-here");
    await page.screenshot({ path: `${SHOTS}/02-timeline-database-here.png` });
    await centre(page, `row-${migrationId(207)}`);
    await page.screenshot({ path: `${SHOTS}/03-timeline-pending.png` });
  }
});

test("filters hide rows in place and say how many", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(page_);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  await page.getByTestId("scope-all").click();
  await page.getByTestId("status-filter").click();
  await page.getByRole("option", { name: "Pending", exact: true }).click();
  await expect(page.getByTestId("hidden-count")).toContainText("hidden by the filters");
  await expect(page.getByTestId(`row-${migrationId(211)}`)).toContainText("billing-v2");
  await expect(page.getByTestId(`row-${migrationId(1)}`)).toHaveCount(0);
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/04-timeline-filtered.png`, fullPage: false });
});

test("deletes a failed migration through the confirmation", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(page_);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  const id = migrationId(205);
  await page.getByTestId(`row-actions-${id}`).click();
  await page.getByTestId("row-delete").click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Delete this migration?");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/05-delete-confirm.png` });
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByTestId(`row-${id}`)).toHaveCount(0);
  // A rolled-back row offers no Delete.
  await expect(page.getByTestId(`row-actions-${migrationId(202)}`)).toHaveCount(0);
});

test("shows the lease banner while another apply holds the lease", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const held = await request.post("http://localhost:4174/__mock/migrations/lease", {
    data: { held: true },
  });
  expect(held.status()).toBe(204);
  await page.goto(page_);
  await expect(page.getByTestId("lease-banner")).toContainText("A migration is being applied");
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  await expect(page.getByTestId(`row-${migrationId(224)}`).getByTestId("waits-for")).toContainText(
    "being applied"
  );
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/06-lease-banner.png` });
});

test("the timeline at 390 px", async ({ page, signedIn }) => {
  void signedIn;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(page_);
  await expect(page.getByTestId("timeline-rows")).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/07-timeline-mobile.png` });
});

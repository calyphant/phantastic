import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean, expectNoSidewaysScroll, WIDTHS } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// The audit log over the 230-entry fixture (tasks 46 and 47, D2).

test.beforeEach(async ({ request }) => resetMock(request));

const audit = `/w/${workspaces.owner.id}/audit`;

test("pages of 100 until a short page, then no Load more", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(audit);
  await expect(page.getByTestId("audit-row")).toHaveCount(100);
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(page.getByTestId("audit-row")).toHaveCount(200);
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(page.getByTestId("audit-row")).toHaveCount(230);
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
  await expect(page.getByTestId("audit-end")).toBeVisible();
});

test("actors: the system, support, a member and someone who left", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(audit);
  const rows = page.getByTestId("audit-row");
  await expect(rows.filter({ hasText: "Started a backup" }).first()).toContainText("System");
  await expect(rows.filter({ hasText: "ran schema.refresh" }).first()).toContainText(
    "Calyphant support"
  );
  await expect(rows.filter({ hasText: "Added the connection" }).first()).toContainText("Bea Admin");
  await expect(rows.filter({ hasText: "Updated a row" }).first()).toContainText("Unknown");
  // A query attempt's outcome (c79dc60) reads as its own row.
  await expect(rows.filter({ hasText: "A query ran and committed" }).first()).toBeVisible();
  // The IP address is never shown.
  await expect(page.locator("body")).not.toContainText("203.0.113.7");
});

test("a legacy row expands to its raw documents", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(audit);
  const legacy = page
    .getByTestId("audit-row")
    .filter({ hasText: "Older entry: workspace.renamed" })
    .first();
  await legacy.getByRole("button", { name: "Details" }).click();
  await expect(legacy).toContainText("shown as it was recorded");
  await expect(legacy).toContainText('"source": "v1"');
});

test("filters survive a reload, and the support view covers loaded rows only", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`${audit}?action=connection.create`);
  await expect(page.getByTestId("audit-row")).toHaveCount(21);
  await page.reload();
  await expect(page.getByTestId("audit-row")).toHaveCount(21);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(new RegExp(`${audit}$`));
  await expect(page.getByTestId("audit-row")).toHaveCount(100);
  await page.getByLabel("Support entries only").click();
  await expect(page.getByTestId("support-note")).toContainText("among the 100 rows loaded so far");
  await expect(page.getByTestId("audit-row")).toHaveCount(18);
});

test("the filter form follows the URL on back and forward", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${audit}?action=connection.create`);
  const action = page.getByLabel("Action", { exact: true });
  await expect(action).toContainText("connection.create");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByTestId("audit-row")).toHaveCount(100);
  await expect(action).not.toContainText("connection.create");
  // Back is a client navigation: the list and the form must both show the filtered URL (C3).
  await page.goBack();
  await expect(page.getByTestId("audit-row")).toHaveCount(21);
  await expect(action).toContainText("connection.create");
});

test("a viewer cannot open the audit log", async ({ page, signedIn }) => {
  void signedIn;
  const response = await page.goto(`/w/${workspaces.viewer.id}/audit`);
  expect(response?.status()).toBe(404);
});

test("audit is clean for axe at both widths", async ({ page, signedIn }) => {
  void signedIn;
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(audit);
    await expect(page.getByTestId("audit-row").first()).toBeVisible();
    await expectAxeClean(page);
    await expectNoSidewaysScroll(page);
  }
});

import { slotless } from "#lib/testing/api/fixtures/users.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean, expectNoSidewaysScroll, WIDTHS } from "./axe.ts";
import { expect, resetMock, signIn, test } from "./fixtures/session.ts";

// `/workspaces` (task 29): the list, creating with a slot, with none, and the race with another
// tab that spends the last slot.

test.beforeEach(async ({ request }) => resetMock(request));

test("lists every workspace with its role and plan", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto("/workspaces");
  const rows = page.getByTestId("workspace-row");
  await expect(rows).toHaveCount(4);
  await expect(rows.filter({ hasText: workspaces.owner.name })).toContainText("Owner");
  await expect(rows.filter({ hasText: workspaces.viewer.name })).toContainText("Team");
  // The workspace home is Phase 2's; until it exists there is no Enter (D6).
  await expect(page.getByRole("button", { name: /^Enter/ })).toHaveCount(0);
});

test("creates a workspace with a slot left, and shows it", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto("/workspaces");
  await page.getByRole("button", { name: "New workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Create a workspace" });
  await expect(dialog.getByText("Workspace slots left: 2")).toBeVisible();
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await expect(dialog.getByTestId("name-error")).toHaveText("Enter a name.");
  await dialog.getByLabel("Name").fill("Analytics");
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("workspace-row").filter({ hasText: "Analytics" })).toBeVisible();
  await expect(page.getByTestId("workspace-row")).toHaveCount(5);
});

test("with no slot left, offers no create and sends nothing", async ({ page, baseURL }) => {
  await signIn(page.request, baseURL!, slotless.email);
  let posted = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/v1/teams/workspaces")) posted++;
  });
  await page.goto("/workspaces");
  await page.getByRole("button", { name: "New workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Create a workspace" });
  await expect(dialog.getByTestId("no-slot")).toContainText("No workspace slot is left");
  await expect(dialog.getByRole("button", { name: "Create workspace" })).toHaveCount(0);
  expect(posted).toBe(0);
});

test("a slot spent by another tab meanwhile shows the same refusal", async ({
  page,
  signedIn,
  baseURL,
}) => {
  void signedIn;
  await page.goto("/workspaces");
  await page.getByRole("button", { name: "New workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Create a workspace" });
  await expect(dialog.getByText("Workspace slots left: 2")).toBeVisible();
  // Another tab spends both slots.
  for (const name of ["Tab one", "Tab two"]) {
    const response = await page.request.post("/api/v1/teams/workspaces", {
      data: { name },
      headers: { origin: baseURL! },
    });
    expect(response.status()).toBe(201);
  }
  await dialog.getByLabel("Name").fill("Too late");
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await expect(dialog.getByTestId("no-slot")).toBeVisible();
});

for (const width of WIDTHS) {
  test(`passes axe at ${width} px`, async ({ page, signedIn }) => {
    void signedIn;
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/workspaces");
    await expect(page.getByTestId("workspace-row").first()).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectAxeClean(page);
    await page.getByRole("button", { name: "New workspace" }).click();
    await expect(page.getByText(/Workspace slots left/)).toBeVisible();
    await expectAxeClean(page);
  });
}

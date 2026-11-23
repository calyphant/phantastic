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

test("a create whose answer is lost is tried again once, and makes one workspace", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  // The first create reaches the API and makes the workspace, but its answer is lost on the way
  // back; the retry carries the same key, so the API returns that workspace instead of a second.
  const keys: (string | null)[] = [];
  let lost = false;
  await page.route("**/api/v1/teams/workspaces", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    keys.push(await route.request().headerValue("idempotency-key"));
    const answer = await route.fetch();
    if (!lost) {
      lost = true;
      return route.fulfill({ status: 502, body: "" });
    }
    return route.fulfill({ response: answer });
  });
  await page.goto("/workspaces");
  await page.getByRole("button", { name: "New workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Create a workspace" });
  await dialog.getByLabel("Name").fill("Analytics");
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await expect(dialog.getByTestId("form-error")).toContainText("could not tell");
  await expect(dialog.getByLabel("Name")).toHaveAttribute("readonly", "");
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(dialog).toBeHidden();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  await expect(page.getByTestId("workspace-row").filter({ hasText: "Analytics" })).toHaveCount(1);
  await expect(page.getByTestId("workspace-row")).toHaveCount(5);
});

test("a retry whose answer is lost too says to check the list", async ({ page, signedIn }) => {
  void signedIn;
  await page.route("**/api/v1/teams/workspaces", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fetch();
    return route.fulfill({ status: 502, body: "" });
  });
  await page.goto("/workspaces");
  await page.getByRole("button", { name: "New workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Create a workspace" });
  await dialog.getByLabel("Name").fill("Analytics");
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(dialog.getByTestId("form-error")).toContainText("Check the list");
  await expect(dialog.getByRole("button", { name: "Try again" })).toHaveCount(0);
  // The list behind the dialog is read again and shows the one workspace the key made.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("workspace-row").filter({ hasText: "Analytics" })).toHaveCount(1);
});

test("closing after a lost answer keeps that attempt, so it never makes a second", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  const keys: (string | null)[] = [];
  let lost = false;
  await page.route("**/api/v1/teams/workspaces", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    keys.push(await route.request().headerValue("idempotency-key"));
    const answer = await route.fetch();
    if (!lost) {
      lost = true;
      return route.fulfill({ status: 502, body: "" });
    }
    return route.fulfill({ response: answer });
  });
  await page.goto("/workspaces");
  await page.getByRole("button", { name: "New workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Create a workspace" });
  await dialog.getByLabel("Name").fill("Analytics");
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await expect(dialog.getByTestId("form-error")).toContainText("could not tell");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  // Reopened, it offers the same attempt: same name, read-only, and its key on the retry.
  await page.getByRole("button", { name: "New workspace" }).click();
  await expect(dialog.getByLabel("Name")).toHaveValue("Analytics");
  await expect(dialog.getByLabel("Name")).toHaveAttribute("readonly", "");
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(dialog).toBeHidden();
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
  await page.reload();
  await expect(page.getByTestId("workspace-row").filter({ hasText: "Analytics" })).toHaveCount(1);
});

test("the dialog cannot be closed while a create is in flight, and says why", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/v1/teams/workspaces", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await held;
    return route.fulfill({ response: await route.fetch() });
  });
  await page.goto("/workspaces");
  await page.getByRole("button", { name: "New workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Create a workspace" });
  await dialog.getByLabel("Name").fill("Analytics");
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await expect(dialog.getByTestId("create-pending")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);
  await expect(dialog).toBeVisible();
  release();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("workspace-row").filter({ hasText: "Analytics" })).toHaveCount(1);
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

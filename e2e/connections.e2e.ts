import type { APIRequestContext } from "@playwright/test";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import {
  baselineRequiredConnection,
  readOnlyConnection,
  readWriteConnection,
} from "#lib/testing/api/fixtures/connections.ts";
import { expectAxeClean, expectNoSidewaysScroll, WIDTHS } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// The connections list (task 16) and the Phase 1 legs that close here: the guard for a missing
// connection, the sidebar swap on entering one, and the shell at phone width.

const MOCK = "http://localhost:4174";
const WS = workspaces.owner.id;
const list = (id = WS) => `/w/${id}/connections`;

const patch = (request: APIRequestContext, id: string, data: object) =>
  request.post(`${MOCK}/__mock/connections/${id}/patch`, { data });

test.beforeEach(async ({ request }) => resetMock(request));

test("every card shows its state, newest first, with one blocker line", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(list());
  const cards = page.getByTestId("connection-card");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toContainText(baselineRequiredConnection.name);
  await expect(cards.nth(2)).toContainText(readWriteConnection.name);
  await expect(cards.nth(0).getByTestId("blocker")).toContainText("baseline");
  await expect(cards.nth(1).getByTestId("read-only")).toBeVisible();
  await expect(cards.nth(2).getByTestId("blocker")).toHaveCount(0);
  await expect(page.getByTestId("list-count")).toHaveText("3 of 3 connections");
  // A card links to its overview.
  await cards.nth(2).getByRole("link", { name: readWriteConnection.name }).click();
  await page.waitForURL(`**/w/${WS}/c/${readWriteConnection.id}`);
});

test("a card says unverified write access is unknown rather than read-only", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await patch(request, readWriteConnection.id, {
    capabilities: {
      ...readWriteConnection.capabilities,
      access: readWriteConnection.capabilities.access && {
        ...readWriteConnection.capabilities.access,
        can_write: "unknown",
        reason: "UNVERIFIED",
        can_ddl: null,
      },
    },
  });
  await page.goto(list());
  const card = page.getByTestId("connection-card").filter({ hasText: readWriteConnection.name });
  await expect(card.getByTestId("privileges-unknown")).toHaveText("Privileges unknown");
  await expect(card.getByTestId("read-only")).toHaveCount(0);
  await expect(card.getByTestId("blocker")).toHaveText("The role's privileges could not be read.");
});

test("pages past the first 100 with Load more, and never reads page one as the whole list", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await request.post(`${MOCK}/__mock/connections/seed`, { data: { workspaceId: WS, count: 127 } });
  await page.goto(list());
  await expect(page.getByTestId("connection-card")).toHaveCount(100);
  await expect(page.getByTestId("list-count")).toHaveText("100 of 130 connections");
  await page.getByTestId("load-more").click();
  await expect(page.getByTestId("connection-card")).toHaveCount(130);
  await expect(page.getByTestId("load-more")).toHaveCount(0);
});

test("the attention filter shows the backend's count and 'and N more'", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(list());
  await expect(page.getByTestId("attention-toggle")).toHaveText("Needs attention (23)");
  await page.getByLabel("Needs attention (23)").click();
  await expect(page.getByTestId("attention-more")).toHaveText("and 3 more not shown");
  // The summary's items are not among the loaded cards: the filter says so, never invents one.
  await expect(page.getByTestId("connection-card")).toHaveCount(0);
});

test("the name filter narrows the loaded cards", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(list());
  await page.getByLabel("Filter by name").fill("rep");
  await expect(page.getByTestId("connection-card")).toHaveCount(1);
  await expect(page.getByTestId("connection-card")).toContainText(readOnlyConnection.name);
});

test("filter and attention state persist in the URL across reload and keep spaces while typing", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(list());
  const input = page.getByLabel("Filter by name");
  await input.fill(" ");
  await expect(input).toHaveValue(" ");
  await input.fill("rep");
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("rep");
  await page.getByLabel("Needs attention (23)").click();
  await expect.poll(() => new URL(page.url()).searchParams.get("attention")).toBe("1");
  await page.reload();
  await expect(page.getByLabel("Filter by name")).toHaveValue("rep");
  await expect(page.getByRole("switch", { name: "Needs attention (23)" })).toHaveAttribute(
    "aria-checked",
    "true"
  );
});

test("Wake up on a sleeping card shows the answer and the new status", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await patch(request, readWriteConnection.id, { status: "sleeping" });
  await page.goto(list());
  const card = page.getByTestId("connection-card").filter({ hasText: readWriteConnection.name });
  await expect(card.getByTestId("blocker")).toContainText("asleep");
  await card.getByTestId("wake-up").click();
  await expect(card.getByTestId("wake-result")).toHaveText("Database is alive.");
  await expect(card.getByTestId("wake-up")).toHaveCount(0);
  await expect(card).toContainText("Active");
});

test("a viewer sees Add connection; the plan limit disables it and says why", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await page.goto(list());
  await expect(page.getByTestId("add-connection")).toHaveAttribute("href", /connections\/new$/);
  await request.post(`${MOCK}/__mock/connections/seed`, { data: { workspaceId: WS, count: 7 } });
  await page.goto(list());
  await expect(page.getByTestId("add-connection")).toHaveAttribute("aria-disabled", "true");
  const prompt = page.locator('[data-slot="plan-limit"]');
  await expect(prompt).toContainText("Connections");
  await expect(prompt).toContainText("10");
  // Only an owner or admin may change the plan; this owner gets the link.
  await expect(prompt.getByRole("link")).toBeVisible();
});

test("an empty workspace offers Add connection", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(list(workspaces.admin.id));
  await expect(page.getByText("No connections yet")).toBeVisible();
  await expect(page.getByRole("link", { name: "Add connection" }).first()).toBeVisible();
});

test("the guard sends a missing connection to the list with a notice", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/00000000-0000-4000-8000-000000000000`);
  await page.waitForURL(`**${list()}`);
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "That connection no longer exists, or you can't see it."
  );
});

test("entering a connection swaps the sidebar to its sections", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(list());
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Members" })).toBeVisible();
  await page.goto(`/w/${WS}/c/${readWriteConnection.id}`);
  await expect(nav.getByRole("link", { name: "Overview" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Settings" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Members" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Back to workspace" })).toBeVisible();
  // Phase 4 task 20: the connection's Tables entry opens the Tables list.
  await nav.getByRole("link", { name: "Tables" }).click();
  await page.waitForURL(`**/w/${WS}/c/${readWriteConnection.id}/tables`);
  await expect(page.getByRole("heading", { level: 1, name: "Tables" })).toBeVisible();
  await expect(page.getByRole("grid", { name: "Tables in public" })).toBeVisible();
});

for (const width of WIDTHS) {
  test(`the list is axe clean with no sideways scroll at ${width} px`, async ({
    page,
    signedIn,
  }) => {
    void signedIn;
    await page.setViewportSize({ width, height: 900 });
    await page.goto(list());
    await expect(page.getByTestId("connection-card")).toHaveCount(3);
    await expectNoSidewaysScroll(page);
    await expectAxeClean(page);
  });
}

test.describe("at 390 px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the connection sidebar opens as a sheet from the bottom of the shell", async ({
    page,
    signedIn,
  }) => {
    void signedIn;
    await page.goto(`/w/${WS}/c/${readWriteConnection.id}`);
    await page.getByRole("button", { name: "Toggle sidebar" }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("link", { name: "Settings" })).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
});

test("a share-link guest sees the list with no attention filter, Add or Wake up", async ({
  page,
  request,
}) => {
  await patch(request, readWriteConnection.id, { status: "sleeping" });
  await page.goto("/share/share-token-open");
  await page.getByRole("button", { name: "Open shared workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${WS}$`));
  await page.goto(list());
  await expect(page.getByTestId("connection-card")).toHaveCount(3);
  await expect(page.getByTestId("attention-toggle")).toHaveCount(0);
  await expect(page.getByTestId("add-connection")).toHaveCount(0);
  await expect(page.getByTestId("wake-up")).toHaveCount(0);
  const answer = await page.goto(`/w/${WS}/connections/new`);
  await page.waitForURL(`**${list()}`);
  expect(answer?.ok()).toBe(true);
});

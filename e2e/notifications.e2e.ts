import { expectAxeClean, expectNoSidewaysScroll, WIDTHS } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// The bell and the inbox (task 46) over 120 fixture rows: 3 pinned, every third read, 10
// archived, one of an unknown kind, one without a link and one with a hostile link.

test.beforeEach(async ({ request }) => resetMock(request));

test("the bell shows the unread count and the latest rows", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto("/workspaces");
  const bell = page.getByTestId("bell");
  // 110 live rows, a third of them read: 73 unread, shown as is (under 100).
  await expect(page.getByTestId("bell-badge")).toHaveText("73");
  await expect(bell).toHaveAccessibleName("Notifications, 73 unread");
  await bell.click();
  const popover = page.locator('[data-slot="popover-content"]');
  await expect(popover.getByTestId("notification")).toHaveCount(10);
  await expectAxeClean(page);
  await page.keyboard.press("Escape");
  await expect(bell).toBeFocused();
});

test("an unread count that cannot be read shows as unknown, not as zero", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  // A 4xx is not retried, so the count fails at once.
  await page.route("**/api/v1/notifications/unread-count", (route) =>
    route.fulfill({ status: 429, contentType: "application/json", body: '{"detail":"Slow down."}' })
  );
  await page.goto("/workspaces");
  const bell = page.getByTestId("bell");
  await expect(bell).toHaveAccessibleName("Notifications, unread count unavailable");
  await expect(page.getByTestId("bell-unknown")).toBeVisible();
  await expect(page.getByTestId("bell-badge")).toHaveCount(0);
});

test("a row marked read leaves the Unread tab at once", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto("/notifications");
  await page.getByRole("tab", { name: "Unread" }).click();
  const panel = page.getByRole("tabpanel");
  await panel.getByRole("button", { name: "Mark Notification 1 as read" }).click();
  await expect(panel.getByRole("button", { name: "Mark Notification 1 as unread" })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Mark Notification 1 as read" })).toHaveCount(0);
});

test("mark one read from the bell, then all", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto("/workspaces");
  await page.getByTestId("bell").click();
  await page.getByRole("button", { name: "Mark Notification 1 as read" }).click();
  await expect(page.getByTestId("bell-badge")).toHaveText("72");
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(page.getByTestId("bell-badge")).toHaveCount(0);
});

test("archive with Undo puts the row back", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto("/notifications");
  const row = page.locator('[data-testid="notification"][data-id="n-010"]');
  await expect(row).toBeVisible();
  await page.getByRole("button", { name: "Archive Notification 11" }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row).toBeVisible();
});

test("the archive tab deletes one for good and empties the rest", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto("/notifications");
  // The tab asks for archived rows alone, newest archived first: one request, no paging (D8).
  const asked: URLSearchParams[] = [];
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (r.method() === "GET" && url.pathname === "/api/v1/notifications") {
      asked.push(url.searchParams);
    }
  });
  await page.getByRole("tab", { name: "Archive" }).click();
  const rows = page.getByTestId("notification");
  await expect(rows).toHaveCount(10);
  await expect(page.getByTestId("notif-count")).toHaveText("Notifications: 10");
  const archive = asked.filter((q) => q.get("deleted") === "only");
  expect(archive).toHaveLength(1);
  expect(archive[0]!.get("sort")).toBe("deleted_at");
  expect(asked.every((q) => !q.has("include_deleted"))).toBe(true);
  await page.getByRole("button", { name: "Delete Notification 101 permanently" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete permanently" }).click();
  await expect(rows).toHaveCount(9);
  await page.getByRole("button", { name: "Empty archive" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Empty archive" }).click();
  await expect(page.getByText("The archive is empty.")).toBeVisible();
});

test("pages past 50 rows to the end", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto("/notifications");
  const rows = page.getByTestId("notification");
  await expect(rows).toHaveCount(50);
  await expect(page.getByTestId("notif-count")).toHaveText("Notifications: 110");
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(rows).toHaveCount(100);
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(rows).toHaveCount(110);
  await expect(page.getByText("That is everything.")).toBeVisible();
});

test("pinned and unread tabs, an unknown kind, and links that leave the site", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto("/notifications");
  // An unknown kind still renders, with its title.
  await expect(page.getByText("Something new happened")).toBeVisible();
  // No action_url, and a hostile one: both are shown without a link.
  await expect(page.getByRole("link", { name: "Notification 7" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Notification 8" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Notification 9" })).toHaveAttribute(
    "href",
    "/account/profile?from=8"
  );
  const pinnedAsk = page.waitForRequest(
    (r) => new URL(r.url()).searchParams.get("pinned") === "true"
  );
  await page.getByRole("tab", { name: "Pinned" }).click();
  await pinnedAsk;
  await expect(page.getByTestId("notification")).toHaveCount(3);
  await expect(page.getByTestId("notif-count")).toHaveText("Notifications: 3");
  await page.getByRole("tab", { name: "Unread" }).click();
  await expect(page.getByTestId("notif-count")).toHaveText("Notifications: 73");
});

for (const width of WIDTHS) {
  test(`the inbox passes axe at ${width} px`, async ({ page, signedIn }) => {
    void signedIn;
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/notifications");
    await expect(page.getByTestId("notification").first()).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectAxeClean(page);
  });
}

test("tab state persists across reload and invalid query filters fall back safely", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto("/notifications");
  await page.getByRole("tab", { name: "Unread" }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("tab")).toBe("unread");
  await page.reload();
  await expect(page.getByRole("tab", { name: "Unread" })).toHaveAttribute("aria-selected", "true");

  const asked: URLSearchParams[] = [];
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (r.method() === "GET" && url.pathname === "/api/v1/notifications") {
      asked.push(url.searchParams);
    }
  });
  await page.goto("/notifications?tab=bogus&workspace=not-a-uuid&kind=bogus");
  await expect(page.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("notif-count")).toHaveText("Notifications: 110");
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.every((q) => !q.has("workspace_id") && !q.has("kind"))).toBe(true);
});

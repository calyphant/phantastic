import { expect, resetMock, test } from "./fixtures/session.ts";

// Offline, the whole site stops: the page is covered and inert, work in progress waits, and once
// the connection is back it carries on where it was, without a reload.

test.beforeEach(async ({ request }) => resetMock(request));

test("a create sent as the connection drops waits, then goes through on return", async ({
  page,
  context,
  signedIn,
}) => {
  void signedIn;
  let posts = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/v1/teams/workspaces")) posts++;
  });
  await page.goto("/workspaces");
  // A full reload would lose this.
  await page.evaluate(() => ((window as unknown as { kept: number }).kept = 1));
  await page.getByRole("button", { name: "New workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Create a workspace" });
  await dialog.getByLabel("Name").fill("Analytics");

  await context.setOffline(true);
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  const cover = page.getByRole("alertdialog", { name: "You're offline" });
  await expect(cover).toBeVisible();
  // Everything behind the cover is inert, and nothing was sent.
  expect(
    await page.evaluate(() => document.querySelector("[role=dialog]")?.closest("[inert]") !== null)
  ).toBe(true);
  expect(posts).toBe(0);

  await context.setOffline(false);
  await expect(cover).toBeHidden();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("You're back online.")).toBeVisible();
  await expect(page.getByTestId("workspace-row").filter({ hasText: "Analytics" })).toHaveCount(1);
  expect(posts).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { kept?: number }).kept)).toBe(1);
});

test("an open form keeps what was typed across a drop", async ({ page, context, signedIn }) => {
  void signedIn;
  await page.goto("/workspaces");
  await page.getByRole("button", { name: "New workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Create a workspace" });
  await dialog.getByLabel("Name").fill("Half typed");
  await context.setOffline(true);
  await expect(page.getByRole("alertdialog", { name: "You're offline" })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByRole("alertdialog", { name: "You're offline" })).toBeHidden();
  await expect(dialog.getByLabel("Name")).toHaveValue("Half typed");
  await expect(dialog.getByLabel("Name")).toBeFocused();
});

test("Back while offline stays on the page until the connection returns", async ({
  page,
  context,
  signedIn,
}) => {
  void signedIn;
  await page.goto("/workspaces");
  // A page change inside the app, so Back stays in this document.
  await page.getByRole("link", { name: "Notifications" }).first().click();
  await page.waitForURL("**/notifications");
  const cover = page.getByRole("alertdialog", { name: "You're offline" });
  await context.setOffline(true);
  await expect(cover).toBeVisible();
  await page.evaluate(() => history.back());
  await page.waitForTimeout(500);
  expect(new URL(page.url()).pathname).toBe("/notifications");
  await expect(cover).toBeVisible();
  await context.setOffline(false);
  await expect(cover).toBeHidden();
  expect(new URL(page.url()).pathname).toBe("/notifications");
  // Back works again once the connection is back.
  await page.evaluate(() => history.back());
  await page.waitForURL("**/workspaces");
});

test("offline, reload shortcuts do nothing and closing or reloading asks first", async ({
  page,
  context,
  signedIn,
}) => {
  void signedIn;
  await page.goto("/workspaces");
  // The browser shows the leave prompt only after the person has used the page.
  await page.getByRole("button", { name: "New workspace" }).click();
  await page.keyboard.press("Escape");
  await context.setOffline(true);
  await expect(page.getByRole("alertdialog", { name: "You're offline" })).toBeVisible();
  const swallowed = await page.evaluate(() =>
    [
      { key: "F5" },
      { key: "r", ctrlKey: true },
      { key: "R", ctrlKey: true, shiftKey: true },
      { key: "r", metaKey: true },
    ].map(
      (init) => !window.dispatchEvent(new KeyboardEvent("keydown", { ...init, cancelable: true }))
    )
  );
  expect(swallowed).toEqual([true, true, true, true]);
  const prompt = page.waitForEvent("dialog");
  void page.close({ runBeforeUnload: true });
  const dialog = await prompt;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await expect(page.getByRole("alertdialog", { name: "You're offline" })).toBeVisible();
  await context.setOffline(false);
});

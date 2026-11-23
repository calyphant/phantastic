import { invitedWorkspace, workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { signedInUser } from "#lib/testing/api/fixtures/users.ts";
import { expectAxeClean, expectNoSidewaysScroll, WIDTHS } from "./axe.ts";
import { PASSWORD } from "./mock-api/handlers.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Share links, guest entry and invite accept (tasks 29 to 34, D6 to D8).

test.beforeEach(async ({ request }) => resetMock(request));

const links = `/w/${workspaces.owner.id}/share-links`;

test("an admin creates a link, sees it once, and revokes it", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(links);
  await expect(page.getByTestId("link-row")).toHaveCount(2);
  // The raw token is never on the page; the URL stays masked until revealed.
  await expect(page.locator("body")).not.toContainText("share-token-open");
  await page.getByRole("button", { name: "New share link" }).click();
  const dialog = page.getByRole("dialog", { name: "Create a share link" });
  await dialog.getByLabel("Label").fill("Quarterly");
  await dialog.getByLabel("Expires after (days)").fill("400");
  await dialog.getByRole("button", { name: "New share link" }).click();
  await expect(dialog.getByText("Enter a whole number from 1 to 365.")).toBeVisible();
  await dialog.getByLabel("Expires after (days)").fill("7");
  await dialog.getByLabel("Maximum uses").fill("5");
  await dialog.getByRole("button", { name: "New share link" }).click();
  const created = page.getByRole("dialog", { name: "Share link created" });
  await expect(created.getByTestId("created-link")).toBeVisible();
  await created.getByRole("button", { name: "Done" }).click();
  const row = page.getByTestId("link-row").filter({ hasText: "Quarterly" });
  await expect(row).toContainText("0 of 5");
  await page.getByRole("button", { name: "Revoke the share link Quarterly" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("signed out at once");
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  await expect(row).toHaveCount(0);
});

test("a guest opens a link on a press, with the token gone from the address", async ({ page }) => {
  const redeems: (string | null)[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/session/share")) {
      redeems.push(request.postDataJSON()?.idempotency_key ?? null);
    }
  });
  const response = await page.goto("/share/share-token-open");
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(page).toHaveURL(/\/share$/);
  expect(page.url()).not.toContain("share-token-open");
  expect(redeems).toEqual([]);
  await page.getByRole("button", { name: "Open shared workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspaces.owner.id}$`));
  expect(redeems).toHaveLength(1);
  // A guest has no write control anywhere and no member pages.
  await expect(
    page.getByRole("button", { name: /Invite|Revoke|Remove|New share link/ })
  ).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Members" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);
  for (const path of ["members", "share-links", "settings/general"]) {
    const answer = await page.goto(`/w/${workspaces.owner.id}/${path}`);
    expect(answer?.status(), path).toBe(404);
  }
});

test("a reload on /share redeems nothing", async ({ page }) => {
  await page.goto("/share/share-token-open");
  await expect(page).toHaveURL(/\/share$/);
  await page.reload();
  await expect(page.getByText("This page needs a share link")).toBeVisible();
});

test("a failed redeem retries with the same key, so one use is spent", async ({ page }) => {
  const keys: string[] = [];
  let failed = false;
  await page.route("**/api/session/share", async (route) => {
    keys.push(route.request().postDataJSON().idempotency_key);
    if (!failed) {
      failed = true;
      return route.fulfill({ status: 503, contentType: "application/json", body: "{}" });
    }
    return route.fallback();
  });
  await page.goto("/share/share-token-board-review");
  await page.getByRole("button", { name: "Open shared workspace" }).click();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspaces.owner.id}$`));
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
});

test("a dead link is final", async ({ page }) => {
  await page.goto("/share/no-such-link");
  await page.getByRole("button", { name: "Open shared workspace" }).click();
  await expect(page.getByTestId("share-gone")).toBeVisible();
  await expect(page.getByRole("button", { name: "Open shared workspace" })).toHaveCount(0);
});

test("a revoke from an admin ends the guest's session", async ({ page, browser, baseURL }) => {
  await page.goto("/share/share-token-open");
  await page.getByRole("button", { name: "Open shared workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspaces.owner.id}$`));
  const admin = await browser.newContext({ baseURL });
  const adminPage = await admin.newPage();
  const login = await adminPage.request.post("/api/session/login", {
    data: { email: signedInUser.email, password: PASSWORD },
    headers: { origin: baseURL! },
  });
  expect(login.status()).toBe(204);
  await adminPage.goto(links);
  await adminPage.locator("html[data-hydrated]").waitFor({ state: "attached" });
  await adminPage.getByRole("button", { name: "Revoke the share link Share link" }).click();
  await adminPage.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  await expect(adminPage.getByTestId("link-row")).toHaveCount(1);
  await admin.close();
  // The guest's next request is refused and the session ends.
  await page.reload();
  await expect(page).not.toHaveURL(new RegExp(`/w/${workspaces.owner.id}$`));
  await expect(page.getByText(/share link/i).first()).toBeVisible();
});

test("invite accept signed in joins the workspace", async ({ page, signedIn }) => {
  void signedIn;
  const response = await page.goto("/invite/join-invited");
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(page.getByText(`You will join as ${signedInUser.email}.`)).toBeVisible();
  await page.getByRole("button", { name: "Join workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${invitedWorkspace.id}$`));
});

test("invite accept signed out goes through sign-in and back", async ({ page }) => {
  await page.goto("/invite/join-invited");
  await expect(page.getByText("open this invitation link again")).toBeVisible();
  await page.getByRole("link", { name: "Sign in" }).last().click();
  await expect(page).toHaveURL(/\/login\?next=%2Finvite%2Fjoin-invited/);
  await page.getByLabel("Email").fill(signedInUser.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/invite\/join-invited$/);
  await page.getByRole("button", { name: "Join workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${invitedWorkspace.id}$`));
});

test("each invite 400 shows its own message", async ({ page, signedIn }) => {
  void signedIn;
  for (const [token, text] of [
    ["expired-invite", "This invitation has expired."],
    ["wrong-email-invite", "This invitation was sent to a different email address."],
    ["full-invite", "This workspace has no room for another member."],
  ] as const) {
    await page.goto(`/invite/${token}`);
    await page.getByRole("button", { name: "Join workspace" }).click();
    await expect(page.getByTestId("invite-error")).toContainText(text);
  }
});

test("share links, /share and /invite are clean for axe", async ({ page, signedIn }) => {
  void signedIn;
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of [links, "/invite/join-invited", "/share/share-token-open"]) {
      await page.goto(path);
      await expectAxeClean(page);
      await expectNoSidewaysScroll(page);
    }
  }
});

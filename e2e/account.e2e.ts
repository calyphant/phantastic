import { signedInUser, superadmin } from "#lib/testing/api/fixtures/users.ts";
import { expectAxeClean, expectNoSidewaysScroll, WIDTHS } from "./axe.ts";
import { PASSWORD } from "./mock-api/handlers.ts";
import { expect, resetMock, signIn, test } from "./fixtures/session.ts";

// The account pages (task 37): an edit saved on each, the security forms, and deleting the
// account behind its typed confirmation.

test.beforeEach(async ({ request }) => resetMock(request));

test("profile: a new name is saved and the header shows it", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto("/account/profile");
  const form = page.getByTestId("profile-form");
  await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();
  await form.getByLabel("Name").fill("Ada King");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("Saved.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Account menu for Ada King" })).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("profile-form").getByLabel("Name")).toHaveValue("Ada King");
});

test("security: the password and email forms start closed and Cancel closes them", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto("/account/security");
  // Each opener is a native <summary>: a disclosure that also works without JavaScript.
  await expect(page.getByTestId("password-form")).toBeHidden();
  await expect(page.getByTestId("email-form")).toBeHidden();
  const opener = page.locator("summary", { hasText: "Change password" });
  await opener.click();
  const form = page.getByTestId("password-form");
  await expect(form).toBeVisible();
  // Opening moves focus into the form, past the hidden username field.
  await expect(form.locator("#pw-old_password")).toBeFocused();
  await form.locator("#pw-old_password").fill("draft");
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(form).toBeHidden();
  await expect(opener).toBeFocused();
  // The draft went with it.
  await opener.click();
  await expect(form.locator("#pw-old_password")).toHaveValue("");
});

test("security: without the page's script the form opens and an error keeps it open", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  await signIn(context.request, baseURL!);
  const page = await context.newPage();
  await page.goto("/account/security");
  await page.locator("summary", { hasText: "Change password" }).click();
  const form = page.getByTestId("password-form");
  await form.locator("#pw-old_password").fill("not my password");
  await form.locator("#pw-new_password").fill("Tr1cky#Horse9!");
  await form.locator("#pw-confirm").fill("Tr1cky#Horse9!");
  await form.locator("button[type=submit]").click();
  // The server renders the page again; the form it answered starts open, with the error.
  await expect(form).toBeVisible();
  await expect(form.getByText("That is not your current password.")).toBeVisible();
  await context.close();
});

test("security: a wrong current password is a field error, not a sign-out", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto("/account/security");
  await page.locator("summary", { hasText: "Change password" }).click();
  const form = page.getByTestId("password-form");
  await form.locator("#pw-old_password").fill("not my password");
  await form.locator("#pw-new_password").fill("Tr1cky#Horse9!");
  await form.locator("#pw-confirm").fill("Tr1cky#Horse9!");
  await form.getByRole("button", { name: "Change password" }).click();
  await expect(form.getByText("That is not your current password.")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/account/security");
});

test("security: a mismatch is caught in the browser", async ({ page, signedIn }) => {
  void signedIn;
  let posted = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/account/security")) posted++;
  });
  await page.goto("/account/security");
  await page.locator("summary", { hasText: "Change password" }).click();
  const form = page.getByTestId("password-form");
  await form.locator("#pw-old_password").fill(PASSWORD);
  await form.locator("#pw-new_password").fill("Tr1cky#Horse9!");
  await form.locator("#pw-confirm").fill("Tr1cky#Horse8!");
  await form.getByRole("button", { name: "Change password" }).click();
  await expect(form.getByText("The passwords do not match.")).toBeVisible();
  expect(posted).toBe(0);
});

test("security: changing the password keeps this tab signed in", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto("/account/security");
  await page.locator("summary", { hasText: "Change password" }).click();
  const form = page.getByTestId("password-form");
  await form.locator("#pw-old_password").fill(PASSWORD);
  await form.locator("#pw-new_password").fill("Tr1cky#Horse9!");
  await form.locator("#pw-confirm").fill("Tr1cky#Horse9!");
  await form.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText(/Password changed/)).toBeVisible();
  // A finished change closes the form again.
  await expect(form).toBeHidden();
  await page.goto("/account/profile");
  expect(new URL(page.url()).pathname).toBe("/account/profile");
});

test("security: an email change sends a link and the address stays", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto("/account/security");
  await page.locator("summary", { hasText: "Change email" }).click();
  const form = page.getByTestId("email-form");
  await form.getByLabel("New email").fill("ada.new@example.com");
  await form.locator("#pw-current_password").fill(PASSWORD);
  await form.getByRole("button", { name: "Send confirmation link" }).click();
  await expect(page.getByText(/confirmation link is on its way/)).toBeVisible();
  await expect(form).toBeHidden();
  await expect(page.getByText(`You sign in as ${signedInUser.email}`)).toBeVisible();
});

test("security: sign out everywhere ends this session too", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto("/account/security");
  await page.getByRole("button", { name: "Sign out everywhere" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Sign out everywhere" }).click();
  await page.waitForURL("**/login**");
  await page.goto("/workspaces");
  expect(new URL(page.url()).pathname).toBe("/login");
});

test("delete: the sole owner of a workspace is told which, and stays", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto("/account/security");
  await page.getByRole("button", { name: "Delete my account" }).click();
  const dialog = page.getByRole("alertdialog");
  const confirm = dialog.getByRole("button", { name: "Delete my account" });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("textbox").fill(signedInUser.email.toUpperCase());
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("textbox").fill(` ${signedInUser.email}`);
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("textbox").fill(signedInUser.email);
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(dialog.getByTestId("delete-blocked")).toContainText("Owner workspace");
  expect(new URL(page.url()).pathname).toBe("/account/security");
});

test("delete: an account that owns nothing is deleted and signed out", async ({
  page,
  baseURL,
}) => {
  await signIn(page.request, baseURL!, superadmin.email);
  await page.goto("/account/security");
  await page.getByRole("button", { name: "Delete my account" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("textbox").fill(superadmin.email);
  await dialog.getByRole("button", { name: "Delete my account" }).click();
  await page.waitForURL("**/login**");
});

test("delete: the dialog holds while the delete is in flight, since it cannot be called back", async ({
  page,
  baseURL,
}) => {
  await signIn(page.request, baseURL!, superadmin.email);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/v1/users/me", async (route) => {
    if (route.request().method() !== "DELETE") return route.fallback();
    await held;
    return route.fulfill({ response: await route.fetch() });
  });
  await page.goto("/account/security");
  await page.getByRole("button", { name: "Delete my account" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("textbox").fill(superadmin.email);
  await dialog.getByRole("button", { name: "Delete my account" }).click();
  await expect(dialog.getByTestId("confirm-locked")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  release();
  await page.waitForURL("**/login**");
});

test("preferences: only the changed keys are sent, and the theme applies at once", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto("/account/preferences");
  const save = page.getByRole("button", { name: "Save preferences" });
  await expect(save).toBeDisabled();
  await page.getByLabel("Dark").check();
  await page.getByTestId("pref-platform_updates").click();
  await save.click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(save).toBeDisabled();
  // What the server holds now: the two changes, and every other key as it was. The body itself
  // is checked in preferences.spec.ts (only the changed keys go).
  const saved = (await (await page.request.get("/api/v1/users/me/preferences")).json()) as {
    theme: string;
    show_row_counts: boolean;
    notifications: Record<string, boolean>;
  };
  expect(saved.theme).toBe("dark");
  expect(saved.notifications.platform_updates).toBe(true);
  expect(saved.notifications.email).toBe(true);
  expect(saved.show_row_counts).toBe(true);
  await page.reload();
  await expect(page.getByLabel("Dark")).toBeChecked();
});

test("api keys: revoke one, and an expired key is marked", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto("/account/api-keys");
  const rows = page.getByTestId("key-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({ hasText: "Old laptop" })).toContainText("Expired");
  await page.getByRole("button", { name: "Revoke CI deploys" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  await expect(rows).toHaveCount(2);
  await expect(page.getByText("CI deploys was revoked.")).toBeVisible();
});

test("api keys: revoke all clears every active key and keeps the session signed in", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto("/account/api-keys");
  await expect(page.getByTestId("key-row")).toHaveCount(3);
  await page.getByRole("button", { name: "Revoke all keys" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("3 active keys across workspaces");
  await expect(dialog).toContainText("Your signed-in sessions stay active.");
  await dialog.getByRole("button", { name: "Revoke all keys" }).click();
  await expect(page.getByText("3 API keys were revoked.")).toBeVisible();
  await expect(page.getByText("No API keys")).toBeVisible();
  await expect(page.getByRole("button", { name: "Revoke all keys" })).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "API keys" })).toBeVisible();
  await expect(page.getByText("No API keys")).toBeVisible();
});

for (const width of WIDTHS) {
  test(`every account page passes axe at ${width} px`, async ({ page, signedIn }) => {
    void signedIn;
    await page.setViewportSize({ width, height: 900 });
    for (const path of [
      "/account/profile",
      "/account/security",
      "/account/preferences",
      "/account/api-keys",
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoSidewaysScroll(page);
      await expectAxeClean(page);
    }
  });
}

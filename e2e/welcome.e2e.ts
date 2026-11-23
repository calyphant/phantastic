import { onboardingIncomplete } from "#lib/testing/api/fixtures/users.ts";
import { expectAxeClean } from "./axe.ts";
import { PASSWORD } from "./mock-api/handlers.ts";
import { expect, resetMock, signIn, test } from "./fixtures/session.ts";

// The first run (task 23): sign-in lands on /welcome, Done early names the open step, Later keeps
// /welcome for next time, and Done after the name ends the first run.

test.beforeEach(async ({ request }) => resetMock(request));

test("sign-in lands an unfinished person on /welcome", async ({ page }) => {
  await page.goto("/login");
  await page.fill("#f-email", onboardingIncomplete.email);
  await page.fill("#pw-password", PASSWORD);
  await page.click("button[type=submit]");
  await page.waitForURL("**/welcome");
  await expect(page.getByRole("heading", { name: "Welcome to Calyphant" })).toBeVisible();
  await expectAxeClean(page);
});

test("Done before the name is saved goes to the name step", async ({ page, baseURL }) => {
  await signIn(page.request, baseURL!, onboardingIncomplete.email);
  await page.goto("/welcome");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByText("Finish this step first: Your name.")).toBeVisible();
  await expect(page.locator("#step-name")).toBeFocused();
  expect(new URL(page.url()).pathname).toBe("/welcome");
});

test("Later leaves, and the next visit comes back", async ({ page, baseURL }) => {
  await signIn(page.request, baseURL!, onboardingIncomplete.email);
  await page.goto("/welcome");
  await page.getByRole("button", { name: "Later" }).click();
  // The guard still holds an unfinished first run on /welcome.
  await page.waitForURL("**/welcome");
  await page.goto("/workspaces");
  expect(new URL(page.url()).pathname).toBe("/welcome");
});

test("a saved name shows in the header at once", async ({ page, baseURL }) => {
  await signIn(page.request, baseURL!, onboardingIncomplete.email);
  await page.goto("/welcome");
  await page.getByLabel("Name").fill("Renamed Person");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("name-done")).toBeVisible();
  await expect(page.getByRole("button", { name: "Account menu for Renamed Person" })).toBeVisible();
});

test("saving the name, then Done, ends the first run", async ({ page, baseURL }) => {
  await signIn(page.request, baseURL!, onboardingIncomplete.email);
  await page.goto("/welcome");
  await page.getByLabel("Name").fill("Nia Okafor");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("name-done")).toBeVisible();
  await expect(page.locator('[data-step="name"]')).toHaveAttribute("data-done", "true");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.waitForURL("**/workspaces");
  await page.goto("/welcome");
  expect(new URL(page.url()).pathname).toBe("/workspaces");
});

test("choosing a platform picture and refusing a wrong file", async ({ page, baseURL }) => {
  await signIn(page.request, baseURL!, onboardingIncomplete.email);
  await page.goto("/welcome");
  await page.getByRole("button", { name: "Tide" }).click();
  await expect(page.getByRole("button", { name: "Tide" })).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("avatar-file").setInputFiles({
    name: "notes.gif",
    mimeType: "image/gif",
    buffer: Buffer.from("GIF89a"),
  });
  await expect(page.getByTestId("avatar-error")).toHaveText("Use a JPEG, PNG or WebP image.");
  await page.getByTestId("avatar-file").setInputFiles({
    name: "huge.png",
    mimeType: "image/png",
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
  });
  await expect(page.getByTestId("avatar-error")).toHaveText("That file is larger than 5 MB.");
  await page.getByTestId("avatar-file").setInputFiles({
    name: "me.png",
    mimeType: "image/png",
    buffer: Buffer.from("89504e470d0a1a0a", "hex"),
  });
  await expect(page.getByRole("button", { name: "Remove custom picture" })).toBeVisible();
  await page.getByRole("button", { name: "Remove custom picture" }).click();
  await expect(page.getByRole("button", { name: "Remove custom picture" })).toHaveCount(0);
});

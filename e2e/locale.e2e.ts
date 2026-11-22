import { expect, test, type Page } from "@playwright/test";

/**
 * Open the language popup (labelled in the page's own language) and pick a language. The button is
 * server rendered and clickable before the page hydrates, and a click that early opens nothing,
 * so the click is retried until the popup is there (archive entry `e2e-click-before-hydration.md`).
 */
async function chooseLanguage(page: Page, name: string) {
  const item = page.getByRole("menuitem", { name });
  await expect(async () => {
    await page.getByRole("button", { name: /(Change language|Sprache ändern)$/ }).click();
    await expect(item).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await item.click();
}

test("the page is English by default and the document language says so", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(
    page.getByRole("heading", {
      name: "The PostgreSQL workspace for teams that move fast and break nothing",
    })
  ).toBeVisible();
});

test("the switcher moves to the German URL and translates server rendered text", async ({
  page,
}) => {
  await page.goto("/");
  await chooseLanguage(page, "Deutsch");

  await expect(page).toHaveURL(/\/de\/?$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(
    page.getByRole("heading", {
      name: "Der PostgreSQL-Arbeitsplatz für Teams, die schnell sind und nichts kaputt machen",
    })
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "DE, Deutsch. Sprache ändern" })).toHaveText("DE");
});

test("a deep link keeps its page when the language changes", async ({ page }) => {
  await page.goto("/about");
  await chooseLanguage(page, "Deutsch");
  await expect(page).toHaveURL(/\/de\/about\/?$/);
  await chooseLanguage(page, "English");
  await expect(page).toHaveURL(/\/about\/?$/);
  await expect(page).not.toHaveURL(/\/de\//);
});

test("an unknown page renders the translated not-found view", async ({ page }) => {
  const response = await page.goto("/de/does-not-exist");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Seite nicht gefunden" })).toBeVisible();
});

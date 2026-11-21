import { expect, test, type Page } from "@playwright/test";

/** Open the language popup (labelled in the page's own language) and pick a language. */
async function chooseLanguage(page: Page, name: string) {
  await page.getByRole("button", { name: /(Change language|Sprache ändern)$/ }).click();
  await page.getByRole("menuitem", { name }).click();
}

test("the page is English by default and the document language says so", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { name: "Build from here" })).toBeVisible();
});

test("the switcher moves to the German URL and translates server rendered text", async ({
  page,
}) => {
  await page.goto("/");
  await chooseLanguage(page, "Deutsch");

  await expect(page).toHaveURL(/\/de\/?$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.getByRole("heading", { name: "Hier weiterbauen" })).toBeVisible();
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

test("a message plural rule follows the language", async ({ page }) => {
  await page.goto("/de");
  const count = page.getByTestId("count");
  await expect(count).toHaveText("2 Einträge");
  await page.getByRole("button", { name: "−" }).click();
  await expect(count).toHaveText("1 Eintrag");
});

test("an unknown page renders the translated not-found view", async ({ page }) => {
  const response = await page.goto("/de/does-not-exist");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Seite nicht gefunden" })).toBeVisible();
});

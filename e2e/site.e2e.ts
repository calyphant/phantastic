import { expect, test } from "@playwright/test";

// A link preview is built from the server's HTML alone, with no scripts run. Each public page must
// carry its own share tags, ahead of any inline script, or a scraper reads the script as the page
// (archive entry `share-preview-shows-theme-script.md`).

const TAGS = [
  'property="og:title"',
  'property="og:description"',
  'property="og:image"',
  'property="og:url"',
  'name="twitter:card"',
  'name="description"',
];

for (const [path, title] of [
  ["/", "Calyphant, the PostgreSQL workspace"],
  ["/de", "Calyphant, der PostgreSQL-Arbeitsplatz"],
  ["/product", "Product | Calyphant"],
  ["/product/migrations", "Migrations | Calyphant"],
  ["/de/product/migrations", "Migrationen | Calyphant"],
  ["/product/security", "Security | Calyphant"],
  ["/pricing", "Pricing | Calyphant"],
  ["/privacy", "Privacy policy | Calyphant"],
  ["/terms", "Terms of service | Calyphant"],
] as const) {
  test(`the page at ${path} gives link previews its own words and image`, async ({ request }) => {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    const html = await response.text();
    const head = html.slice(0, html.indexOf("</head>"));
    const firstScript = head.indexOf("<script");

    for (const tag of TAGS) {
      const at = head.indexOf(tag);
      expect(at, `${tag} is in the head`).toBeGreaterThan(-1);
      expect(at, `${tag} comes before the first inline script`).toBeLessThan(firstScript);
    }
    expect(head).toContain(`property="og:title" content="${title}"`);

    // The image URL is absolute, because the share surface fetches it, and it serves a PNG.
    const image = /property="og:image" content="([^"]+)"/.exec(head)?.[1] ?? "";
    expect(image).toMatch(/^https?:\/\//);
    const picture = await request.get(image);
    expect(picture.status()).toBe(200);
    expect(picture.headers()["content-type"]).toBe("image/png");
  });
}

test("a product domain the site does not have is a 404", async ({ request }) => {
  const response = await request.get("/product/spreadsheets");
  expect(response.status()).toBe(404);
});

test("the pricing page carries its prices in the server's HTML", async ({ request }) => {
  const html = await (await request.get("/pricing")).text();
  for (const text of [
    "Explorer",
    "Team",
    "Business",
    "Enterprise",
    "$39",
    "$149",
    "From $499",
    // The comparison is folded away, but its rows are in the HTML from the start.
    "Compare every limit",
    "Emergency force-rewind",
  ]) {
    expect(html, text).toContain(text);
  }
});

test("the product menu opens on hover and leads to a domain page", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  // Hover again until the menu answers: a hover before hydration opens nothing (archive entry
  // `e2e-click-before-hydration.md`).
  const backups = page.getByRole("link", { name: /Backups/ }).first();
  await expect(async () => {
    await page.mouse.move(0, 400);
    await page.getByRole("button", { name: "Product" }).hover();
    await expect(backups).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await backups.click();
  await expect(page).toHaveURL(/\/product\/backups$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Backups you own, and know will come back" })
  ).toBeVisible();
});

test("the mobile menu opens from the header and leads to a product page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const product = page.getByRole("dialog").getByRole("button", { name: "Product" });
  await expect(async () => {
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(product).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await product.click();
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined))
    )
  );
  await page.getByRole("dialog").getByRole("link", { name: "Security" }).first().click();
  await expect(page).toHaveURL(/\/product\/security$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

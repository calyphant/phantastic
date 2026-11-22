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
] as const) {
  test(`the home page at ${path} gives link previews its own words and image`, async ({
    request,
  }) => {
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

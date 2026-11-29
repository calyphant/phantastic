import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Phase 4 task 62 (D22): downloads through the console's own export route.

const MOCK = "http://localhost:4174";
const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const gridPath = `/w/${WS}/c/${CONN}/tables/public/users`;

test.beforeEach(async ({ request }) => resetMock(request));

test("downloads the whole table as CSV and as JSON", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(gridPath);
  await page.getByTestId("export-menu").click();
  const [csv] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("export-csv").click(),
  ]);
  expect(csv.suggestedFilename()).toBe("users.csv");
  const text = await (await csv.createReadStream()).toArray();
  expect(Buffer.concat(text).toString()).toContain("ada@example.com");

  await page.getByTestId("export-menu").click();
  const [json] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("export-json").click(),
  ]);
  expect(json.suggestedFilename()).toBe("users.json");
});

test("splits a table over the plan's cap into windows named by their rows", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await request.post(`${MOCK}/__mock/tables/export-cap`, { data: { cap: 2 } });
  await page.goto(gridPath);
  await page.getByTestId("export-menu").click();
  const windows = page.getByTestId("export-csv-window");
  await expect(windows).toHaveText(["Rows 1 to 2", "Rows 3 to 3"]);
  const [second] = await Promise.all([page.waitForEvent("download"), windows.nth(1).click()]);
  expect(second.suggestedFilename()).toBe("users_3-3.csv");
  const body = Buffer.concat(await (await second.createReadStream()).toArray()).toString();
  expect(body).toContain("linus@example.com");
  expect(body).not.toContain("ada@example.com");
});

test("offers no export to a guest, and the route refuses one", async ({ page }) => {
  await page.goto("/share/share-token-open");
  await page.getByRole("button", { name: "Open shared workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${WS}$`));
  await page.goto(gridPath);
  await expect(page.getByRole("grid", { name: /^Rows of / })).toBeVisible();
  await expect(page.getByTestId("export-menu")).toHaveCount(0);
  const answer = await page.request.get(`${gridPath}/export/csv?offset=0&limit=10`, {
    headers: { "sec-fetch-site": "same-origin" },
    maxRedirects: 0,
  });
  expect(answer.status()).toBe(303);
});

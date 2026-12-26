import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";
import { slidePanel } from "./migrations-shared.ts";

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const QUERY_PATH = `/w/${WS}/c/${CONN}/query`;
const MOCK_API_URL = process.env.MOCK_API_URL ?? "http://localhost:4174";

test.beforeEach(async ({ request }) => resetMock(request));

test("opens AI panel via SlidePanelHost, streams NL->SQL, shows quota and tabs, and exposes AI tab on /migrations/new", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(QUERY_PATH);
  await page.getByRole("button", { name: "AI", exact: true }).click();
  const panel = slidePanel(page);
  await expect(panel).toBeVisible();
  await expect(panel.getByText(/88 of 100 left today/)).toBeVisible();
  await panel.getByLabel("Describe the SQL you need").fill("list users");
  await panel.getByRole("button", { name: "Generate SQL" }).click();
  await expect(panel.getByText("SELECT id FROM public.users;")).toBeVisible();
  await expectAxeClean(page);

  await page.goto(`/w/${WS}/c/${CONN}/migrations/new`);
  await expect(page.getByRole("tab", { name: "AI" })).toBeVisible();
  await page.getByRole("tab", { name: "AI" }).click();
  await expect(page.getByTestId("new-migration-ai-tab")).toBeVisible();
});

test("hides all AI UI when status reports available: false", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const res = await request.post(`${MOCK_API_URL}/__mock/ai`, {
    data: { status: { available: false, chat_enabled: false } },
  });
  expect(res.status()).toBe(204);

  await page.goto(QUERY_PATH);
  await expect(page.getByRole("button", { name: "AI", exact: true })).toHaveCount(0);

  await page.goto(`/w/${WS}/c/${CONN}/migrations/new`);
  await expect(page.getByRole("tab", { name: "AI" })).toHaveCount(0);
});

test("hides Chat tab without probing /chat/* when chat_enabled is false", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const res = await request.post(`${MOCK_API_URL}/__mock/ai`, {
    data: { status: { available: true, chat_enabled: false } },
  });
  expect(res.status()).toBe(204);

  const chatRequests: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/ai/") && req.url().includes("/chat/")) {
      chatRequests.push(req.url());
    }
  });

  await page.goto(QUERY_PATH);
  await page.getByRole("button", { name: "AI", exact: true }).click();
  const panel = slidePanel(page);
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("tab", { name: "Chat" })).toHaveCount(0);
  expect(chatRequests).toEqual([]);
});

test("runs optimize, structured and streamed context tasks, chat lifecycle, and schema-change dry-run preview", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(QUERY_PATH);
  await page
    .locator('[data-slot="sql-editor"] [contenteditable="true"]')
    .fill("SELECT * FROM public.orders WHERE user_id = 1;");
  await page.getByRole("button", { name: "AI", exact: true }).click();
  const panel = slidePanel(page);
  await expect(panel).toBeVisible();

  await panel.getByRole("button", { name: "Optimize query" }).click();
  await expect(panel.getByText("Suggested indexes")).toBeVisible();
  await expect(panel.getByText(/idx_orders_user_id/)).toBeVisible();

  await panel.getByRole("button", { name: "Analyze results" }).click();
  await expect(panel.getByText("Revenue grew steadily across the period.")).toBeVisible();

  await panel.getByRole("button", { name: "Stream analysis" }).click();
  await expect(panel.getByText("Streaming task analysis.")).toBeVisible();

  await panel.getByRole("tab", { name: "Chat" }).click();
  await panel.getByRole("button", { name: "New chat" }).click();
  await panel.getByPlaceholder("Ask a follow-up question…").fill("Explain seq scans");
  await panel.getByRole("button", { name: "Send" }).click();
  await expect(panel.getByText("Mock AI reply.")).toBeVisible();
  await panel.getByRole("button", { name: "Delete chat" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Delete chat" }).click();
  await expect(confirm).toBeHidden();

  await panel.getByRole("tab", { name: "Changes" }).click();
  await panel.getByLabel("Table").fill("users");
  await panel.getByLabel("Column").fill("nickname");
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(
    panel.getByText(/ALTER TABLE public\.users ADD COLUMN nickname text;/)
  ).toBeVisible();
});

test("passes axe with AI panel open across 390, 900, and 1440 viewports", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 900, height: 900 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(QUERY_PATH);
    await page.getByRole("button", { name: "AI", exact: true }).click();
    await expect(slidePanel(page)).toBeVisible();
    await expectAxeClean(page);
  }
});

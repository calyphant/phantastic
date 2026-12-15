import { signedInUser } from "#lib/testing/api/fixtures/users.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean, expectNoSidewaysScroll, WIDTHS } from "./axe.ts";
import { PASSWORD } from "./mock-api/handlers.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// The workspace board (tasks 14 to 21) and the Phase 1 legs that close here: Enter from
// `/workspaces`, sign-in landing on the last-used workspace, and the guard for a non-member and a
// malformed id.

test.beforeEach(async ({ request }) => resetMock(request));

const SHOTS = process.env.BOARD_SHOTS;

test.use({ deviceScaleFactor: SHOTS ? 2 : 1 });

const board = (id: string) => `/w/${id}`;

test("an owner sees every card, with the exact count and 'and N more'", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(board(workspaces.owner.id));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(workspaces.owner.name);
  const attention = page.getByTestId("card-attention");
  await expect(attention.getByTestId("summary-count")).toHaveText("23");
  await expect(attention.getByTestId("summary-more")).toHaveText("and 3 more");
  // A backup whose connection is not in the list is named Unknown, never left blank (D13).
  await expect(page.getByTestId("card-backups")).toContainText("Production");
  await expect(page.getByTestId("card-backups")).toContainText("Unknown");
  const usage = page.getByTestId("card-usage");
  await expect(usage.getByTestId("usage-connections")).toContainText("3 of 10");
  await expect(usage.getByTestId("usage-members")).toContainText("4 of 5");
  await expect(usage.getByTestId("usage-storage-managed")).toBeVisible();
  await expect(usage.getByTestId("usage-ai")).toContainText("1,840");
  await expect(page.getByTestId("card-members").getByTestId("pending-invites")).toHaveText(
    "2 pending invitations"
  );
  await expect(page.getByTestId("card-activity")).toContainText("Added the connection Production");
});

test("the approvals card shows the pending count from the summary and reads no approval-requests route (task 80)", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await page.goto(board(workspaces.owner.id));
  const approvals = page.getByTestId("card-approvals");
  await expect(approvals.getByTestId("summary-count")).toHaveText("1");
  await expect(approvals).toContainText("Production");
  expect(asked.filter((p) => p.includes("approval-requests"))).toEqual([]);
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/64-board-approvals.png` });
});

test("a viewer sees no storage, AI credits, invites or activity (D1)", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(board(workspaces.viewer.id));
  await expect(page.getByTestId("card-usage").getByTestId("usage-members")).toBeVisible();
  await expect(page.locator("[data-testid^=usage-storage]")).toHaveCount(0);
  await expect(page.getByTestId("usage-ai")).toHaveCount(0);
  await expect(page.getByTestId("pending-invites")).toHaveCount(0);
  await expect(page.getByTestId("card-activity")).toHaveCount(0);
});

test("a failing summary shows an error with Retry while the other cards render", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  // The server read and the browser read both fail; nothing is ever shown as zero.
  const fail = (on: boolean) =>
    page.request.post("http://localhost:4174/__mock/fail", {
      data: { path: "/api/v1/connections/summary", on },
    });
  await fail(true);
  await page.goto(board(workspaces.owner.id));
  const attention = page.getByTestId("card-attention");
  // A 5xx read is retried twice with backoff before the card says so.
  await expect(attention.getByRole("button", { name: "Try again" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(attention.getByTestId("summary-count")).toHaveCount(0);
  await expect(page.getByTestId("card-usage").getByTestId("usage-connections")).toBeVisible();
  await expect(page.getByTestId("card-members")).toContainText("Ada Lovelace");
  await fail(false);
  await attention.getByRole("button", { name: "Try again" }).click();
  await expect(attention.getByTestId("summary-count")).toHaveText("23");
});

test("a guest sees the roster only, never the summary or plan usage", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await page.goto("/share/share-token-open");
  await page.getByRole("button", { name: "Open shared workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspaces.owner.id}$`));
  await expect(page.getByTestId("card-members")).toBeVisible();
  await expect(page.getByTestId("card-attention")).toHaveCount(0);
  await expect(page.getByTestId("card-usage")).toHaveCount(0);
  expect(asked.filter((p) => /summary|limits|ai-credits|storage/.test(p))).toEqual([]);
});

test("Enter on /workspaces opens the board", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto("/workspaces");
  await page.getByRole("button", { name: `Enter ${workspaces.editor.name}` }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspaces.editor.id}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(workspaces.editor.name);
});

async function signInThroughForm(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(signedInUser.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("sign-in lands on the last-used workspace, and on /workspaces when it is stale (D5)", async ({
  page,
  baseURL,
}) => {
  await page
    .context()
    .addCookies([{ name: "caly_last_ws", value: workspaces.admin.id, url: baseURL! }]);
  await signInThroughForm(page);
  await expect(page).toHaveURL(new RegExp(`/w/${workspaces.admin.id}$`));

  await page.context().clearCookies();
  await page
    .context()
    .addCookies([
      { name: "caly_last_ws", value: "ffffffff-ffff-4fff-8fff-ffffffffffff", url: baseURL! },
    ]);
  await signInThroughForm(page);
  await expect(page).toHaveURL(/\/workspaces$/);
});

test("entering a workspace remembers it for the next sign-in", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(board(workspaces.viewer.id));
  const cookie = (await page.context().cookies()).find((c) => c.name === "caly_last_ws");
  expect(cookie?.value).toBe(workspaces.viewer.id);
  expect(cookie?.httpOnly).toBe(true);
});

test("the board is clean for axe at both widths", async ({ page, signedIn }) => {
  void signedIn;
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(board(workspaces.owner.id));
    await expect(page.getByTestId("card-attention").getByTestId("summary-count")).toBeVisible();
    await expectAxeClean(page);
    await expectNoSidewaysScroll(page);
  }
});

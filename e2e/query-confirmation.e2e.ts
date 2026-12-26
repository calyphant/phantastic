import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const QUERY_PATH = `/w/${WS}/c/${CONN}/query`;
const MOCK_API_URL = process.env.MOCK_API_URL ?? "http://localhost:4174";

test.beforeEach(async ({ request }) => resetMock(request));

test("confirms DELETE with typed confirm, keeps token out of URL/storage, and keeps reads working after 503", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(QUERY_PATH);
  const editor = page.locator('[data-slot="sql-editor"] [contenteditable="true"]');

  await editor.fill("UNAVAILABLE");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Changes and DDL are paused")).toBeVisible();

  await editor.fill("SELECT 1;");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("2 rows")).toBeVisible();

  await editor.fill("DELETE FROM public.users;");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  expect(page.url()).not.toContain("e2e-del-token");
  const storageDump = await page.evaluate(() =>
    JSON.stringify({ ...sessionStorage, ...localStorage })
  );
  expect(storageDump).not.toContain("e2e-del-token");

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Editing SQL drops any prior token; re-running sends no confirm_token and asks fresh.
  const readExecuteBodies = async () =>
    (
      (await (await page.request.get(`${MOCK_API_URL}/__mock/query`)).json()) as {
        executeBodies: Array<{ sql: string; confirm_token?: string | null }>;
      }
    ).executeBodies;

  await editor.fill("DELETE FROM public.users WHERE id = 1;");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(dialog).toBeVisible();
  let bodies = await readExecuteBodies();
  expect(bodies[bodies.length - 1]?.confirm_token ?? null).toBeNull();

  // CONFIRMATION_INVALID reopens the dialog with a fresh token and does not auto-resend.
  const expireRes = await page.request.post(`${MOCK_API_URL}/__mock/query`, {
    data: { expireNextConfirm: true },
  });
  expect(expireRes.status()).toBe(204);

  const countBeforeConfirm = bodies.length;
  await dialog.getByRole("textbox", { name: "Type CONFIRM to confirm" }).fill("CONFIRM");
  await dialog.getByRole("button", { name: "Run", exact: true }).click();
  await expect(dialog.getByText("Earlier confirmation expired", { exact: true })).toBeVisible();
  bodies = await readExecuteBodies();
  expect(bodies.length).toBe(countBeforeConfirm + 1);
  expect(bodies[bodies.length - 1]?.confirm_token).toBe("e2e-del-token");

  await dialog.getByRole("textbox", { name: "Type CONFIRM to confirm" }).fill("CONFIRM");
  await dialog.getByRole("button", { name: "Run", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("2 rows")).toBeVisible();
  bodies = await readExecuteBodies();
  expect(bodies[bodies.length - 1]?.confirm_token).toBe("e2e-fresh-token");
});

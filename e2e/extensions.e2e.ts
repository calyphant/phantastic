import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Phase 5 tasks 81 to 84 and 87: the extensions catalogue, and enabling and removing one through
// its three calls (preview, submit asking for confirmation, the confirmed submit).

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const page_ = `/w/${WS}/c/${CONN}/extensions`;
const SHOTS = process.env.SCHEMA_SHOTS;

test.beforeEach(async ({ request }) => resetMock(request));

test("lists the catalogue with its counts and the uncurated entry as it arrives", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(page_);
  await expect(page.getByTestId("extension-counts")).toContainText("2 installed of 4 available");
  await expect(page.getByTestId("extension-pg_custom_thing")).toContainText(
    "Not reviewed by Calyphant"
  );
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Extensions", exact: true })).toHaveAttribute(
    "aria-current",
    "page"
  );
  await page.getByRole("radio", { name: "Installed", exact: true }).click();
  await expect(page.getByTestId("extension-vector")).toHaveCount(0);
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/17-extensions.png`, fullPage: true });
});

test("enables vector through preview, confirmation and the confirmed submit", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(page_);
  await page.getByTestId("extension-action-vector").click();
  const panel = page.getByRole("complementary");
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("CREATE EXTENSION IF NOT EXISTS vector SCHEMA public");
  await panel.getByRole("button", { name: "Apply now" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await expect(async () => {
    const typed = dialog.getByRole("textbox", { name: /^Type / });
    if ((await typed.count()) > 0) await typed.fill("vector");
    await expect(dialog.getByRole("button", { name: "Confirm change" })).toBeEnabled({
      timeout: 1000,
    });
  }).toPass();
  await dialog.getByRole("button", { name: "Confirm change" }).click();
  await expect(panel).toContainText("Change applied");
  await expect(page.getByTestId("extension-counts")).toContainText("3 installed of 4 available");
});

test("removes an extension with cascade off unless chosen", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(page_);
  await page.getByTestId("extension-action-plpgsql").click();
  const panel = page.getByRole("complementary");
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("DROP EXTENSION plpgsql;");
  await panel.getByLabel("Also remove dependent objects").check();
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("DROP EXTENSION plpgsql CASCADE;");
});

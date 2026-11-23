import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean, expectNoSidewaysScroll, WIDTHS } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Settings (tasks 35 to 45).

test.beforeEach(async ({ request }) => resetMock(request));

const general = (id: string) => `/w/${id}/settings/general`;
const PEM = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n";

test("/settings opens on General", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${workspaces.owner.id}/settings`);
  await expect(page).toHaveURL(/\/settings\/general$/);
  await expect(page.getByRole("link", { name: "General" })).toHaveAttribute("aria-current", "page");
});

test("rename, including a name that does not change", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(general(workspaces.owner.id));
  const name = page.getByLabel("Name", { exact: true });
  await name.fill("   ");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Enter a name.")).toBeVisible();
  await name.fill(workspaces.owner.name);
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("No change: the name was already that.")).toBeVisible();
  await name.fill("Renamed workspace");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Workspace renamed to Renamed workspace.")).toBeVisible();
  // The shell's name comes from the layout, which the rename reloads.
  await page.goto(`/w/${workspaces.owner.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Renamed workspace");
});

test("a subdomain is confirmed first, refused for the tier, taken, then set and locked", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(general(workspaces.owner.id));
  // The subdomain cannot be changed once set (C39): the form asks before it sends anything.
  const form = page.getByRole("main");
  const set = async () => {
    await form.getByRole("button", { name: "Set subdomain" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("It cannot be changed afterwards without support.");
    await dialog.getByRole("button", { name: "Set subdomain" }).click();
    await expect(dialog).toHaveCount(0);
  };
  await form.getByRole("button", { name: "Set subdomain" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Choose for me");
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByTestId("subdomain-current")).toHaveCount(0);

  await page.getByLabel("Use my own label").check();
  const label = page.getByLabel("Label", { exact: true });
  await label.fill("lowtier");
  await set();
  await expect(
    page.getByText("Subdomains are available on the Team plan and above.")
  ).toBeVisible();
  await label.fill("taken");
  await set();
  await expect(page.getByText("That subdomain is taken. Try another.")).toBeVisible();
  await label.fill("acme");
  await set();
  await expect(page.getByTestId("subdomain-current")).toContainText("acme");
  await expect(page.getByText("Contact support to change it.")).toBeVisible();
  await expect(form.getByRole("button", { name: "Set subdomain" })).toHaveCount(0);
});

test("the default schema is set and cleared; a viewer only reads it", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(general(workspaces.owner.id));
  const field = page.getByRole("textbox", { name: "Default schema" });
  await field.fill("bad-name");
  await page.getByRole("button", { name: "Save schema" }).click();
  await expect(page.getByText("Use 1 to 63 letters, digits or underscores.")).toBeVisible();
  await field.fill("app");
  await page.getByRole("button", { name: "Save schema" }).click();
  await expect(page.getByText("Default schema saved.")).toBeVisible();
  await page.getByRole("button", { name: "Use the default" }).click();
  await expect(page.getByText("Back to public (default).")).toBeVisible();
  await page.goto(general(workspaces.viewer.id));
  await expect(page.getByTestId("default-schema")).toHaveText("public (default)");
  await expect(page.getByRole("button", { name: "Delete workspace" })).toHaveCount(0);
});

test("a sole owner cannot leave and is pointed to transfer and delete", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(general(workspaces.owner.id));
  await page.getByRole("button", { name: "Leave", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Leave" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("only owner");
  await page.keyboard.press("Escape");
  const sole = page.getByTestId("sole-owner");
  await expect(sole.getByRole("link", { name: "Transfer ownership" })).toBeVisible();
  await expect(sole.getByRole("link", { name: "Delete the workspace" })).toBeVisible();
});

test("an editor leaves and the workspace is gone from the list", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(general(workspaces.editor.id));
  await page.getByRole("button", { name: "Leave", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Leave" }).click();
  await expect(page).toHaveURL(/\/workspaces$/);
  await expect(page.getByTestId("workspace-row")).toHaveCount(3);
  const cookie = (await page.context().cookies()).find((c) => c.name === "caly_last_ws");
  expect(cookie?.value).not.toBe(workspaces.editor.id);
});

test("delete needs the exact name", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(general(workspaces.owner.id));
  await page.getByRole("button", { name: "Delete workspace" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("textbox").fill(workspaces.owner.name.toLowerCase());
  await expect(dialog.getByRole("button", { name: "Delete workspace" })).toBeDisabled();
  await dialog.getByRole("textbox").fill(workspaces.owner.name);
  await dialog.getByRole("button", { name: "Delete workspace" }).click();
  await expect(page).toHaveURL(/\/workspaces$/);
  await expect(
    page.getByTestId("workspace-row").filter({ hasText: workspaces.owner.name })
  ).toHaveCount(0);
});

test("the policy toggles, the non-conforming lists and the CA bundle", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${workspaces.owner.id}/settings/security`);
  await expect(page.getByText("applies to future connection changes only")).toBeVisible();
  await expect(page.getByTestId("nonconforming-pinned")).toContainText("Production");
  await page.getByLabel("Require verify-full TLS on connections").click();
  await expect(page.getByText(/Policy saved\. Changed: Require verify-full/)).toBeVisible();
  await page.getByLabel("Require a pinned CA bundle").click();
  await expect(page.getByText(/Changed: Require a pinned CA bundle/)).toBeVisible();

  const file = page.getByLabel("PEM file");
  await file.setInputFiles({
    name: "big.pem",
    mimeType: "application/x-pem-file",
    buffer: Buffer.alloc(33 * 1024, "A"),
  });
  await expect(page.getByText("The file is larger than 32 KiB.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload bundle" })).toBeDisabled();
  await file.setInputFiles({
    name: "bad.pem",
    mimeType: "application/x-pem-file",
    buffer: Buffer.from("INVALID"),
  });
  await page.getByRole("button", { name: "Upload bundle" }).click();
  await expect(page.getByText("That file is not a valid PEM certificate bundle.")).toBeVisible();
  await file.setInputFiles({
    name: "ca.pem",
    mimeType: "application/x-pem-file",
    buffer: Buffer.from(PEM),
  });
  await page.getByRole("button", { name: "Upload bundle" }).click();
  await expect(page.getByTestId("ca-fingerprint")).toContainText("sha256:");
  await page.getByRole("button", { name: "Remove bundle" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove bundle" }).click();
  await expect(page.getByTestId("ca-fingerprint")).toContainText("No bundle uploaded.");
});

test("an API key is shown once, and the account page links to the settings", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${workspaces.editor.id}/settings/api-keys`);
  await page.getByRole("button", { name: "New API key" }).click();
  const dialog = page.getByRole("dialog", { name: "Create an API key" });
  // The ceiling for an editor: an admin key still acts as an editor (D3).
  await expect(dialog.getByTestId("scope-ceiling")).toContainText("Admin: Editor");
  await dialog.getByLabel("Name").fill("Editor deploy");
  await dialog.getByRole("button", { name: "New API key" }).click();
  const shown = page.getByRole("dialog", { name: "Copy your new key" });
  await expect(shown.getByTestId("created-key")).toBeVisible();
  await shown.getByRole("button", { name: "Done" }).click();
  await expect(shown).toContainText("Have you saved the key?");
  await shown.getByRole("button", { name: "I saved it" }).click();
  await expect(page.getByTestId("key-row").filter({ hasText: "Editor deploy" })).toBeVisible();

  await page.goto("/account/api-keys");
  const link = page.getByTestId("key-row").filter({ hasText: "Editor deploy" }).getByRole("link");
  await expect(link).toHaveAttribute("href", `/w/${workspaces.editor.id}/settings/api-keys`);
});

test("settings are clean for axe at both widths", async ({ page, signedIn }) => {
  void signedIn;
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    for (const tab of ["general", "security", "api-keys", "support-access"]) {
      await page.goto(`/w/${workspaces.owner.id}/settings/${tab}`);
      await expectAxeClean(page);
      await expectNoSidewaysScroll(page);
    }
  }
});

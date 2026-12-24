import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean, expectNoSidewaysScroll, WIDTHS } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Members (tasks 22 to 28): as owner, admin and viewer.

test.beforeEach(async ({ request }) => resetMock(request));

const members = (id: string) => `/w/${id}/members`;

test("an owner invites a member and the link is shown once (D9)", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(members(workspaces.owner.id));
  await page.getByRole("button", { name: "Invite member" }).click();
  const dialog = page.getByRole("dialog", { name: "Invite a member" });
  // An owner may invite to every role below their own.
  await dialog.getByRole("combobox").click();
  await expect(page.getByRole("option")).toHaveText(["Admin", "Editor", "Viewer"]);
  await page.getByRole("option", { name: "Editor" }).click();
  await dialog.getByLabel("Email").fill("grace@example.org");
  await dialog.getByRole("button", { name: "Send invitation" }).click();
  const sent = page.getByRole("dialog", { name: "Invitation sent" });
  await expect(sent.getByTestId("invite-link")).toBeVisible();
  await sent.getByRole("button", { name: "Done" }).click();
  await page.getByRole("tab", { name: "Pending invites" }).click();
  await expect(
    page.getByTestId("invite-row").filter({ hasText: "grace@example.org" })
  ).toBeVisible();
  // Opening the dialog again never shows the earlier link.
  await page.getByRole("button", { name: "Invite member" }).click();
  await expect(page.getByTestId("invite-link")).toHaveCount(0);
});

test("the member limit opens the plan prompt (D10)", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(members(workspaces.owner.id));
  await page.getByRole("button", { name: "Invite member" }).click();
  const dialog = page.getByRole("dialog", { name: "Invite a member" });
  await dialog.getByLabel("Email").fill("limit@example.org");
  await dialog.getByRole("button", { name: "Send invitation" }).click();
  const prompt = dialog.locator("[data-slot=plan-limit]");
  await expect(prompt).toContainText("Your plan's limit is reached");
  await expect(prompt).toContainText("5");
});

test("an admin's role choices stop below admin, and peer rows have no actions", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(members(workspaces.admin.id));
  await page.getByRole("button", { name: "Invite member" }).click();
  const dialog = page.getByRole("dialog", { name: "Invite a member" });
  await dialog.getByRole("combobox").click();
  await expect(page.getByRole("option")).toHaveText(["Editor", "Viewer"]);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  // Owen (owner) and Bea (admin) rank at or above the viewer: no actions on their rows.
  await expect(page.getByRole("button", { name: "Remove Owen Owner" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove Bea Admin" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove Dan Viewer" })).toBeVisible();
  await page.getByRole("tab", { name: "Pending invites" }).click();
  const peer = page.getByTestId("invite-row").filter({ hasText: "peer.admin@example.com" });
  await expect(peer.getByRole("button")).toHaveCount(0);
});

test("resend, the rate limit, and revoke including a 404", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(members(workspaces.owner.id));
  await page.getByRole("tab", { name: "Pending invites" }).click();
  await page
    .getByRole("button", { name: "Resend the invitation to new.viewer@example.com" })
    .click();
  await expect(page.getByText("Invitation sent again to new.viewer@example.com.")).toBeVisible();
  const late = page.getByRole("button", {
    name: "Resend the invitation to late.editor@example.com",
  });
  await late.click();
  await expect(late).toBeDisabled();
  // Revoke a row another tab already revoked: let the mock drop it so the post-404 refetch agrees,
  // then answer 404 to exercise the client's already-gone path.
  await page.route("**/invites/*", async (route) => {
    if (route.request().method() !== "DELETE") return route.fallback();
    await route.fetch();
    return route.fulfill({
      status: 404,
      contentType: "application/json",
      body: '{"detail":"Invite not found."}',
    });
  });
  await page
    .getByRole("button", { name: "Revoke the invitation to new.viewer@example.com" })
    .click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  await expect(
    page.getByTestId("invite-row").filter({ hasText: "new.viewer@example.com" })
  ).toHaveCount(0);
});

test("an owner changes a role, removes a member and transfers ownership", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(members(workspaces.owner.id));
  await page.getByRole("button", { name: "Change role for Dan Viewer" }).click();
  await page.getByRole("menuitem", { name: "Editor" }).click();
  const dan = page.getByTestId("member-row").filter({ hasText: "Dan Viewer" });
  await expect(dan).toContainText("Editor");

  await page.getByRole("button", { name: "Remove Cleo Editor" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByTestId("member-row").filter({ hasText: "Cleo Editor" })).toHaveCount(0);

  await page.getByLabel("New owner").click();
  await page.getByRole("option", { name: "Bea Admin" }).click();
  await page.getByRole("button", { name: "Transfer ownership" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("You will become an admin");
  await confirm.getByRole("textbox").fill("Bea Admin");
  await confirm.getByRole("button", { name: "Transfer" }).click();
  await expect(page.getByTestId("member-row").filter({ hasText: "Ada Lovelace" })).toContainText(
    "Admin"
  );
  await expect(page.getByRole("button", { name: "Transfer ownership" })).toHaveCount(0);
});

test("a viewer sees the roster without emails or actions", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(members(workspaces.viewer.id));
  await expect(page.getByTestId("member-row")).toHaveCount(5);
  await expect(page.getByRole("columnheader", { name: "Email" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Invite member" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Remove/ })).toHaveCount(0);
  await expect(page.getByRole("tab")).toHaveCount(0);
});

test("members is clean for axe at both widths", async ({ page, signedIn }) => {
  void signedIn;
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(members(workspaces.owner.id));
    await expect(page.getByTestId("member-row").first()).toBeVisible();
    await expectAxeClean(page);
    await expectNoSidewaysScroll(page);
  }
});

test("the active tab persists in the URL across reload", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(members(workspaces.owner.id));
  await page.getByRole("tab", { name: "Pending invites" }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("tab")).toBe("invites");
  await page.reload();
  await expect(page.getByRole("tab", { name: "Pending invites" })).toHaveAttribute(
    "aria-selected",
    "true"
  );
});

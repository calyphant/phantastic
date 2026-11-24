import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import Fixture from "./invite.fixture.svelte";

// The invite dialog (task 23, D9, D10).

const WS = workspaces.owner.id;
let sent = 0;

beforeEach(() => {
  sent = 0;
  worker.use(sessionFresh());
});

async function open(email: string) {
  await page.getByRole("button", { name: "Invite member" }).click();
  await page.getByLabelText("Email").fill(email);
}

describe("InviteDialog", () => {
  it("offers only roles below the inviter's", async () => {
    render(Fixture, { workspaceId: WS, myRole: "admin" });
    await page.getByRole("button", { name: "Invite member" }).click();
    await page.getByRole("combobox").click();
    await expect
      .poll(() =>
        page
          .getByRole("option")
          .elements()
          .map((e) => e.textContent?.trim())
      )
      .toEqual(["Editor", "Viewer"]);
  });

  it("offers admin, editor and viewer to an owner", async () => {
    render(Fixture, { workspaceId: WS, myRole: "owner" });
    await page.getByRole("button", { name: "Invite member" }).click();
    await page.getByRole("combobox").click();
    await expect.poll(() => page.getByRole("option").elements().length).toBe(3);
  });

  it("shows the accept link once, and sends one request for a double press", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    worker.use(
      handle(op.inviteMemberApiV1TeamsWorkspacesWorkspaceIdInvitePost, async () => {
        sent++;
        await gate;
        return new HttpResponse(
          JSON.stringify({
            email: "x@example.org",
            expires_at: "2026-12-01T00:00:00Z",
            token: "tok-1",
          }),
          { status: 201, headers: { "content-type": "application/json" } }
        );
      })
    );
    render(Fixture, { workspaceId: WS, myRole: "owner" });
    await open("x@example.org");
    const send = page.getByRole("button", { name: "Send invitation" }).element() as HTMLElement;
    // Two presses in the same tick, before the button can render as disabled.
    send.click();
    send.click();
    release();
    await expect.element(page.getByTestId("invite-link")).toBeVisible();
    expect(sent).toBe(1);
  });

  it("stays open while the invite is in flight, then shows the link (C25)", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    worker.use(
      handle(op.inviteMemberApiV1TeamsWorkspacesWorkspaceIdInvitePost, async () => {
        await gate;
        return new HttpResponse(
          JSON.stringify({
            email: "x@example.org",
            expires_at: "2026-12-01T00:00:00Z",
            token: "tok-1",
          }),
          { status: 201, headers: { "content-type": "application/json" } }
        );
      })
    );
    render(Fixture, { workspaceId: WS, myRole: "owner" });
    await open("x@example.org");
    await page.getByRole("button", { name: "Send invitation" }).click();
    await expect.element(page.getByRole("button", { name: "Sending…" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("dialog")).toBeVisible();
    await expect.element(page.getByTestId("dialog-busy")).toBeVisible();
    release();
    await expect.element(page.getByTestId("invite-link")).toBeVisible();
    await expect.element(page.getByTestId("dialog-busy")).not.toBeInTheDocument();
  });

  it("opens the plan prompt on the member limit", async () => {
    worker.use(
      handle(op.inviteMemberApiV1TeamsWorkspacesWorkspaceIdInvitePost, () =>
        problem(403, { code: "ENTITLEMENT_EXCEEDED" })
      )
    );
    render(Fixture, { workspaceId: WS, myRole: "owner" });
    await open("limit@example.org");
    await page.getByRole("button", { name: "Send invitation" }).click();
    await expect.element(page.getByText(/Your plan's limit is reached/)).toBeVisible();
  });

  it("keeps the values and waits on a rate limit", async () => {
    worker.use(
      http.post("*/teams/workspaces/:id/invite", () =>
        HttpResponse.json(
          { detail: "Workspace invites are temporarily unavailable. Please try again shortly." },
          { status: 429, headers: { "retry-after": "30" } }
        )
      )
    );
    render(Fixture, { workspaceId: WS, myRole: "owner" });
    await open("busy@example.org");
    await page.getByRole("button", { name: "Send invitation" }).click();
    await expect
      .element(page.getByText("Invitations are paused for a moment.", { exact: false }))
      .toBeVisible();
    await expect.element(page.getByRole("button", { name: "Send invitation" })).toBeDisabled();
    await expect.element(page.getByLabelText("Email")).toHaveValue("busy@example.org");
  });
});

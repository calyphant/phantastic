import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./switcher.fixture.svelte";

const current = workspaces.owner;

beforeEach(() => worker.use(sessionFresh()));

describe("WorkspaceSwitcher", () => {
  it("reads the workspaces only once opened, and marks the current one", async () => {
    let calls = 0;
    worker.use(
      handle(op.listWorkspacesApiV1TeamsWorkspacesGet, () => {
        calls += 1;
        return { workspaces: Object.values(workspaces) };
      })
    );
    await render(Fixture, { workspaceId: current.id, name: current.name });
    expect(calls).toBe(0);
    await page.getByRole("button", { name: `Switch workspace. Current: ${current.name}` }).click();
    const list = page.getByRole("listbox");
    await expect.element(list.getByRole("option", { name: "Viewer workspace" })).toBeVisible();
    expect(calls).toBe(1);
    await expectNoAxeViolations(document.body);

    await page.getByRole("combobox").fill("edit");
    await expect.element(list.getByRole("option", { name: "Editor workspace" })).toBeVisible();
    expect(list.getByRole("option", { name: "Viewer workspace" }).elements()).toHaveLength(0);
  });

  it("says when the list cannot be read, and tries again", async () => {
    let fail = true;
    worker.use(
      handle(op.listWorkspacesApiV1TeamsWorkspacesGet, () =>
        fail ? problem(500, { code: "internal", error: "boom" }) : { workspaces: [current] }
      )
    );
    await render(Fixture, { workspaceId: current.id, name: current.name });
    await page.getByRole("button", { name: /Switch workspace/ }).click();
    await expect.element(page.getByText("Couldn't load the list.")).toBeVisible();
    fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect.element(page.getByRole("option", { name: current.name })).toBeVisible();
  });
});

describe("AccountMenu", () => {
  it("offers the theme and sign out, and no staff link while the staff console has no page", async () => {
    worker.use(handle(op.listWorkspacesApiV1TeamsWorkspacesGet, () => ({ workspaces: [] })));
    await render(Fixture, { workspaceId: current.id, name: current.name });
    await page.getByRole("button", { name: "Account menu for Ada Lovelace" }).click();
    const menu = page.getByRole("menu");
    await expect.element(menu.getByRole("menuitemradio", { name: "Match system" })).toBeVisible();
    await expect.element(menu.getByRole("menuitemradio", { name: "Dark" })).toBeVisible();
    await expect.element(menu.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
    expect(menu.getByRole("menuitem", { name: "Staff console" }).elements()).toHaveLength(0);
    await expectNoAxeViolations(document.body);
  });
});

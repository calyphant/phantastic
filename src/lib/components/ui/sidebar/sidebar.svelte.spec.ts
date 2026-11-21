import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./sidebar.fixture.svelte";

const panel = () => document.querySelector<HTMLElement>('[data-slot="sidebar"][data-state]');

afterEach(async () => {
  // The provider remembers the state in a cookie; each test starts expanded.
  document.cookie = "sidebar_state=; max-age=0; path=/";
  await page.viewport(414, 896);
});

describe("Sidebar", () => {
  it("is expanded on a wide screen and collapses to icons with the trigger", async () => {
    await page.viewport(1280, 800);
    const screen = await render(Fixture);
    await expect.poll(() => panel()?.dataset.state).toBe("expanded");
    await expect.element(screen.getByRole("link", { name: "Connections" })).toBeVisible();
    await expectNoAxeViolations(screen.container);

    await screen.getByRole("button", { name: "Toggle sidebar" }).click();
    await expect.poll(() => panel()?.dataset.state).toBe("collapsed");
    expect(panel()?.dataset.collapsible).toBe("icon");
    await expectNoAxeViolations(screen.container);

    // Ctrl+B is the shortcut the provider binds.
    await userEvent.keyboard("{Control>}b{/Control}");
    await expect.poll(() => panel()?.dataset.state).toBe("expanded");
  });

  it("is a drawer on a phone, opened by the trigger and closed with Escape", async () => {
    await page.viewport(390, 844);
    const screen = await render(Fixture);
    const trigger = screen.getByRole("button", { name: "Toggle sidebar" });
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();

    await trigger.click();
    const drawer = page.getByRole("dialog", { name: "Navigation" });
    await expect.element(drawer).toBeVisible();
    await expect.element(drawer.getByRole("link", { name: "Connections" })).toBeVisible();
    await expectNoAxeViolations(document.body);

    await userEvent.keyboard("{Escape}");
    await expect.element(drawer).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
  });
});

import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./context-menu.fixture.svelte";

describe("ContextMenu", () => {
  it("opens on right click, closes with Escape and returns focus to the trigger", async () => {
    const screen = await render(Fixture);
    const row = screen.getByRole("button", { name: "Row 1" });
    await row.click({ button: "right" });

    const menu = page.getByRole("menu");
    await expect.element(menu).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: "Copy value" })).toBeVisible();
    await expectNoAxeViolations(document.body);

    await userEvent.keyboard("{Escape}");
    await expect.element(menu).not.toBeInTheDocument();
    await expect.element(row).toHaveFocus();
  });
});

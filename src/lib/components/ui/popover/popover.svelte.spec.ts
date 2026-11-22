import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./popover.fixture.svelte";

describe("Popover", () => {
  it("opens, closes with Escape and returns focus to the trigger", async () => {
    const screen = await render(Fixture);
    const trigger = screen.getByRole("button", { name: "Filters" });
    await trigger.click();

    // bits-ui gives the content no role; the trigger names it with aria-controls.
    const content = page.getByRole("textbox", { name: "Status" });
    await expect.element(content).toBeVisible();
    await expect.element(trigger).toHaveAttribute("aria-expanded", "true");
    await expectNoAxeViolations(document.body);

    await userEvent.keyboard("{Escape}");
    await expect.element(content).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
  });
});

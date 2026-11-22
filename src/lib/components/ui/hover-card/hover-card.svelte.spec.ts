import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./hover-card.fixture.svelte";

describe("HoverCard", () => {
  it("opens on keyboard focus, closes with Escape and keeps focus on the trigger", async () => {
    const screen = await render(Fixture);
    // bits-ui marks the link trigger role="button" because it also controls the card.
    const trigger = screen.getByRole("button", { name: "Ada Lovelace" });
    // Focus as the keyboard would land on it; a Tab from the runner's frame is not reliable.
    (trigger.element() as HTMLElement).focus();
    await expect.element(trigger).toHaveFocus();

    const card = page.getByText("Owner since January");
    await expect.element(card).toBeVisible();
    await expectNoAxeViolations(document.body);

    await userEvent.keyboard("{Escape}");
    await expect.element(card).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
  });
});

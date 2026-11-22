import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./toggle-group.fixture.svelte";

describe("ToggleGroup", () => {
  it("moves focus with the arrow keys and selects with Space", async () => {
    const screen = await render(Fixture);
    const table = screen.getByRole("radio", { name: "Table" });
    const diagram = screen.getByRole("radio", { name: "Diagram" });
    await expect.element(table).toBeChecked();

    (table.element() as HTMLElement).focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(diagram).toHaveFocus();
    await userEvent.keyboard(" ");
    await expect.element(diagram).toBeChecked();
    await expect.element(table).not.toBeChecked();
    await expectNoAxeViolations(screen.container);
  });
});

import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./radio-group.fixture.svelte";

describe("RadioGroup", () => {
  it("moves the selection with the arrow keys and marks the checked item", async () => {
    const screen = await render(Fixture);
    const now = screen.getByRole("radio", { name: "Apply now" });
    const migration = screen.getByRole("radio", { name: "Save as migration" });
    const review = screen.getByRole("radio", { name: "Send for review" });
    await expect.element(now).toBeChecked();

    (now.element() as HTMLElement).focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(migration).toHaveFocus();
    await expect.element(migration).toBeChecked();
    await expect.element(now).not.toBeChecked();

    await userEvent.keyboard("{ArrowDown}");
    await expect.element(review).toBeChecked();
    await userEvent.keyboard("{ArrowUp}");
    await expect.element(migration).toBeChecked();
    await expect.element(screen.getByRole("status")).toHaveTextContent("migration");
    await expectNoAxeViolations(screen.container);
  });
});

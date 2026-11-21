import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./pagination.fixture.svelte";

describe("Pagination", () => {
  it("moves between pages with the arrow keys and marks the current page", async () => {
    const screen = await render(Fixture);
    const one = screen.getByRole("button", { name: "Page 1", exact: true });
    const two = screen.getByRole("button", { name: "Page 2", exact: true });
    await expect.element(one).toHaveAttribute("aria-current", "page");

    (one.element() as HTMLElement).focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(two).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(two).toHaveAttribute("aria-current", "page");
    await expect.element(one).not.toHaveAttribute("aria-current");
    await expectNoAxeViolations(screen.container);
  });
});

import { CalendarDate } from "@internationalized/date";
import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./calendar.fixture.svelte";

describe("Calendar", () => {
  it("moves by day and week with the arrow keys and selects with Enter", async () => {
    const screen = await render(Fixture, { value: new CalendarDate(2026, 3, 10) });
    const selected = screen.getByRole("button", { name: /March 10, 2026/ });
    await expect.element(selected).toHaveAttribute("data-selected");

    (selected.element() as HTMLElement).focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(screen.getByRole("button", { name: /March 11, 2026/ })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(screen.getByRole("button", { name: /March 18, 2026/ })).toHaveFocus();
    await userEvent.keyboard("{Enter}");

    await expect.element(screen.getByRole("status")).toHaveTextContent("2026-03-18");
    await expectNoAxeViolations(screen.container);
  });
});

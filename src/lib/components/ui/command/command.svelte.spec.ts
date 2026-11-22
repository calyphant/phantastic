import { describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./command.fixture.svelte";

describe("Command", () => {
  it("filters by the typed text and selects the highlighted item with Enter", async () => {
    const onSelect = vi.fn();
    const screen = await render(Fixture, { onSelect });
    await screen.getByRole("combobox", { name: "Tables" }).fill("invo");

    await expect.element(screen.getByRole("option", { name: "invoices" })).toBeVisible();
    await expect.element(screen.getByRole("option", { name: "invoice_lines" })).toBeVisible();
    await expect.element(screen.getByRole("option", { name: "accounts" })).not.toBeInTheDocument();

    await userEvent.keyboard("{ArrowDown}");
    await expect
      .element(screen.getByRole("option", { name: "invoice_lines" }))
      .toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("invoice_lines");
    await expectNoAxeViolations(screen.container);
  });

  it("shows the empty state when nothing matches", async () => {
    const screen = await render(Fixture, { onSelect: vi.fn() });
    await screen.getByRole("combobox", { name: "Tables" }).fill("zzz");
    await expect.element(screen.getByText("No table matches.")).toBeVisible();
  });
});

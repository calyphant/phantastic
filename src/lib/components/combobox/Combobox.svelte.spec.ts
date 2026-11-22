import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Combobox from "./Combobox.svelte";

const items = [
  { value: "c1", label: "Production" },
  { value: "c2", label: "Production replica" },
  { value: "c3", label: "Staging" },
];

describe("Combobox", () => {
  it("opens from the keyboard, filters, and chooses with Enter", async () => {
    const screen = await render(Combobox, { items, placeholder: "Pick one", label: "Connection" });
    const trigger = screen.getByRole("combobox", { name: "Connection", exact: true });
    await expect.element(trigger).toHaveAttribute("aria-expanded", "false");

    (trigger.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(trigger).toHaveAttribute("aria-expanded", "true");
    const controls = trigger.element().getAttribute("aria-controls");
    expect(controls && document.getElementById(controls)).toBeTruthy();
    await expect.element(page.getByRole("combobox", { name: "Search Connection" })).toHaveFocus();
    await expectNoAxeViolations(document.body);

    await userEvent.keyboard("prod");
    await expect.element(page.getByRole("option", { name: "Staging" })).not.toBeInTheDocument();
    await userEvent.keyboard("{ArrowDown}{Enter}");

    await expect.element(trigger).toHaveTextContent("Production replica");
    await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
    await expect.element(trigger).toHaveFocus();
  });

  it("shows the empty result when nothing matches", async () => {
    const screen = await render(Combobox, { items, placeholder: "Pick one", label: "Connection" });
    await screen.getByRole("combobox", { name: "Connection", exact: true }).click();
    await userEvent.keyboard("zzz");
    await expect.element(page.getByText("No results.")).toBeVisible();
  });

  it("hands the typed text to onSearch and does not filter a server-filtered list", async () => {
    const onSearch = vi.fn();
    const screen = await render(Combobox, {
      items,
      placeholder: "Pick one",
      label: "Connection",
      onSearch,
    });
    await screen.getByRole("combobox", { name: "Connection", exact: true }).click();
    await userEvent.keyboard("stag");
    expect(onSearch).toHaveBeenLastCalledWith("stag");
    await expect
      .element(page.getByRole("option", { name: "Production", exact: true }))
      .toBeVisible();
  });
});

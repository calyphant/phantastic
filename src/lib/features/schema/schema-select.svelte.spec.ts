import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import SchemaSelect from "./SchemaSelect.svelte";

// Phase 4 task 17: the shared schema dropdown.

const schemas = ["public", "sales", "Weird-Schema"];

describe("SchemaSelect", () => {
  it("chooses a schema by keyboard and says which is open", async () => {
    const onchoose = vi.fn();
    const screen = await render(SchemaSelect, { schemas, value: "public", onchoose });
    const trigger = screen.getByRole("combobox", { name: "Schema", exact: true });
    await expect.element(trigger).toHaveTextContent("public");
    (trigger.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("sal{Enter}");
    expect(onchoose).toHaveBeenCalledWith("sales");
    await expect.element(trigger).toHaveTextContent("sales");
  });

  it("lists a refused name disabled, with the reason, and never chooses it", async () => {
    const onchoose = vi.fn();
    const screen = await render(SchemaSelect, { schemas, value: "public", onchoose });
    await screen.getByRole("combobox", { name: "Schema", exact: true }).click();
    const weird = page.getByRole("option", { name: /Weird-Schema/ });
    await expect.element(weird).toHaveAttribute("aria-disabled", "true");
    await expect.element(weird).toHaveTextContent("letters, digits and underscores");
    await weird.click({ force: true });
    expect(onchoose).not.toHaveBeenCalled();
    await expectNoAxeViolations(document.body);
  });

  it("lets any name be chosen when identifiers are not required (Phase 5 D2)", async () => {
    const onchoose = vi.fn();
    const screen = await render(SchemaSelect, {
      schemas,
      value: "public",
      onchoose,
      requireIdentifier: false,
    });
    await screen.getByRole("combobox", { name: "Schema", exact: true }).click();
    const weird = page.getByRole("option", { name: /Weird-Schema/ });
    await expect.element(weird).not.toHaveAttribute("aria-disabled", "true");
    await weird.click();
    expect(onchoose).toHaveBeenCalledWith("Weird-Schema");
  });
});

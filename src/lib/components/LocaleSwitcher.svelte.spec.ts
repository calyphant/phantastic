import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import LocaleSwitcher from "./LocaleSwitcher.svelte";

describe("LocaleSwitcher", () => {
  it("shows the current language as its code and names it for assistive technology", async () => {
    await render(LocaleSwitcher);
    const trigger = page.getByRole("button", { name: "EN, English. Change language" });
    await expect.element(trigger).toHaveTextContent("EN");
    await expectNoAxeViolations(document.body);
  });

  it("offers every locale as a link with its own language and marks the current one", async () => {
    await render(LocaleSwitcher);
    await userEvent.click(page.getByRole("button", { name: "EN, English. Change language" }));

    const english = page.getByRole("menuitem", { name: /English/ });
    const german = page.getByRole("menuitem", { name: /Deutsch/ });
    await expect.element(english).toHaveAttribute("hreflang", "en");
    await expect.element(english).toHaveAttribute("aria-current", "true");
    await expect.element(german).toHaveAttribute("hreflang", "de");
    await expect.element(german).toHaveAttribute("lang", "de");
    expect(german.element().getAttribute("href")).toMatch(/\/de\/?$/);
    await expectNoAxeViolations(document.body);

    await userEvent.keyboard("{Escape}");
    await expect.element(english).not.toBeInTheDocument();
  });
});

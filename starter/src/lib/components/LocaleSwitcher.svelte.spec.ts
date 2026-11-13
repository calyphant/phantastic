import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import LocaleSwitcher from "./LocaleSwitcher.svelte";

describe("LocaleSwitcher", () => {
  it("offers every locale as a link with its own language and marks the current one", async () => {
    const screen = await render(LocaleSwitcher);

    await expect
      .element(screen.getByRole("link", { name: "English" }))
      .toHaveAttribute("hreflang", "en");
    await expect
      .element(screen.getByRole("link", { name: "Deutsch" }))
      .toHaveAttribute("hreflang", "de");
    await expect
      .element(screen.getByRole("link", { name: "English" }))
      .toHaveAttribute("aria-current", "true");
  });
});

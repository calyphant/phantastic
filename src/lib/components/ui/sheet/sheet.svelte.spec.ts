import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./sheet.fixture.svelte";

describe("Sheet", () => {
  it.each(["right", "bottom"] as const)(
    "opens on the %s side, closes with Escape and returns focus to the trigger",
    async (side) => {
      const screen = await render(Fixture, { side });
      const trigger = screen.getByRole("button", { name: "Open details" });
      await trigger.click();

      const dialog = page.getByRole("dialog", { name: "Connection details" });
      await expect.element(dialog).toBeVisible();
      await expect.element(dialog).toHaveAttribute("data-side", side);
      await expectNoAxeViolations(document.body);

      await userEvent.keyboard("{Escape}");
      await expect.element(dialog).not.toBeInTheDocument();
      await expect.element(trigger).toHaveFocus();
    }
  );
});

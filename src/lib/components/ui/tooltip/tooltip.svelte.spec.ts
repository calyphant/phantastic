import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./tooltip.fixture.svelte";

describe("Tooltip", () => {
  it("opens on keyboard focus, closes with Escape and keeps focus on the trigger", async () => {
    const screen = await render(Fixture);
    try {
      const trigger = screen.getByRole("button", { name: "Copy" });
      // Focus as the keyboard would land on it; a Tab from the runner's frame is not reliable.
      (trigger.element() as HTMLElement).focus();
      await expect.element(trigger).toHaveFocus();

      // The trigger is described by the content, which is how a screen reader hears the tooltip.
      const tip = page.getByText("Copy the connection string");
      await expect.element(tip).toBeVisible();
      await expect.element(trigger).toHaveAccessibleDescription("Copy the connection string");
      await expectNoAxeViolations(document.body);

      await userEvent.keyboard("{Escape}");
      await expect.element(tip).not.toBeInTheDocument();
      await expect.element(trigger).toHaveFocus();
    } finally {
      screen.unmount();
    }
  });

  it("exposes a Hint tooltip on keyboard focus for disabled controls and omits wrapper when empty", async () => {
    const screen = await render(Fixture);
    try {
      const disabledBtn = screen.getByRole("button", { name: "Drop table" });
      const wrapper = disabledBtn.element().parentElement as HTMLElement;
      expect(wrapper.getAttribute("tabindex")).toBe("0");
      wrapper.focus();
      await expect.element(page.elementLocator(wrapper)).toHaveFocus();

      const tip = page.getByText("Read-only connection");
      await expect.element(tip).toBeVisible();
      await expectNoAxeViolations(document.body);

      // Re-confirm focus before sending Escape: under parallel browser load, axe runs can leave
      // focus unsettled before the keyboard event reaches bits-ui's EscapeLayer listener.
      wrapper.focus();
      await expect.element(page.elementLocator(wrapper)).toHaveFocus();
      await userEvent.keyboard("{Escape}");
      await expect.element(tip).not.toBeInTheDocument();

      const enabledBtn = screen.getByRole("button", { name: "Enabled action" });
      expect(enabledBtn.element().parentElement?.getAttribute("data-slot")).not.toBe(
        "tooltip-trigger"
      );
    } finally {
      screen.unmount();
    }
  });
});

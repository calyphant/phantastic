import { describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import Probe from "./guest-guard.probe.svelte";

// Phase 4 task 57 (D27): a guest's print shortcuts and `window.print()` stopped while a table page
// is mounted, a member untouched, and printing restored on leaving.

const press = (init: KeyboardEventInit) => {
  const event = new KeyboardEvent("keydown", {
    key: "p",
    bubbles: true,
    cancelable: true,
    ...init,
  });
  document.body.dispatchEvent(event);
  return event;
};

describe("the guest print guard", () => {
  it("stops the print shortcuts and window.print for a guest, and restores them on destroy", async () => {
    const original = window.print;
    const spy = vi.fn();
    window.print = spy;
    const screen = await render(Probe, { guest: true });
    expect(press({ ctrlKey: true }).defaultPrevented).toBe(true);
    expect(press({ metaKey: true }).defaultPrevented).toBe(true);
    expect(press({ ctrlKey: true, shiftKey: true, key: "P" }).defaultPrevented).toBe(true);
    // Other keys are left alone.
    expect(press({ ctrlKey: true, key: "c" }).defaultPrevented).toBe(false);
    window.print();
    expect(spy).not.toHaveBeenCalled();
    expect(document.documentElement.hasAttribute("data-print-blocked")).toBe(true);
    await expect.element(page.getByTestId("guest-print-notice")).toBeInTheDocument();

    screen.unmount();
    expect(window.print).toBe(spy);
    expect(document.documentElement.hasAttribute("data-print-blocked")).toBe(false);
    expect(press({ ctrlKey: true }).defaultPrevented).toBe(false);
    window.print = original;
  });

  it("leaves a member's printing alone", async () => {
    const original = window.print;
    const spy = vi.fn();
    window.print = spy;
    await render(Probe, { guest: false });
    expect(press({ ctrlKey: true }).defaultPrevented).toBe(false);
    window.print();
    expect(spy).toHaveBeenCalledOnce();
    await expect.element(page.getByTestId("guest-print-notice")).not.toBeInTheDocument();
    await expect.element(page.getByTestId("table-data")).toBeVisible();
    window.print = original;
  });
});

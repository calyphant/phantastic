import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./sonner.fixture.svelte";

describe("Toaster", () => {
  it("announces a toast politely and passes axe", async () => {
    const screen = await render(Fixture);
    await screen.getByRole("button", { name: "Save" }).click();

    // svelte-sonner announces through aria-live on the toast itself rather than role="status".
    const message = page.getByText("Connection saved");
    await expect.element(message).toBeVisible();
    const toast = (message.element() as HTMLElement).closest("[data-sonner-toast]");
    expect(toast?.getAttribute("aria-live")).toBe("polite");

    // Contrast is judged on the settled toast, not mid fade-in.
    await expect.element(page.elementLocator(toast!)).toHaveAttribute("data-mounted", "true");
    await Promise.all(toast!.getAnimations({ subtree: true }).map((a) => a.finished));
    await expectNoAxeViolations(document.body);
  });
});

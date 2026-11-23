import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { Connectivity } from "./connectivity.svelte.ts";
import OfflineOverlay from "./OfflineOverlay.svelte";

// The cover stops the page while the site cannot be reached and gives it back untouched.

let releases: (() => void)[] = [];
afterEach(() => {
  for (const release of releases) release();
  releases = [];
  document.querySelectorAll("[data-spec-app]").forEach((node) => node.remove());
});

async function setup() {
  let up = false;
  const monitor = new Connectivity({ probe: async () => up, navigatorOnline: () => true });
  releases.push(monitor.start());
  // Stands for the app: a field with typed text and focus, outside the cover.
  const app = document.createElement("div");
  app.dataset.specApp = "";
  app.innerHTML = '<label>Draft <input id="draft" value="half typed"></label>';
  document.body.appendChild(app);
  const field = app.querySelector("input")!;
  field.focus();
  await render(OfflineOverlay, { monitor });
  return { monitor, app, field, reconnect: () => ((up = true), monitor.check()) };
}

describe("OfflineOverlay", () => {
  it("does not cover a drop shorter than a second", async () => {
    const { monitor, reconnect } = await setup();
    window.dispatchEvent(new Event("offline"));
    expect(monitor.online).toBe(false);
    await reconnect();
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    await expect.element(page.getByTestId("offline-overlay")).not.toBeInTheDocument();
  });

  it("covers the page, makes it inert, and gives it back untouched", async () => {
    const { app, field, reconnect } = await setup();
    window.dispatchEvent(new Event("offline"));
    const dialog = page.getByRole("alertdialog", { name: "You're offline" });
    await expect.element(dialog).toBeVisible();
    expect(app.hasAttribute("inert")).toBe(true);
    await expect.element(page.getByRole("heading", { name: "You're offline" })).toHaveFocus();
    await expect
      .element(page.getByTestId("offline-status"))
      .toHaveTextContent("Checking again automatically.");
    await expectNoAxeViolations(document.body);

    await reconnect();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(app.hasAttribute("inert")).toBe(false);
    expect(field.value).toBe("half typed");
    expect(document.activeElement).toBe(field);
  });

  it("Try now checks at once", async () => {
    const { monitor } = await setup();
    window.dispatchEvent(new Event("offline"));
    const tryNow = page.getByRole("button", { name: "Try now" });
    await expect.element(tryNow).toBeVisible();
    await tryNow.click();
    expect(monitor.online).toBe(false);
  });
});

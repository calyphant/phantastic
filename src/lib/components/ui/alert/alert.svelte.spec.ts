import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./alert.fixture.svelte";

describe("Alert", () => {
  it.each(["default", "destructive"] as const)("renders the %s variant", async (variant) => {
    const screen = await render(Fixture, { variant });
    const alert = screen.getByRole("alert");
    await expect.element(alert).toHaveTextContent("Backup failed");
    await expect.element(alert).toHaveTextContent("The last backup did not finish.");
    await expectNoAxeViolations(screen.container);
  });
});

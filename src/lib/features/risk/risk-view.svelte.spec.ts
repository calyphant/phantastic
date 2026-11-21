import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import RiskView from "./RiskView.svelte";

describe("RiskView", () => {
  it("shows the level, every reason and the SQL as returned", async () => {
    const screen = await render(RiskView, {
      level: "destructive",
      reasons: ["drops column legacy", "rewrites the table"],
      sql: ["ALTER TABLE users DROP COLUMN legacy", "VACUUM users"],
    });
    await expect.element(page.getByText("Destructive", { exact: true })).toBeVisible();
    const reasons = page.getByRole("list", { name: "Why this risk" }).getByRole("listitem");
    expect(reasons.elements().map((li) => li.textContent)).toEqual([
      "drops column legacy",
      "rewrites the table",
    ]);
    await expect.element(page.getByText("ALTER TABLE users DROP COLUMN legacy")).toBeVisible();
    await expect.element(page.getByText("VACUUM users")).toBeVisible();
    await expectNoAxeViolations(screen.container);
  });

  it("shows an unclassified change as risky and says why", async () => {
    await render(RiskView, { level: null, sql: "DO $$ BEGIN END $$" });
    await expect.element(page.getByText("Risky", { exact: true })).toBeVisible();
    const items = page.getByRole("list", { name: "Why this risk" }).getByRole("listitem");
    await expect.element(items.first()).toHaveTextContent(/did not classify/);
  });

  it("says so when the server sent no SQL", async () => {
    await render(RiskView, { level: "safe", sql: [] });
    await expect
      .element(page.getByText("The server returned no SQL for this change."))
      .toBeVisible();
  });
});

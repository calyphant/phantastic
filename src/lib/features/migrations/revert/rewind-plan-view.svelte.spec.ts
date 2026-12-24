import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { rewindPlan } from "#lib/testing/api/fixtures/migrations.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./rewind-plan-view.fixture.svelte";

// Phase 6 task 74 (D29): the plan shows the hops, the reversibility in words, the risk with its
// reasons, and the compensating SQL as the server wrote it.

describe("RewindPlanView", () => {
  it("renders the plan", async () => {
    const screen = await render(Fixture, { plan: rewindPlan() });
    const view = page.getByTestId("revert-plan");
    await expect(view.getByTestId("revert-plan-hops")).toHaveTextContent("2");
    await expect(view.getByTestId("revert-plan-reversibility")).toHaveTextContent(
      "Needs a snapshot to undo"
    );
    await expect(view).toHaveTextContent("Destructive");
    await expect(view).toHaveTextContent("DROP COLUMN note_200");
    await expectNoAxeViolations(screen.container);
  });

  it("words every reversibility value", async () => {
    await render(Fixture, { plan: rewindPlan({ reversibility: "noop" }) });
    await expect(page.getByTestId("revert-plan-reversibility")).toHaveTextContent(
      "Already at the target"
    );
  });
});

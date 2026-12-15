import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { rollbackSimulation } from "#lib/testing/api/fixtures/migrations.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./simulation-view.fixture.svelte";

// Phase 6 task 73 (D29): the simulation shows the hops, the dropped objects, the projection
// state, and the data-loss estimate — with rows at risk as Unknown when the server cannot
// estimate them, never as zero.

describe("SimulationView", () => {
  it("renders the simulation and Unknown rows at risk", async () => {
    const screen = await render(Fixture, { simulation: rollbackSimulation() });
    const view = page.getByTestId("revert-simulation");
    await expect(view.getByTestId("revert-simulation-hops")).toHaveTextContent("2");
    await expect(view.getByTestId("revert-simulation-data-loss")).toHaveTextContent(
      "May lose data"
    );
    await expect(view.getByTestId("revert-simulation-rows-at-risk")).toHaveTextContent("Unknown");
    await expect(view.getByTestId("revert-simulation-projection")).toHaveTextContent(
      "Projection complete"
    );
    await expect(view.getByTestId("revert-simulation-dropped")).toHaveTextContent(
      "public.orders.note_200"
    );
    await expect.element(view.getByTestId("revert-simulation-restored")).not.toBeInTheDocument();
    await expectNoAxeViolations(screen.container);
  });

  it("shows a number when the server estimates rows at risk", async () => {
    await render(Fixture, {
      simulation: rollbackSimulation({
        data_loss_estimate: {
          risk: "none",
          snapshot_required_hops: 0,
          estimated_rows_at_risk: 42,
          reason: "",
        },
      }),
    });
    await expect(page.getByTestId("revert-simulation-rows-at-risk")).toHaveTextContent("42");
    await expect(page.getByTestId("revert-simulation-data-loss")).toHaveTextContent("No data loss");
  });
});

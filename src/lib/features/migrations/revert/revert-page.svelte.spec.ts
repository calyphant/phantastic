import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { governancePolicy } from "#lib/testing/api/fixtures/schema.ts";
import { seriesTree, timeline } from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./revert-page.fixture.svelte";

// Phase 6 task 71 (D29): the Revert page offers rollback-to and rewind when the effective
// policy allows them, with the reason when it does not, and its target picker lists the applied
// rows of the active branch.

const WS = workspaces.owner.id;

beforeEach(async () => {
  worker.use(
    sessionFresh(),
    handle(op.listMigrationsApiV1MigrationsConnectionIdGet, ({ request }) => {
      const offset = Number(new URL(request.url).searchParams.get("offset") ?? 0);
      return structuredClone(timeline.slice(offset, offset + 100));
    }),
    handle(op.getMigrationSeriesTreeApiV1MigrationsConnectionIdSeriesTreeGet, () =>
      structuredClone(seriesTree)
    )
  );
});

const show = (policy: typeof governancePolicy | null, role: "owner" | "viewer" = "owner") =>
  render(Fixture, { workspaceId: WS, connectionId: CONNECTION_ID, policy, role });

describe("RevertPage", () => {
  it("offers both paths with the first applied row picked", async () => {
    const screen = await show(governancePolicy);
    await expect
      .element(page.getByTestId("revert-target"))
      .toHaveTextContent("Migration 1 · 20261101000001");
    await expect.element(page.getByTestId("revert-rollback-to")).toBeVisible();
    await expect.element(page.getByTestId("revert-rewind")).toBeVisible();
    await expect.element(page.getByTestId("revert-rollback-to-off")).not.toBeInTheDocument();
    await expect.element(page.getByTestId("revert-rewind-off")).not.toBeInTheDocument();
    await expectNoAxeViolations(screen.container);
  });

  it("loads more targets past the first page", async () => {
    await show(governancePolicy);
    await expect.element(page.getByTestId("revert-load-more")).toBeVisible();
    await page.getByTestId("revert-load-more").click();
    await page.getByTestId("revert-target").click();
    await expect
      .element(page.getByRole("option", { name: "Migration 150 · 20261101000150" }))
      .toBeVisible();
  });

  it("hides rollback-to when the policy keeps it off, with the reason", async () => {
    await show({ ...governancePolicy, rollback_to_allowed: false });
    await expect
      .element(page.getByTestId("revert-rollback-to-off"))
      .toHaveTextContent("Rollback to is turned off by your governance policy.");
    await expect.element(page.getByTestId("revert-rollback-to")).not.toBeInTheDocument();
    await expect.element(page.getByTestId("revert-rewind")).toBeVisible();
  });

  it("hides rewind when the policy keeps it off, with the reason", async () => {
    await show({ ...governancePolicy, rewind_allowed: false });
    await expect
      .element(page.getByTestId("revert-rewind-off"))
      .toHaveTextContent("Rewind is turned off by your governance policy.");
    await expect.element(page.getByTestId("revert-rewind")).not.toBeInTheDocument();
    await expect.element(page.getByTestId("revert-rollback-to")).toBeVisible();
  });

  it("hides both paths when the policy is missing", async () => {
    await show(null);
    await expect.element(page.getByTestId("revert-rollback-to-off")).toBeVisible();
    await expect.element(page.getByTestId("revert-rewind-off")).toBeVisible();
  });
});

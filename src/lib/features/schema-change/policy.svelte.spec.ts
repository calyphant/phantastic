import { delay } from "msw";
import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { governancePolicy } from "#lib/testing/api/fixtures/schema.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import Fixture from "./policy.fixture.svelte";

// Phase 5 task 5: the policy the flow's review rules read, as `FlowOptions.policy` expects it.

const route = op.getMigrationGovernancePolicyApiV1MigrationsConnectionIdGovernancePolicyGet;
const props = { workspaceId: workspaces.owner.id, connectionId: CONNECTION_ID };
const read = (effective: typeof governancePolicy | null) => ({
  policy: null,
  effective_policy: effective,
  requested_scope: {
    scope_kind: "connection" as const,
    connection_id: CONNECTION_ID,
    workspace_id: workspaces.owner.id,
  },
});

describe("governancePolicy", () => {
  it("is undefined while loading, then the effective policy", async () => {
    worker.use(
      sessionFresh(),
      handle(route, async () => {
        await delay(150);
        return read(governancePolicy);
      })
    );
    await render(Fixture, props);
    await expect.element(page.getByTestId("policy")).toHaveTextContent("loading");
    await expect
      .element(page.getByTestId("policy"))
      .toHaveTextContent("destructive,security_sensitive");
  });

  it("is null when no policy applies", async () => {
    worker.use(
      sessionFresh(),
      handle(route, () => read(null))
    );
    await render(Fixture, props);
    await expect.element(page.getByTestId("policy")).toHaveTextContent("unread");
  });

  it("is null when the policy cannot be read", async () => {
    worker.use(
      sessionFresh(),
      handle(route, () => problem(403, { code: "INSUFFICIENT_ROLE" }))
    );
    await render(Fixture, props);
    await expect.element(page.getByTestId("policy")).toHaveTextContent("unread");
  });
});

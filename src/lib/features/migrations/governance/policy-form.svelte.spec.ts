import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { policyRead } from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { governancePolicy } from "#lib/testing/api/fixtures/schema.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./policy-form.fixture.svelte";

// Phase 6 task 50 (D20): the owner edits the connection's policy in the form; saving sends only
// the changed fields and shows the save.

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let sent: Record<string, unknown>[] = [];
let saved = 0;

beforeEach(() => {
  sent = [];
  saved = 0;
  worker.use(
    sessionFresh(),
    handle(
      op.putMigrationGovernancePolicyApiV1MigrationsConnectionIdGovernancePolicyPut,
      async ({ request: http }) => {
        const body = (await http.json()) as Record<string, unknown>;
        sent.push(body);
        return json(200, { ...governancePolicy, ...body, version: 2 });
      }
    )
  );
});

const show = () =>
  render(Fixture, {
    workspaceId: workspaces.owner.id,
    connectionId: CONNECTION_ID,
    read: policyRead,
    onSaved: () => {
      saved += 1;
      return Promise.resolve();
    },
  });

describe("policy form", () => {
  it("sends only the changed risk list and shows the save", async () => {
    const screen = await show();
    const save = page.getByTestId("policy-save");
    await expect.element(save).toBeDisabled();
    const review = page.getByTestId("policy-edit-review_required_risk_levels");
    await review.getByRole("checkbox", { name: "Security sensitive" }).click();
    await expect.element(save).toBeEnabled();
    await save.click();
    await expect.element(page.getByTestId("policy-saved")).toHaveTextContent("Policy saved.");
    expect(sent).toHaveLength(1);
    expect(Object.keys(sent[0]!).sort()).toEqual([
      "expected_version",
      "idempotency_key",
      "review_required_risk_levels",
    ]);
    expect(sent[0]!.expected_version).toBe(1);
    expect(sent[0]!.review_required_risk_levels).toEqual(["destructive"]);
    expect(saved).toBe(1);
    await expectNoAxeViolations(screen.container);
  });

  it("words the restore severity options, never the wire values", async () => {
    await show();
    const severity = page.getByTestId("policy-edit-restore_reconcile_max_severity");
    await severity.getByRole("combobox").click();
    await expect.element(page.getByRole("option", { name: "Safe" })).toBeInTheDocument();
    await expect.element(page.getByRole("option", { name: "Lossy" })).toBeInTheDocument();
    await expect.element(page.getByRole("option", { name: "Destructive" })).toBeInTheDocument();
  });

  it("refuses to save with every force role unchecked", async () => {
    await show();
    const roles = page.getByTestId("policy-edit-force_apply_allowed_roles");
    await roles.getByRole("checkbox", { name: "Owner" }).click();
    await expect.element(page.getByTestId("policy-save")).toBeDisabled();
    await expect
      .element(page.getByTestId("policy-problem"))
      .toHaveTextContent("At least one role is required.");
    expect(sent).toHaveLength(0);
  });
});

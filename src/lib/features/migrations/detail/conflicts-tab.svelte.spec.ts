import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { ConflictDiffResponse, MigrationResponse } from "#lib/api/index.ts";
import {
  conflictDiff,
  conflictDiffV1,
  migrationRow,
} from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./conflicts-tab.fixture.svelte";

// Phase 6 task 35: the conflict cards of a full report, the partial notice and Unknown fields of
// a version 1 report, and the schema choice from `affected_objects`.

const WS = workspaces.owner.id;
let answer: (schema: string) => ConflictDiffResponse = conflictDiff;
let asked: string[] = [];

beforeEach(async () => {
  answer = conflictDiff;
  asked = [];
  worker.use(
    sessionFresh(),
    handle(
      op.getMigrationConflictDiffApiV1MigrationsConnectionIdMigrationIdConflictDiffGet,
      ({ request }) => {
        const schema = new URL(request.url).searchParams.get("schema_name") ?? "public";
        asked.push(schema);
        return answer(schema);
      }
    )
  );
  await page.viewport(900, 900);
});

const conflicted = (extra: Partial<MigrationResponse> = {}) =>
  migrationRow(209, { has_conflict: true, ...extra });
const show = (row: MigrationResponse) =>
  render(Fixture, { workspaceId: WS, connectionId: CONNECTION_ID, row });

describe("conflicts tab", () => {
  it("shows each conflict with its severity, the other migration and the pending SQL", async () => {
    const screen = await show(conflicted());
    const card = page.getByTestId("conflict-card");
    await expect.element(card).toHaveAttribute("data-code", "SAME_COLUMN_CONFLICT");
    await expect.element(card.getByText("Blocks apply")).toBeVisible();
    await expect.element(page.getByTestId("conflict-with")).toHaveTextContent("Billing change 10");
    await expect
      .element(page.getByTestId("conflict-incoming"))
      .toHaveTextContent("rename column public.customers.email");
    await expect.element(page.getByTestId("pending-sql")).toHaveTextContent("Billing change 10");
    await expect.element(page.getByTestId("conflicts-recommended")).toHaveTextContent("rename");
    expect(page.getByTestId("conflicts-partial").elements()).toHaveLength(0);
    // Only one schema named, so no picker.
    expect(page.getByTestId("conflict-schema").elements()).toHaveLength(0);
    await expectNoAxeViolations(screen.container);
  });

  it("says a version 1 report is partial and reads its null fields as Unknown", async () => {
    answer = () => conflictDiffV1();
    await show(conflicted());
    await expect.element(page.getByTestId("conflicts-partial")).toHaveTextContent("Statement 3");
    await expect.element(page.getByTestId("conflict-with")).toHaveTextContent("Unknown");
    await expect.element(page.getByTestId("conflict-pending")).toHaveTextContent("Unknown");
    await expect.element(page.getByTestId("conflict-incoming")).toHaveTextContent("Unknown");
  });

  it("offers the schemas the row changes and reads the chosen one", async () => {
    await show(
      conflicted({
        affected_objects: [
          {
            name: "email",
            operation: "rename",
            schema_name: "public",
            table_name: "customers",
            type: "column",
          },
          {
            name: "region",
            operation: "add",
            schema_name: "sales",
            table_name: "leads",
            type: "column",
          },
        ],
      })
    );
    await expect.element(page.getByTestId("conflict-card")).toBeVisible();
    await page.getByTestId("conflict-schema").click();
    await page.getByRole("option", { name: "sales" }).click();
    await expect.element(page.getByText("No conflicts in this schema")).toBeVisible();
    expect(asked).toEqual(["public", "sales"]);
  });
});

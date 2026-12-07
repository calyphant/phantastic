import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { referencingOf } from "#lib/testing/api/fixtures/schema.ts";
import { tableDetails } from "#lib/testing/api/fixtures/tables.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { structureReads } from "#lib/testing/api/structure.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import { structureOf, tablePageOf } from "#lib/testing/schema-structure.ts";
import Fixture from "../table/table.fixture.svelte";

// Drop table's list of the keys other tables hold on it (D11, C43): until that read answers, an
// empty list does not mean nothing depends on the table, so a failed read says so and offers to
// read again instead of showing nothing.

vi.mock("$app/state", async () => ({
  page: (await import("#lib/testing/nav.svelte.ts")).nav.page,
}));
vi.mock("$app/navigation", async () => ({
  goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto,
}));

const TABLE = "users";
let fail = false;

beforeEach(async () => {
  fail = false;
  nav.reset(tablePageOf(TABLE));
  worker.use(
    sessionFresh(),
    handle(
      op.listReferencingForeignKeysApiV1SchemaConnectionIdTablesTableNameReferencingForeignKeysGet,
      () => {
        if (fail) return problem(403, { code: "FORBIDDEN" });
        const incoming = referencingOf(tableDetails[TABLE]!);
        return { referencing_foreign_keys: incoming, total: incoming.length };
      }
    ),
    ...structureReads({ policy: { review_required_risk_levels: [] } })
  );
  await page.viewport(1280, 900);
});

const side = () => page.getByRole("complementary");

async function openDrop() {
  const screen = await render(Fixture, { structure: structureOf(TABLE) });
  await page.getByTestId("table-actions").click();
  await page.getByRole("menuitem", { name: "Drop" }).click();
  return screen;
}

describe("the drop table panel", () => {
  it("lists the keys other tables hold on the table", async () => {
    expect(referencingOf(tableDetails[TABLE]!).length).toBeGreaterThan(0);
    await openDrop();
    await expect.element(side().getByTestId("drop-table-incoming")).toBeVisible();
    expect(side().getByTestId("drop-table-incoming-read").elements()).toHaveLength(0);
  });

  it("says the keys could not be read, and reads them again on request", async () => {
    fail = true;
    const screen = await openDrop();
    const read = side().getByTestId("drop-table-incoming-read");
    await expect.element(read).toHaveAttribute("data-state", "error");
    await expect.element(read).toHaveAttribute("role", "alert");
    expect(side().getByTestId("drop-table-incoming").elements()).toHaveLength(0);
    await expectNoAxeViolations(screen.container);

    fail = false;
    await read.getByRole("button", { name: "Try again" }).click();
    await expect.element(side().getByTestId("drop-table-incoming")).toBeVisible();
    await expect.element(read).not.toBeInTheDocument();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { toast } from "svelte-sonner";
import { render } from "vitest-browser-svelte";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { constraintsOf, exportOf, referencingOf } from "#lib/testing/api/fixtures/schema.ts";
import { tableDetails } from "#lib/testing/api/fixtures/tables.ts";
import { structureReads } from "#lib/testing/api/structure.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import { structureOf, tablePageOf } from "#lib/testing/schema-structure.ts";
import Fixture from "./table.fixture.svelte";

// Phase 5 task 33: each read tab against the fixtures that exercise it, Unknown where a fact
// could not be read (C43), and the tabs' own reads waiting until the tab opens.

vi.mock("$app/state", async () => ({
  page: (await import("#lib/testing/nav.svelte.ts")).nav.page,
}));
vi.mock("$app/navigation", async () => ({
  goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto,
}));

const reads = { constraints: 0, incoming: 0, definition: 0 };

beforeEach(async () => {
  reads.constraints = 0;
  reads.incoming = 0;
  reads.definition = 0;
  // Counting handlers first: msw takes the first match.
  worker.use(
    sessionFresh(),
    handle(op.listConstraintsApiV1SchemaConnectionIdConstraintsGet, ({ request }) => {
      reads.constraints += 1;
      const table = new URL(request.url).searchParams.get("table_name") ?? "";
      return { constraints: constraintsOf(tableDetails[table]) };
    }),
    handle(
      op.listReferencingForeignKeysApiV1SchemaConnectionIdTablesTableNameReferencingForeignKeysGet,
      (info) => {
        reads.incoming += 1;
        const incoming = referencingOf(tableDetails[String(info.params.table_name)]);
        return { referencing_foreign_keys: incoming, total: incoming.length };
      }
    ),
    handle(op.exportTableStructureApiV1SchemaConnectionIdTablesTableNameExportGet, (info) => {
      reads.definition += 1;
      return exportOf(tableDetails[String(info.params.table_name)]);
    }),
    ...structureReads()
  );
  await page.viewport(1280, 900);
});

async function show(table: string, tab?: string) {
  nav.reset(tablePageOf(table, tab));
  const screen = await render(Fixture, { structure: structureOf(table) });
  await expect.element(page.getByRole("tablist")).toBeVisible();
  return screen;
}

const tab = (name: string) => page.getByRole("tab", { name, exact: true });

async function choose(name: string) {
  await tab(name).click();
  await expect.element(tab(name)).toHaveAttribute("aria-selected", "true");
}

describe("the table page's read tabs", () => {
  it("shows users' columns, indexes, keys, security and definition, each as returned", async () => {
    const screen = await show("users");
    const columns = page.getByTestId("columns-table");
    await expect.element(columns).toHaveTextContent(/email/);
    await expect.element(columns).toHaveTextContent(/user_status/);
    // ssn is masked in the console, said beside the column.
    await expect.element(page.getByTestId("masked").first()).toBeVisible();
    await expectNoAxeViolations(screen.container);

    await choose("Indexes");
    await expect.element(page.getByTestId("indexes-table")).toBeVisible();
    await choose("Security");
    await expect.element(page.getByTestId("rls-state")).toHaveTextContent("On");
    await expect.element(page.getByTestId("policies-list")).toBeVisible();
    await expect.element(page.getByTestId("masked-list")).toHaveTextContent("ssn");
    await expectNoAxeViolations(screen.container);
    await choose("Definition");
    await expect.element(page.getByTestId("definition")).toHaveTextContent("CREATE TABLE");
    // Each choice is kept in the address, Columns as the bare path.
    expect(nav.url.searchParams.get("tab")).toBe("definition");
  });

  it("says so when the browser refuses to copy the definition, and marks nothing copied", async () => {
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    const said = vi.spyOn(toast, "error");
    await show("users");
    await choose("Definition");
    await page.getByTestId("definition-copy").click();
    await expect.poll(() => said.mock.calls.length).toBe(1);
    expect(said).toHaveBeenCalledWith("Could not copy: the browser refused the clipboard.");
    expect(page.getByText("Copied", { exact: true }).elements()).toHaveLength(0);
    vi.restoreAllMocks();
  });

  it("starts the constraints, incoming keys and DDL reads only when their tab opens", async () => {
    await show("orders");
    await expect.element(page.getByTestId("columns-table")).toBeVisible();
    expect(reads).toEqual({ constraints: 0, incoming: 0, definition: 0 });

    await choose("Constraints");
    await expect.element(page.getByTestId("constraints-list")).toBeVisible();
    expect(reads.constraints).toBe(1);
    expect(reads.incoming).toBe(0);

    await choose("Relationships");
    await expect.element(page.getByTestId("outgoing-keys")).toHaveTextContent("users");
    await expect.poll(() => reads.incoming).toBe(1);
    expect(reads.definition).toBe(0);

    await choose("Definition");
    await expect.element(page.getByTestId("definition")).toBeVisible();
    expect(reads.definition).toBe(1);
  });

  it("opens the tab the address names", async () => {
    await show("orders", "relationships");
    await expect.element(tab("Relationships")).toHaveAttribute("aria-selected", "true");
    await expect.element(page.getByTestId("outgoing-keys")).toBeVisible();
  });

  it("shows a view's three tabs, its INSTEAD OF trigger, and its definition", async () => {
    const screen = await show("active_users");
    expect(
      page
        .getByRole("tab")
        .elements()
        .map((el) => el.textContent?.trim())
    ).toEqual(["Columns", "Triggers", "Definition"]);
    await choose("Triggers");
    const list = page.getByTestId("triggers-list");
    await expect.element(list).toHaveTextContent("active_users_insert");
    await expect.element(list).toHaveTextContent("INSTEAD OF INSERT");
    await expectNoAxeViolations(screen.container);
  });

  it("names a view-only tab in the address as Columns on a view", async () => {
    await show("active_users", "indexes");
    await expect.element(tab("Columns")).toHaveAttribute("aria-selected", "true");
  });

  it("shows audit_log's triggers: a WHEN, UPDATE OF, and one disabled", async () => {
    const screen = await show("audit_log", "triggers");
    const list = page.getByTestId("triggers-list");
    await expect.element(list).toHaveTextContent("BEFORE UPDATE");
    await expect.element(list).toHaveTextContent("Update of action");
    await expect.element(list).toHaveTextContent("(OLD.action IS DISTINCT FROM NEW.action)");
    await expect.element(list).toHaveTextContent("AFTER INSERT OR DELETE");
    const states = page.getByTestId("trigger-state").elements();
    expect(states.map((el) => el.textContent?.trim())).toEqual(["Enabled", "Disabled"]);
    await expectNoAxeViolations(screen.container);
  });

  it("says an extension owns spatial_ref_sys and offers no structural change", async () => {
    await show("spatial_ref_sys");
    await expect.element(page.getByTestId("extension-owned")).toHaveTextContent("postgis");
    await expect.element(page.getByTestId("columns-table")).toBeVisible();
    expect(page.getByTestId("add-column").elements()).toHaveLength(0);
    await choose("Triggers");
    expect(page.getByTestId("add-trigger").elements()).toHaveLength(0);
  });

  it("shows legacy's unread facts as Unknown, never as off or empty", async () => {
    const screen = await show("legacy", "triggers");
    await expect
      .element(page.getByTestId("triggers-unknown").getByRole("button"))
      .toHaveTextContent("Unknown");
    expect(page.getByText("No triggers.").elements()).toHaveLength(0);
    await choose("Security");
    await expect.element(page.getByTestId("rls-unknown")).toHaveTextContent("Unknown");
    await expect.element(page.getByTestId("grants-unknown")).toHaveTextContent("Unknown");
    expect(page.getByTestId("rls-state").elements()).toHaveLength(0);
    // The reason is reachable from the keyboard.
    await page.getByTestId("grants-unknown").getByRole("button").element().focus();
    await expect
      .element(page.getByText("The grants could not be read with this connection's role.").last())
      .toBeVisible();
    await expectNoAxeViolations(screen.container);
  });
});

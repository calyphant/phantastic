import { delay } from "msw";
import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { FetchRowsRequest } from "#lib/api/index.ts";
import { readOnlyConnection, unverifiedConnection } from "#lib/testing/api/fixtures/connections.ts";
import { answerRows, gridInput } from "#lib/testing/api/fixtures/grid.ts";
import {
  displayColumns,
  primaryKeyOf,
  sensitiveColumns,
  tableDetails,
} from "#lib/testing/api/fixtures/tables.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./grid.fixture.svelte";
import type { GridState } from "./grid-state.svelte.ts";

// Phase 4 task 24: every row of spreadsheet.md's "Table" states.

function serve(table: string, options: { wait?: number; rows?: Response } = {}) {
  worker.use(
    sessionFresh(),
    handle(
      op.fetchRowsEndpointApiV1TablesConnectionIdTableNameRowsQueryPost,
      async ({ request }) => {
        if (options.wait) await delay(options.wait);
        if (options.rows) return options.rows;
        return answerRows(table, (await request.json()) as FetchRowsRequest);
      }
    ),
    handle(op.listRowLocksEndpointApiV1TablesConnectionIdTableNameLocksGet, () => ({ locks: [] })),
    handle(op.getPrimaryKeyApiV1TablesConnectionIdTableNamePkGet, () => primaryKeyOf(table)),
    handle(op.getTableApiV1SchemaConnectionIdTablesTableNameGet, () => tableDetails[table]),
    ...structureReads()
  );
}

/** The connection-wide reads the grid refetches with its structure. */
const structureReads = () => [
  handle(
    op.getSensitiveColumnsEndpointApiV1TablesConnectionIdSensitiveColumnsGet,
    () => sensitiveColumns
  ),
  handle(
    op.getDisplayColumnsEndpointApiV1TablesConnectionIdDisplayColumnsGet,
    () => displayColumns
  ),
];

const grid = () => page.getByRole("grid", { name: /^Rows of / });

describe("Grid", () => {
  it("shows the rows with each column's type, masked and NULL cells marked", async () => {
    serve("users");
    await render(Fixture, { input: () => gridInput("users") });
    await expect.element(grid()).toBeVisible();
    await expect
      .element(page.getByRole("columnheader", { name: /^email\s*text$/ }))
      .toHaveTextContent("text");
    await expect.element(page.getByText("ada@example.com", { exact: true })).toBeVisible();
    // The masked column shows the mask and says Masked to a screen reader; NULL is marked.
    await expect.element(page.getByText("Masked").first()).toBeInTheDocument();
    await expect.element(page.getByText("NULL").first()).toBeVisible();
    // A bigint past 2^53 is shown exactly.
    await expect.element(page.getByText("9007199254740993", { exact: true })).toBeVisible();
    await expect.element(page.getByTestId("grid-blocker")).not.toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it("shows the active cell in the formula bar and copies whole values, masked ones as the mask", async () => {
    serve("users");
    await render(Fixture, { input: () => gridInput("users") });
    await expect.element(grid()).toBeVisible();
    const cell = (name: string) =>
      page.getByRole("gridcell", { name, exact: true }).element() as HTMLElement;
    cell("ada@example.com").focus();
    await expect.element(page.getByTestId("name-box")).toHaveTextContent("email, row 1");
    await expect.element(page.getByTestId("formula-value")).toHaveTextContent("ada@example.com");

    // A row of the key, the email, the masked ssn and the status, as tab-separated text.
    await userEvent.keyboard("{ArrowLeft}{Shift>}{ArrowRight}{ArrowRight}{ArrowRight}{/Shift}");
    const data = new DataTransfer();
    document.activeElement?.dispatchEvent(
      new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true })
    );
    expect(data.getData("text/plain")).toBe("1\tada@example.com\t••••••\tactive");

    // A NULL cell reads NULL in the bar, never an empty string.
    cell("grace@example.com").focus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
    await expect.element(page.getByTestId("name-box")).toHaveTextContent(/^age, row \d$/);
    await expect.element(page.getByTestId("formula-value")).toHaveTextContent("NULL");
  });

  it("lets a share-link guest read the rows but not select or copy them", async () => {
    serve("users");
    await render(Fixture, { input: () => gridInput("users", { role: null, guest: true }) });
    await expect.element(grid()).toBeVisible();
    (
      page.getByRole("gridcell", { name: "ada@example.com", exact: true }).element() as HTMLElement
    ).focus();
    await userEvent.keyboard("{Shift>}{ArrowDown}{/Shift}");
    expect(document.querySelectorAll('[role="gridcell"][aria-selected="true"]').length).toBe(0);
    const data = new DataTransfer();
    const event = new ClipboardEvent("copy", {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    });
    document.activeElement?.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(data.getData("text/plain")).toBe("");
    // The formula bar is inside the same guard: its text cannot be selected and copied either.
    const bar = page.getByTestId("formula-value").element() as HTMLElement;
    const fromBar = new ClipboardEvent("copy", {
      clipboardData: new DataTransfer(),
      bubbles: true,
      cancelable: true,
    });
    bar.dispatchEvent(fromBar);
    expect(fromBar.defaultPrevented).toBe(true);
    await expect.element(page.getByTestId("grid-blocker")).toBeVisible();
  });

  it("shows the loading state while the first page is read", async () => {
    serve("users", { wait: 300 });
    await render(Fixture, { input: () => gridInput("users", { seedRows: false }) });
    await expect.element(page.getByTestId("grid-loading")).toBeVisible();
    await expect.element(grid()).toBeVisible();
  });

  it("says an empty table is empty under its header, with the column menus still there", async () => {
    serve("invoices");
    const screen = await render(Fixture, { input: () => gridInput("invoices") });
    await expect.element(page.getByText("This table has no rows")).toBeVisible();
    // The header stays: each column is named, and the message is not a row of the grid.
    await expect.element(grid().getByRole("columnheader", { name: /amount/ })).toBeVisible();
    expect(grid().getByText("This table has no rows").elements()).toHaveLength(0);
    expect(grid().getByRole("row").elements()).toHaveLength(1);
    await expectNoAxeViolations(screen.container);
  });

  it("says no rows match a filter and clears it", async () => {
    serve("users");
    await render(Fixture, { input: () => gridInput("users") });
    await page.getByRole("button", { name: "Add filter" }).click();
    await page.getByLabelText("Column", { exact: true }).click();
    // Without the stylesheet the list has no layer above the grid's sticky header, which can
    // cover it: the option is chosen from the keyboard, as a person can.
    await expect.element(page.getByRole("option", { name: "email", exact: true })).toBeVisible();
    await userEvent.keyboard("email{Enter}");
    await expect.element(page.getByLabelText("Column", { exact: true })).toHaveTextContent("email");
    await page.getByLabelText("Value", { exact: true }).fill("nobody@example.com");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect.element(page.getByText("No rows match")).toBeVisible();
    // The columns stay in view beside the message, so it is clear what was filtered.
    await expect
      .element(grid().getByRole("columnheader", { name: /^email\s*text$/ }))
      .toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).first().click();
    await expect.element(page.getByText("ada@example.com", { exact: true })).toBeVisible();
  });

  it("reads a table with no primary key, says paging can repeat, and cannot write", async () => {
    serve("events");
    await render(Fixture, { input: () => gridInput("events") });
    await expect.element(page.getByTestId("grid-blocker")).toHaveTextContent("no primary key");
    await expect.element(page.getByTestId("no-pk-paging")).toBeVisible();
    await expect.element(page.getByText("launch", { exact: true })).toBeVisible();
  });

  it("reads a table whose key column is masked and cannot edit it", async () => {
    serve("accounts");
    await render(Fixture, { input: () => gridInput("accounts") });
    await expect
      .element(page.getByTestId("grid-blocker"))
      .toHaveTextContent("key column is masked");
  });

  it.each([
    ["a viewer", { role: "viewer" }, "Needs"],
    ["a guest", { role: null, guest: true }, "share link"],
    ["a read-only connection", { connection: readOnlyConnection }, "read-only"],
    ["unverified access", { connection: unverifiedConnection }, "check repeats"],
  ])("cannot write as %s, and says why", async (_name, overrides, reason) => {
    serve("users");
    await render(Fixture, { input: () => gridInput("users", overrides) });
    await expect
      .element(page.getByTestId("grid-blocker"))
      .toHaveTextContent(new RegExp(reason, "i"));
  });

  it("shows pending schema changes for this table", async () => {
    const pk = primaryKeyOf("users");
    const pending = {
      ...pk,
      pending_schema_changes: [
        {
          migration_id: "m1",
          label: "Add column nickname",
          status: "pending" as const,
          risk_level: "normal" as const,
          conflict_severity: null,
          conflict_codes: [],
          conflict_options: [],
          conflicts: null,
          affected_objects: [],
          source_action: "add_column" as const,
          source_domain: null,
          version: "1",
        },
      ],
    };
    serve("users");
    worker.use(handle(op.getPrimaryKeyApiV1TablesConnectionIdTableNamePkGet, () => pending));
    const input = gridInput("users");
    input.seeds.pk = { ok: true, data: pending };
    await render(Fixture, { input: () => input });
    await expect
      .element(page.getByTestId("pending-changes"))
      .toHaveTextContent("Add column nickname (pending)");
    // Each change links to its migration's page, which exists in this build (Phase 6 D32).
    await expect
      .element(page.getByRole("link", { name: "Add column nickname (pending)" }))
      .toHaveAttribute("href", expect.stringMatching(/\/migrations\/m1$/));
  });

  it("blocks writes when the structure changed underneath, until reloaded", async () => {
    serve("users");
    let state!: GridState;
    await render(Fixture, {
      input: () => gridInput("users"),
      onready: (g: GridState) => (state = g),
    });
    await expect.element(grid()).toBeVisible();
    state.markStale();
    await expect.element(page.getByTestId("structure-changed")).toBeVisible();
    await page.getByRole("button", { name: "Reload structure" }).click();
    await expect.element(page.getByTestId("structure-changed")).not.toBeInTheDocument();
  });

  it("shows the asleep banner with Wake up on a 503, and reads again after waking", async () => {
    let asleep = true;
    worker.use(
      sessionFresh(),
      handle(
        op.fetchRowsEndpointApiV1TablesConnectionIdTableNameRowsQueryPost,
        async ({ request }) =>
          asleep
            ? problem(503, { code: "DATABASE_UNAVAILABLE" })
            : answerRows("users", (await request.json()) as FetchRowsRequest)
      ),
      handle(op.listRowLocksEndpointApiV1TablesConnectionIdTableNameLocksGet, () => ({
        locks: [],
      })),
      handle(op.getPrimaryKeyApiV1TablesConnectionIdTableNamePkGet, () =>
        asleep ? problem(503, { code: "DATABASE_UNAVAILABLE" }) : primaryKeyOf("users")
      ),
      handle(op.getTableApiV1SchemaConnectionIdTablesTableNameGet, () => tableDetails.users),
      ...structureReads(),
      handle(op.pingConnectionApiV1ConnectionsConnectionIdPingPost, () => {
        asleep = false;
        return { success: true, message: "Awake.", was_sleeping: true } as never;
      }),
      handle(op.getConnectionApiV1ConnectionsConnectionIdGet, () => gridInput("users").connection),
      handle(
        op.listConnectionsApiV1ConnectionsGet,
        () => ({ items: [], total: 0, limit: 50, offset: 0 }) as never
      )
    );
    await render(Fixture, { input: () => gridInput("users", { seedRows: false }) });
    await expect.element(page.getByTestId("asleep-banner")).toBeVisible();
    await page.getByRole("button", { name: "Wake up" }).click();
    await expect.element(page.getByText("ada@example.com", { exact: true })).toBeVisible();
    await expect.element(page.getByTestId("asleep-banner")).not.toBeInTheDocument();
  });

  it("sorts through the column header with the key as the tie-break (D5)", async () => {
    const sorts: unknown[] = [];
    worker.use(
      sessionFresh(),
      handle(
        op.fetchRowsEndpointApiV1TablesConnectionIdTableNameRowsQueryPost,
        async ({ request }) => {
          const body = (await request.json()) as FetchRowsRequest;
          sorts.push(body.sort);
          return answerRows("users", body);
        }
      ),
      handle(op.listRowLocksEndpointApiV1TablesConnectionIdTableNameLocksGet, () => ({
        locks: [],
      })),
      ...structureReads()
    );
    await render(Fixture, { input: () => gridInput("users") });
    await page.getByRole("columnheader", { name: /^email\s*text$/ }).click();
    await expect
      .poll(() => sorts.at(-1))
      .toEqual([
        { column: "email", direction: "asc" },
        { column: "id", direction: "asc" },
      ]);
    // A masked column offers no sort.
    await expect
      .element(page.getByRole("columnheader", { name: /^ssn/ }))
      .not.toHaveAttribute("aria-sort");
    await userEvent.keyboard("{Escape}");
  });
});

import { delay } from "msw";
import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { CONNECTION_ID, tableLists } from "#lib/testing/api/fixtures/tables.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./list.fixture.svelte";

// Phase 4 task 19: the Tables list in each of its states.

const props = { workspaceId: workspaces.owner.id, connectionId: CONNECTION_ID, schema: "public" };

const answer = (schema: string) =>
  handle(op.listTablesApiV1TablesConnectionIdGet, ({ request }) => {
    expect(new URL(request.url).searchParams.get("schema_name")).toBe(schema);
    return { tables: tableLists[schema] ?? [] };
  });

describe("TableList", () => {
  it("shows the loading state, then every table with its type, size and estimate", async () => {
    worker.use(
      sessionFresh(),
      handle(op.listTablesApiV1TablesConnectionIdGet, async () => {
        await delay(150);
        return { tables: tableLists.public };
      })
    );
    await render(Fixture, props);
    await expect.element(page.getByRole("status")).toBeVisible();
    const grid = page.getByRole("grid", { name: "Tables in public" });
    await expect.element(grid).toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "users", exact: true }))
      .toHaveAttribute("href", `/w/${props.workspaceId}/c/${CONNECTION_ID}/tables/public/users`);
    await expect.element(page.getByText("View", { exact: true })).toBeVisible();
    await expect.element(page.getByText("Foreign", { exact: true })).toBeVisible();
    await expect.element(page.getByText("about 3", { exact: true })).toBeVisible();
    await expect.element(page.getByText("about 100,000", { exact: true })).toBeVisible();
    await expectNoAxeViolations(document.body);
  });

  it("reads a missing size and a negative or missing estimate as Unknown, never a number", async () => {
    worker.use(sessionFresh(), answer("public"));
    await render(Fixture, props);
    await expect.element(page.getByRole("link", { name: "events" })).toBeVisible();
    // events (-1, no size), active_users and remote_orders (no estimate, no size).
    expect(page.getByText("Unknown", { exact: true }).elements().length).toBeGreaterThanOrEqual(5);
    await expect.element(page.getByText("about -1")).not.toBeInTheDocument();
  });

  it("lists a name the routes refuse without a link, and says why", async () => {
    worker.use(sessionFresh(), answer("public"));
    await render(Fixture, props);
    const refused = page.getByTestId("table-refused");
    await expect.element(refused).toHaveTextContent("Order-Items");
    await expect.element(refused).toHaveTextContent("letters, digits and underscores only");
    await expect.element(page.getByRole("link", { name: "Order-Items" })).not.toBeInTheDocument();
  });

  it("filters by name", async () => {
    worker.use(sessionFresh(), answer("public"));
    await render(Fixture, props);
    await page.getByRole("searchbox").fill("line");
    await expect.element(page.getByRole("link", { name: "line_items" })).toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "users", exact: true }))
      .not.toBeInTheDocument();
    await userEvent.clear(page.getByRole("searchbox"));
    await expect.element(page.getByRole("link", { name: "users", exact: true })).toBeVisible();
  });

  it("says a schema with no tables is empty", async () => {
    worker.use(sessionFresh(), answer("Weird-Schema"));
    await render(Fixture, { ...props, schema: "Weird-Schema" });
    await expect.element(page.getByText("No tables in Weird-Schema")).toBeVisible();
    await expectNoAxeViolations(document.body);
  });

  it("shows a failed read as an error with Retry, not as empty", async () => {
    worker.use(
      sessionFresh(),
      handle(op.listTablesApiV1TablesConnectionIdGet, () =>
        problem(500, { code: "INTERNAL", error: "boom" })
      )
    );
    await render(Fixture, props);
    await expect.element(page.getByRole("button", { name: /Retry|Try again/ })).toBeVisible();
    await expect.element(page.getByText("No tables in public")).not.toBeInTheDocument();
  });

  it("starts from the page's seed without a request", async () => {
    worker.use(sessionFresh());
    await render(Fixture, {
      ...props,
      schema: "sales",
      seed: { data: { tables: tableLists.sales }, loadedAt: Date.now() },
    });
    await expect.element(page.getByRole("link", { name: "invoices" })).toBeVisible();
  });
});

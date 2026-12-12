import { beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { RouteId } from "#lib/features/shell/routes.ts";
import { SERIES } from "#lib/testing/api/fixtures/migrations.ts";
import { projectedOf, tableListOf } from "#lib/testing/api/fixtures/schema.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./list.fixture.svelte";

// Phase 5 tasks 20, 21 and 23: the Schema list in each of its states.

const nav = vi.hoisted(() => ({
  url: new URL("http://localhost/w/x/c/y/schema/public"),
  goto: vi.fn(async () => {}),
}));
vi.mock("$app/state", () => ({
  page: {
    get url() {
      return nav.url;
    },
  },
}));
vi.mock("$app/navigation", () => ({ goto: nav.goto }));

const TABLE_PAGE: RouteId = "/w/[workspaceId]/c/[connectionId]/schema/[schema]/tables/[table]";
const props = { workspaceId: workspaces.owner.id, connectionId: CONNECTION_ID, schema: "public" };
let projectedReads = 0;
let projectedUrls: string[] = [];

const answers = () => [
  sessionFresh(),
  handle(op.listTablesApiV1SchemaConnectionIdTablesGet, ({ request }) =>
    tableListOf(new URL(request.url).searchParams.get("schema_name") ?? "")
  ),
  handle(op.getProjectedSchemaApiV1SchemaConnectionIdProjectedGet, ({ request }) => {
    projectedReads += 1;
    projectedUrls.push(request.url);
    return projectedOf(new URL(request.url).searchParams.get("schema_name") ?? "");
  }),
];

beforeEach(() => {
  nav.url = new URL("http://localhost/w/x/c/y/schema/public");
  nav.goto.mockClear();
  projectedReads = 0;
  projectedUrls = [];
});

describe("SchemaList", () => {
  it("shows each kind with its badge, the estimates, and passes axe", async () => {
    worker.use(...answers());
    await render(Fixture, props);
    const grid = page.getByRole("grid", { name: "Tables and views in public" });
    await expect.element(grid).toBeVisible();
    await expect.element(page.getByText("View", { exact: true })).toBeVisible();
    await expect.element(page.getByText("Materialized view", { exact: true })).toBeVisible();
    await expect.element(page.getByTestId("partitioned")).toHaveTextContent("Partitioned");
    await expect.element(page.getByText("about 1,284", { exact: true })).toBeVisible();
    await expect.element(page.getByText("about 0", { exact: true })).toBeVisible();
    expect(page.getByText("Unknown", { exact: true }).elements().length).toBeGreaterThanOrEqual(2);
    await expectNoAxeViolations(document.body);
  });

  it("hides the twelve partitions until asked, and links each to its parent", async () => {
    worker.use(...answers());
    await render(Fixture, { ...props, pages: new Set([TABLE_PAGE]) });
    await expect
      .element(page.getByTestId("partitions-hidden"))
      .toHaveTextContent("12 partitions hidden");
    await expect
      .element(page.getByText("measurements_2026_01", { exact: true }))
      .not.toBeInTheDocument();
    await page.getByRole("switch", { name: "Show partitions" }).click();
    await expect.element(page.getByRole("link", { name: "measurements_2026_01" })).toBeVisible();
    await expect
      .element(page.getByTestId("partition-of").first())
      .toHaveAttribute(
        "href",
        `/w/${props.workspaceId}/c/${CONNECTION_ID}/schema/public/tables/measurements`
      );
  });

  it("lists names without links while the table page does not exist", async () => {
    worker.use(...answers());
    await render(Fixture, { ...props, pages: new Set<RouteId>() });
    await expect.element(page.getByTestId("schema-table-name").first()).toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "users", exact: true }))
      .not.toBeInTheDocument();
  });

  it("filters by kind and by name", async () => {
    worker.use(...answers());
    await render(Fixture, props);
    await page.getByTestId("schema-kind").click();
    await page.getByRole("option", { name: "Views", exact: true }).click();
    await expect.element(page.getByText("active_users", { exact: true })).toBeVisible();
    await expect.element(page.getByText("orders", { exact: true })).not.toBeInTheDocument();
    await page.getByTestId("schema-kind").click();
    await page.getByRole("option", { name: "All kinds" }).click();
    await page.getByRole("searchbox").fill("emp");
    await expect.element(page.getByText("employees", { exact: true })).toBeVisible();
    await expect.element(page.getByText("orders", { exact: true })).not.toBeInTheDocument();
  });

  it("shows the empty schema", async () => {
    worker.use(...answers());
    await render(Fixture, { ...props, schema: "Weird-Schema" });
    await expect.element(page.getByText("Weird-Schema has no tables or views")).toBeVisible();
  });

  it("reads the projected schema only while the toggle is on, and marks the changed table", async () => {
    worker.use(...answers());
    const screen = await render(Fixture, props);
    await expect.element(page.getByTestId("pending-banner")).toBeVisible();
    expect(projectedReads).toBe(0);
    await page.getByTestId("view-projected").click();
    expect(nav.goto).toHaveBeenCalledWith(expect.stringContaining("view=projected"), {
      replace: true,
      reset: false,
    });
    await screen.unmount();
    nav.url = new URL("http://localhost/w/x/c/y/schema/public?view=projected");
    await render(Fixture, props);
    await expect.element(page.getByTestId("changed-by-pending")).toBeVisible();
    expect(projectedReads).toBe(1);
  });

  it("sends series_id on the projected read only when ?series= is set (Phase 6 task 62, D26)", async () => {
    worker.use(...answers());
    nav.url = new URL(
      `http://localhost/w/x/c/y/schema/public?view=projected&series=${SERIES.billing.id}`
    );
    const screen = await render(Fixture, props);
    await expect.element(page.getByTestId("changed-by-pending")).toBeVisible();
    expect(projectedUrls).toHaveLength(1);
    expect(new URL(projectedUrls[0]!).searchParams.get("series_id")).toBe(SERIES.billing.id);
    await screen.unmount();
    nav.url = new URL("http://localhost/w/x/c/y/schema/public?view=projected");
    await render(Fixture, props);
    await expect.element(page.getByTestId("changed-by-pending")).toBeVisible();
    expect(projectedUrls).toHaveLength(2);
    expect(new URL(projectedUrls[1]!).searchParams.get("series_id")).toBeNull();
  });

  it("disables the toggle with Nothing pending when the schema has none", async () => {
    worker.use(...answers());
    await render(Fixture, { ...props, schema: "sales" });
    await expect.element(page.getByTestId("view-projected")).toBeDisabled();
    await expect.element(page.getByText("Nothing pending", { exact: true })).toBeVisible();
    await expect.element(page.getByTestId("pending-banner")).not.toBeInTheDocument();
    void userEvent;
  });
});

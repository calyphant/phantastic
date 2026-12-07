import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { indexMethods } from "#lib/testing/api/fixtures/schema.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { structureReads } from "#lib/testing/api/structure.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import BodyFixture from "./structure-body.fixture.svelte";
import Fixture from "./structure.fixture.svelte";

// Phase 5 task 35: the Structure panel beside the grid, and the nested host its editors open in.

vi.mock("$app/state", async () => ({
  page: (await import("#lib/testing/nav.svelte.ts")).nav.page,
}));
vi.mock("$app/navigation", async () => ({
  goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto,
}));

const GRID = `/w/${workspaces.owner.id}/c/${readWriteConnection.id}/tables/public/users`;

const structure = {
  workspaceId: workspaces.owner.id,
  connection: readWriteConnection,
  role: "owner",
  guest: false,
  impersonating: false,
  schema: "public",
  table: "users",
  seed: null,
  sensitiveSeed: null,
};

let detailReads = 0;
beforeEach(async () => {
  nav.reset(GRID);
  detailReads = 0;
  // The handlers go in first: the last test's fixture stays mounted until the next render, and
  // the resize below can wake its queries.
  // Add index reads the methods when it opens, and may do so after its test has finished.
  worker.use(
    sessionFresh(),
    handle(op.listIndexMethodsApiV1SchemaIndexMethodsGet, () => structuredClone(indexMethods)),
    ...structureReads({ onDetail: () => (detailReads += 1) })
  );
  // Wide enough for the docked panel; a phone shows the same body in a sheet.
  await page.viewport(1280, 800);
});

const panel = () => page.getByRole("complementary", { name: "Structure of users" });

describe("StructurePanel", () => {
  it("shows the table's tabs in the shell's panel, keeping its tab out of the URL", async () => {
    await render(Fixture, { structure });
    await page.getByRole("button", { name: "Open structure" }).click();
    await expect.element(panel().getByTestId("columns-table")).toBeVisible();
    await expect.element(page.getByTestId("showing")).toHaveTextContent("true");
    await expect
      .element(panel().getByRole("link", { name: "Open in Schema" }))
      .toHaveAttribute(
        "href",
        `/w/${workspaces.owner.id}/c/${readWriteConnection.id}/schema/public/tables/users`
      );
    // The page's own header (rename, drop, Browse data) stays on the page.
    await expect.element(panel().getByTestId("table-header")).not.toBeInTheDocument();
    await expectNoAxeViolations(page.getByRole("complementary").element());

    await panel().getByRole("tab", { name: "Security" }).click();
    await expect
      .element(panel().getByRole("tab", { name: "Security" }))
      .toHaveAttribute("aria-selected", "true");
    expect(nav.goto).not.toHaveBeenCalled();
    expect(detailReads).toBe(1);
  });

  it("opens on the tab it is asked for", async () => {
    await render(Fixture, { structure });
    await page.getByRole("button", { name: "Open on indexes" }).click();
    await expect
      .element(panel().getByRole("tab", { name: "Indexes" }))
      .toHaveAttribute("aria-selected", "true");
  });

  it("opens an editor inside itself, and drops it when another panel takes its place", async () => {
    await render(Fixture, { structure });
    await page.getByRole("button", { name: "Open structure" }).click();
    await panel().getByTestId("add-column").click();
    await expect.element(panel().getByTestId("structure-editor")).toBeVisible();
    await expect.element(panel().getByTestId("structure-tabs")).not.toBeVisible();

    await page.getByRole("button", { name: "Open another" }).click();
    await expect.element(page.getByText("Another panel's body")).toBeVisible();
    await expect.element(page.getByTestId("showing")).toHaveTextContent("false");

    // Back again, it shows the tabs: the editor went with the panel.
    await page.getByRole("button", { name: "Open structure" }).click();
    await expect.element(panel().getByTestId("columns-table")).toBeVisible();
    await expect.element(panel().getByTestId("structure-editor")).not.toBeInTheDocument();
  });

  it("closes with the page that opened it", async () => {
    await render(Fixture, { structure });
    await page.getByRole("button", { name: "Open structure" }).click();
    await expect.element(panel()).toBeVisible();
    await page.getByRole("button", { name: "Leave page" }).click();
    await expect.element(panel()).not.toBeInTheDocument();
  });
});

describe("StructurePanel's column requests", () => {
  it("opens the column's editor with the type picker focused", async () => {
    await render(Fixture, { structure });
    await page.getByRole("button", { name: "Change email's type" }).click();
    const editor = panel().getByTestId("structure-editor");
    await expect.element(editor.getByLabelText("Change the type")).toBeChecked();
    await expect
      .element(editor.getByTestId("alter-column-form").getByRole("combobox"))
      .toHaveFocus();
  });

  it("opens Add index with the column chosen", async () => {
    await render(Fixture, { structure });
    await page.getByRole("button", { name: "Index email" }).click();
    await expect
      .element(panel().getByTestId("structure-editor").getByLabelText("email", { exact: true }))
      .toBeChecked();
  });

  it("opens nothing for a column the table lacks", async () => {
    await render(Fixture, { structure });
    await page.getByRole("button", { name: "Rename a missing column" }).click();
    await expect.element(panel().getByTestId("columns-table")).toBeVisible();
    await expect.element(panel().getByTestId("structure-editor")).not.toBeInTheDocument();
  });

  it("opens nothing for a viewer", async () => {
    await render(Fixture, { structure: { ...structure, role: "viewer" } });
    await page.getByRole("button", { name: "Change email's type" }).click();
    await expect.element(panel().getByTestId("columns-table")).toBeVisible();
    await expect.element(panel().getByTestId("structure-editor")).not.toBeInTheDocument();
  });
});

describe("StructureBody", () => {
  it("leads back to the tabs, focusing the way back, then what opened the editor", async () => {
    const onclosed = vi.fn();
    await render(BodyFixture, { structure, onclosed });
    await expect.element(page.getByTestId("columns-table")).toBeVisible();
    await page.getByRole("button", { name: "Open draft" }).click();
    await expect.element(page.getByRole("button", { name: "Back to the structure" })).toHaveFocus();
    await expect.element(page.getByTestId("structure-tabs")).not.toBeVisible();

    await page.getByRole("button", { name: "Back to the structure" }).click();
    await expect.element(page.getByTestId("columns-table")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Open draft" })).toHaveFocus();
    expect(onclosed).toHaveBeenCalledOnce();
  });

  it("asks before a draft is lost, and keeps it when the person keeps working", async () => {
    const onclosed = vi.fn();
    await render(BodyFixture, { structure, onclosed });
    await page.getByRole("button", { name: "Open draft" }).click();
    await page.getByLabelText("Draft").fill("half a column");
    await page.getByRole("button", { name: "Back to the structure" }).click();

    const ask = page.getByRole("alertdialog");
    await expect.element(ask).toBeVisible();
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect.element(page.getByLabelText("Draft")).toHaveValue("half a column");
    expect(onclosed).not.toHaveBeenCalled();

    await page.getByRole("button", { name: "Back to the structure" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Discard" }).click();
    await expect.element(page.getByTestId("columns-table")).toBeVisible();
    expect(onclosed).toHaveBeenCalledOnce();
  });
});

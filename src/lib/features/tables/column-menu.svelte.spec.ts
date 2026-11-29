import "../../../routes/layout.css";
import { toast } from "svelte-sonner";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent, type Locator } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { FetchRowsRequest } from "#lib/api/index.ts";
import { readOnlyConnection } from "#lib/testing/api/fixtures/connections.ts";
import { answerRows, gridInput } from "#lib/testing/api/fixtures/grid.ts";
import { handle, op } from "#lib/testing/api/handlers.ts";
import { serveTable, unmountEditor } from "#lib/testing/api/table-server.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./editor.fixture.svelte";

// Phase 4 tasks 54 to 56 (D19 to D21): the column menu in the header, and the right-click menu
// on a cell, a header and a row, with what each role may see. Menus are layered by the
// stylesheet's z-index scale, so this spec loads it, as the shell spec does.

// A desktop window: the menus open beside columns that a phone-sized frame would leave off screen.
afterEach(async () => {
  await unmountEditor();
  // The viewport is the browser's, not the file's: put back the size the other specs expect.
  await page.viewport(414, 896);
});
beforeEach(async () => {
  toast.dismiss();
  await page.viewport(1280, 800);
});

type Overrides = Parameters<typeof gridInput>[1];
const mount = (overrides: Overrides = {}) =>
  render(Fixture, { input: () => gridInput("users", overrides) });
const grid = () => page.getByRole("grid", { name: /^Rows of / });
const cell = (name: string) => page.getByRole("gridcell", { name, exact: true });

async function openColumnMenu(column: string) {
  await expect.element(grid()).toBeVisible();
  const trigger = page.getByTestId(`column-menu-${column}`);
  await expect.element(trigger).toBeInTheDocument();
  // Spec pages load without the stylesheet, so the button is pressed as an element.
  (trigger.element() as HTMLElement).click();
  await expect.element(page.getByRole("menu")).toBeVisible();
}

/** A right click where the cell is, as the browser sends it. */
async function rightClick(target: Locator) {
  await expect.element(target).toBeInTheDocument();
  const element = target.element() as HTMLElement;
  const box = element.getBoundingClientRect();
  element.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: box.left + 4,
      clientY: box.top + 4,
    })
  );
  await expect.element(page.getByTestId("cell-menu")).toBeVisible();
}

const item = (name: string | RegExp) => page.getByRole("menuitem", { name });

/** Opening and closing animations done, so contrast is measured on what stays on screen. */
const settled = () => Promise.all(document.getAnimations().map((animation) => animation.finished));

describe("the column menu (tasks 54 to 56)", () => {
  it("sorts, hides and starts a filter, and shows every column again", async () => {
    const sent: FetchRowsRequest[] = [];
    serveTable("users");
    worker.use(
      handle(
        op.fetchRowsEndpointApiV1TablesConnectionIdTableNameRowsQueryPost,
        async ({ request }) => {
          const body = (await request.json()) as FetchRowsRequest;
          sent.push(body);
          return answerRows("users", body);
        }
      )
    );
    await mount();
    await openColumnMenu("age");
    await settled();
    await expectNoAxeViolations(document.body);
    await item("Sort descending").click();
    await expect.poll(() => sent.at(-1)?.sort?.[0]).toEqual({ column: "age", direction: "desc" });

    await openColumnMenu("age");
    await item("Hide column").click();
    await expect.element(page.getByRole("columnheader", { name: /^age/ })).not.toBeInTheDocument();
    await page.getByTestId("show-all-columns").click();
    await expect.element(page.getByRole("columnheader", { name: /^age/ })).toBeVisible();

    await openColumnMenu("email");
    await item("Filter on this column…").click();
    await expect.element(page.getByTestId("filter-form")).toBeVisible();
  });

  it("gives an editor no display column or mask items", async () => {
    serveTable("users");
    await mount({ role: "editor" });
    await openColumnMenu("age");
    await expect.element(item("Sort ascending")).toBeVisible();
    await expect.element(item("Use as display column")).not.toBeInTheDocument();
    await expect.element(item("Mask values")).not.toBeInTheDocument();
  });

  it("lets an admin set the display column and mask on a read-only connection", async () => {
    const calls = serveTable("users");
    await mount({ role: "admin", connection: readOnlyConnection });
    await openColumnMenu("age");
    await expect.element(item("Mask values")).toBeVisible();
    await item("Use as display column").click();
    await expect.poll(() => calls.displayColumn.length).toBe(1);
    expect(calls.displayColumn[0].body).toEqual({
      schema_name: "public",
      table_name: "users",
      column: "age",
    });
    await expect.element(page.getByText("age is now the display column.")).toBeVisible();
    // A masked column is never offered as the display column, and is unmasked instead.
    await openColumnMenu("ssn");
    await expect.element(item("Use as display column")).not.toBeInTheDocument();
    await expect.element(item("Unmask values")).toBeVisible();
  });

  it("reads the list before masking and says a key column ends editing", async () => {
    const calls = serveTable("users");
    await mount({ role: "owner" });
    await openColumnMenu("id");
    await item("Mask values").click();
    const dialog = page.getByRole("alertdialog");
    await expect.element(dialog).toHaveTextContent("can no longer be edited or deleted here");
    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
    await settled();
    await expectNoAxeViolations(document.body);
    const readsBefore = calls.sensitiveReads;
    await dialog.getByRole("button", { name: "Mask values" }).click();
    await expect.poll(() => calls.sensitive.length).toBe(1);
    expect(calls.sensitiveReads).toBeGreaterThan(readsBefore);
    // The table's whole list, as read, with the column added.
    expect(calls.sensitive[0].body).toEqual({
      schema_name: "public",
      table_name: "users",
      columns: ["ssn", "id"],
    });
    // The structure is read again before the notice, so nothing is left in flight.
    await expect.element(page.getByText("Values of id are masked.")).toBeVisible();
  });

  it("unmasks only after the column's name is typed", async () => {
    const calls = serveTable("users");
    await mount({ role: "owner" });
    await openColumnMenu("ssn");
    await item("Unmask values").click();
    const dialog = page.getByRole("alertdialog");
    const confirm = dialog.getByRole("button", { name: "Unmask values" });
    await expect.element(confirm).toBeDisabled();
    await dialog.getByRole("textbox").fill("ssn");
    await confirm.click();
    await expect.poll(() => calls.sensitive.length).toBe(1);
    expect(calls.sensitive[0].body).toMatchObject({ columns: [] });
    await expect.element(page.getByText("Values of ssn are shown again.")).toBeVisible();
  });
});

describe("the right-click menu", () => {
  it("copies a cell, filters by its value and sets it to NULL through the save path", async () => {
    const sent: FetchRowsRequest[] = [];
    const calls = serveTable("users");
    worker.use(
      handle(
        op.fetchRowsEndpointApiV1TablesConnectionIdTableNameRowsQueryPost,
        async ({ request }) => {
          const body = (await request.json()) as FetchRowsRequest;
          sent.push(body);
          return answerRows("users", body);
        }
      )
    );
    await mount();
    await expect.element(grid()).toBeVisible();
    await rightClick(cell("36"));
    await expect.element(item(/^Copy/)).toBeVisible();
    await expect.element(item("Edit cell")).toBeVisible();
    await expect.element(item("Delete row…")).toBeVisible();
    await settled();
    await expectNoAxeViolations(document.body);
    await item("Filter by this value").click();
    await expect
      .poll(() => sent.at(-1)?.filters)
      .toEqual([{ column: "age", operator: "eq", value: 36 }]);

    await rightClick(cell("36"));
    const reads = sent.length;
    await item("Set to NULL").click();
    await expect.poll(() => calls.updates.length).toBe(1);
    expect(calls.updates[0].body.data).toEqual({ age: null });
    await expect.poll(() => calls.releases.length).toBeGreaterThanOrEqual(1);
    // The write reads the window again; it lands before the test ends.
    await expect.poll(() => sent.length).toBeGreaterThan(reads);
  });

  it("opens the delete preview for the row from the menu", async () => {
    const calls = serveTable("users");
    await mount();
    await expect.element(grid()).toBeVisible();
    await rightClick(cell("grace@example.com"));
    await item("Delete row…").click();
    await expect.element(page.getByTestId("delete-row-preview")).toBeVisible();
    expect(calls.deletes[0].query).toMatchObject({ pk_column: "id", confirmed: "false" });
  });

  it("opens the column's items on a header", async () => {
    serveTable("users");
    await mount();
    await expect.element(grid()).toBeVisible();
    await rightClick(page.getByRole("columnheader", { name: /^email\s*text/ }));
    await expect.element(item("Sort ascending")).toBeVisible();
    await expect.element(item(/^Copy/)).not.toBeInTheDocument();
  });

  it("offers a share-link guest no Copy and nothing that writes", async () => {
    serveTable("users");
    await mount({ role: null, guest: true });
    await expect.element(grid()).toBeVisible();
    await rightClick(cell("36"));
    await expect.element(item("Filter by this value")).toBeVisible();
    await expect.element(item(/^Copy/)).not.toBeInTheDocument();
    await expect.element(item("Edit cell")).not.toBeInTheDocument();
    await expect.element(item("Delete row…")).not.toBeInTheDocument();
  });

  it("opens from the keyboard on the active cell", async () => {
    serveTable("users");
    await mount();
    await expect.element(grid()).toBeVisible();
    (cell("36").element() as HTMLElement).focus();
    await userEvent.keyboard("{Shift>}{F10}{/Shift}");
    await expect.element(page.getByTestId("cell-menu")).toBeVisible();
    await expect.element(item("Edit cell")).toBeVisible();
  });
});

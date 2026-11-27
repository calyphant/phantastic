import { delay } from "msw";
import { toast } from "svelte-sonner";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent, type Locator } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { gridInput } from "#lib/testing/api/fixtures/grid.ts";
import { primaryKeyOf, readRows, SCHEMA_EPOCH } from "#lib/testing/api/fixtures/tables.ts";
import { problem } from "#lib/testing/api/handlers.ts";
import { serveTable, unmountEditor, type TableAnswers } from "#lib/testing/api/table-server.ts";
import Fixture from "./editor.fixture.svelte";
import type { GridState } from "./grid/grid-state.svelte.ts";

// Every write path of the table editor waits on the same gates: nothing is offered while the
// structure is unread (C7), nothing is sent across a structure change or a blocker (C12, D9),
// a `429` holds the inline save as it holds the panel's, and a preview that is not the latest
// never lands (review of PR #53, tasks 1 to 8 and 11).

afterEach(unmountEditor);
beforeEach(() => {
  toast.dismiss();
});

const grid = () => page.getByRole("grid", { name: /^Rows of / });
const cell = (name: string) => page.getByRole("gridcell", { name, exact: true });

/** The table served with an epoch the spec can move, and the grid state it drives. */
async function mountMovable(answers: TableAnswers = {}) {
  let epoch = SCHEMA_EPOCH;
  const calls = serveTable("users", {
    ...answers,
    pk: () => ({ ...primaryKeyOf("users"), schema_epoch: epoch }),
  });
  let state!: GridState;
  await render(Fixture, {
    input: () => gridInput("users"),
    onready: (grid: GridState) => (state = grid),
  });
  await expect.element(grid()).toBeVisible();
  /** A schema change lands: the key is read again with the next epoch. */
  const moveStructure = async () => {
    epoch += 1;
    await state.invalidateStructure();
    await expect.element(page.getByTestId("structure-changed")).toBeVisible();
  };
  return { calls, moveStructure };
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

/** A menu item, chosen as an element: spec pages load without the stylesheet, so the grid's
 * borders can sit over a menu at a point on the page. */
async function pick(item: Locator) {
  await expect.element(item).toBeVisible();
  (item.element() as HTMLElement).click();
}

describe("while the structure is unread", () => {
  it("offers no write and says editing waits for it", async () => {
    serveTable("users", { pk: () => problem(500, { code: "INTERNAL_ERROR" }) });
    await render(Fixture, { input: () => gridInput("users", { pkFailed: 500 }) });
    await expect.element(page.getByTestId("grid-blocker")).toHaveTextContent(/waits until/);
    await expect.element(page.getByTestId("new-row")).not.toBeInTheDocument();
    await expect.element(page.getByTestId("open-row")).not.toBeInTheDocument();
  });
});

describe("after the structure changed", () => {
  it("does not send an inline edit, and keeps it with the reason", async () => {
    const { calls, moveStructure } = await mountMovable();
    await cell("ada@example.com").dblClick();
    await expect.poll(() => calls.claims.length).toBe(1);
    await userEvent.keyboard("{Control>}a{/Control}ada@calyphant.dev");
    await moveStructure();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByTestId("inline-email")).toBeVisible();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(calls.updates).toHaveLength(0);
  });

  it("does not undo, and says why", async () => {
    const { calls, moveStructure } = await mountMovable();
    await page.getByRole("button", { name: "Open row 1" }).click();
    const age = page.getByLabelText("age", { exact: true });
    await age.click();
    await userEvent.keyboard("{Control>}a{/Control}37");
    await page.getByTestId("row-save").click();
    await expect.poll(() => calls.updates.length).toBe(1);
    await moveStructure();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.element(page.getByText("The change could not be undone.")).toBeVisible();
    expect(calls.updates).toHaveLength(1);
  });

  it("holds the bulk edit's Confirm", async () => {
    const { calls, moveStructure } = await mountMovable();
    (
      page.getByRole("checkbox", { name: "Select row 1", exact: true }).element() as HTMLElement
    ).click();
    await page.getByTestId("bulk-edit-open").click();
    await page.getByTestId("bulk-add-column").click();
    await page.getByRole("option", { name: /^age/ }).click();
    await page.getByLabelText("age", { exact: true }).click();
    await userEvent.keyboard("40");
    await page.getByTestId("bulk-preview-button").click();
    await expect.element(page.getByTestId("bulk-confirm")).toBeEnabled();
    await moveStructure();
    await expect.element(page.getByTestId("bulk-confirm")).toBeDisabled();
    expect(calls.bulkUpdates).toHaveLength(1);
  });
});

describe("a bulk edit preview in flight", () => {
  it("cannot have its columns changed under it", async () => {
    const { calls } = await mountMovable({
      bulkUpdate: async () => {
        await delay(400);
        return {
          confirmed: false,
          confirm_token: "upd-tok",
          summary: { would_update: 1, not_found: 0, locked: 0, stale: 0 },
          preview: [],
        };
      },
    });
    (
      page.getByRole("checkbox", { name: "Select row 1", exact: true }).element() as HTMLElement
    ).click();
    await page.getByTestId("bulk-edit-open").click();
    await page.getByTestId("bulk-add-column").click();
    await page.getByRole("option", { name: /^age/ }).click();
    await page.getByLabelText("age", { exact: true }).click();
    await userEvent.keyboard("40");
    await page.getByTestId("bulk-preview-button").click();
    await expect.poll(() => calls.bulkUpdates.length).toBe(1);
    await expect.element(page.getByRole("button", { name: "Stop setting age" })).toBeDisabled();
    await expect.element(page.getByTestId("bulk-add-column")).toBeDisabled();
  });
});

describe("deleting one row", () => {
  it("shows the preview of the row asked for, never a late one for another row", async () => {
    const rows = readRows("users");
    serveTable("users", {
      remove: async (_body, info) => {
        const key = String(info.params.pk_value);
        // Row 1's preview answers only after the dialog was closed and opened on another row.
        if (key === "1") await delay(500);
        const row = rows.find((r) => String(r.id) === key);
        return { confirmed: false, row, confirm_token: `tok-${key}`, message: "m" };
      },
    });
    await render(Fixture, { input: () => gridInput("users") });
    await expect.element(grid()).toBeVisible();
    await rightClick(cell("ada@example.com"));
    await pick(page.getByTestId("cell-menu-delete"));
    await expect.element(page.getByRole("alertdialog")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("alertdialog")).not.toBeInTheDocument();
    await rightClick(cell("grace@example.com"));
    await pick(page.getByTestId("cell-menu-delete"));
    const preview = page.getByTestId("delete-row-preview");
    await expect.element(preview).toHaveTextContent("grace@example.com");
    await new Promise((resolve) => setTimeout(resolve, 600));
    await expect.element(preview).toHaveTextContent("grace@example.com");
    await expect.element(preview).not.toHaveTextContent("ada@example.com");
  });
});

describe("an inline save refused with 429", () => {
  it("holds Enter for Retry-After, as the panel holds Save", async () => {
    const { calls } = await mountMovable({
      update: () => problem(429, { code: "RATE_LIMITED" }, { retryAfter: 30 }),
    });
    await cell("ada@example.com").dblClick();
    await expect.poll(() => calls.claims.length).toBe(1);
    await userEvent.keyboard("{Control>}a{/Control}ada@calyphant.dev{Enter}");
    await expect.poll(() => calls.updates.length).toBe(1);
    await userEvent.keyboard("{Enter}");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(calls.updates).toHaveLength(1);
    await expect.element(page.getByTestId("inline-email")).toBeVisible();
  });
});

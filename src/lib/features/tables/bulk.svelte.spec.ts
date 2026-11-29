import { toast } from "svelte-sonner";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { gridInput } from "#lib/testing/api/fixtures/grid.ts";
import { otherHolder, readRows, SCHEMA_EPOCH } from "#lib/testing/api/fixtures/tables.ts";
import { problem } from "#lib/testing/api/handlers.ts";
import { serveTable, unmountEditor } from "#lib/testing/api/table-server.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./editor.fixture.svelte";

// Phase 4 tasks 49 to 53 (D16 to D18): choosing rows, deleting one row and many through their
// previews, and bulk edit with its per-row preview, for a one-column and a composite key.

afterEach(unmountEditor);
beforeEach(() => {
  toast.dismiss();
});

const mount = (table = "users") => render(Fixture, { input: () => gridInput(table) });
const grid = () => page.getByRole("grid", { name: /^Rows of / });

async function choose(...rows: number[]) {
  await expect.element(grid()).toBeVisible();
  // Spec pages load without the stylesheet, so the sticky header can sit over the first row:
  // the checkbox is clicked as an element, not at a point on the page.
  for (const row of rows) {
    const box = page.getByRole("checkbox", { name: `Select row ${row}`, exact: true });
    await expect.element(box).toBeInTheDocument();
    (box.element() as HTMLInputElement).click();
  }
  await expect
    .element(page.getByTestId("selection-count"))
    .toHaveTextContent(`${rows.length} selected`);
}

describe("bulk delete (tasks 49, 51)", () => {
  it("previews the chosen keys and confirms with the same keys and the token", async () => {
    const calls = serveTable("users");
    await mount();
    await choose(1, 2);
    await page.getByTestId("bulk-delete-open").click();
    await expect
      .element(page.getByTestId("bulk-delete-count"))
      .toHaveTextContent("2 of the 2 selected");
    expect(calls.bulkDeletes[0].body).toEqual({
      base_schema_epoch: SCHEMA_EPOCH,
      base_table_epoch: expect.any(Number),
      pk_column: "id",
      pk_values: ["1", "9007199254740993"],
      cascade: false,
    });
    await expectNoAxeViolations(document.body);
    await page.getByRole("button", { name: "Delete rows" }).click();
    await expect.poll(() => calls.bulkDeletes.length).toBe(2);
    expect(calls.bulkDeletes[1].body).toMatchObject({
      pk_column: "id",
      pk_values: ["1", "9007199254740993"],
      cascade: false,
      confirmed: true,
      confirm_token: "bulk-tok",
    });
    await expect.element(page.getByText("Rows deleted: 2")).toBeVisible();
    await expect.element(page.getByTestId("selection-bar")).not.toBeInTheDocument();
  });

  it("sends whole keys for a composite key", async () => {
    const calls = serveTable("line_items");
    await mount("line_items");
    await choose(1, 2);
    await page.getByTestId("bulk-delete-open").click();
    await expect.poll(() => calls.bulkDeletes.length).toBe(1);
    expect(calls.bulkDeletes[0].body).toMatchObject({
      pks: [
        { order_id: "10", sku: "A/1" },
        { order_id: "10", sku: "B-2" },
      ],
    });
    expect(calls.bulkDeletes[0].body).not.toHaveProperty("pk_column");
  });

  it("previews again with cascade, and offers a new preview after a refused confirm", async () => {
    let confirms = 0;
    const calls = serveTable("users", {
      bulkDelete: (body) => {
        if (!body.confirmed) {
          return { confirmed: false, would_delete: 1, sample_pks: ["1"], confirm_token: "t" };
        }
        confirms += 1;
        return problem(409, {
          code: "FK_DELETE_BLOCKED",
          detail: {
            code: "FK_DELETE_BLOCKED",
            message: "m",
            constraint: "orders_buyer_fk",
            db_detail: "x",
          },
        });
      },
    });
    await mount();
    await choose(1);
    await page.getByTestId("bulk-delete-open").click();
    await expect.element(page.getByTestId("bulk-delete-count")).toBeVisible();
    await page.getByLabelText("Also delete rows that reference it").click();
    await expect.poll(() => calls.bulkDeletes.length).toBe(2);
    expect(calls.bulkDeletes[1].body).toMatchObject({ cascade: true });
    await page.getByRole("button", { name: "Delete rows" }).click();
    await expect.element(page.getByTestId("bulk-refused")).toHaveTextContent("orders_buyer_fk");
    expect(confirms).toBe(1);
    // The token is spent: Delete waits for a new preview.
    await expect.element(page.getByRole("button", { name: "Delete rows" })).toBeDisabled();
    await page.getByRole("button", { name: "Preview again" }).click();
    await expect.poll(() => calls.bulkDeletes.length).toBe(4);
    await expect.element(page.getByRole("button", { name: "Delete rows" })).toBeEnabled();
  });

  it("clears the selection and reads the key again on PK_MISMATCH (D18)", async () => {
    const calls = serveTable("users", {
      bulkDelete: () =>
        problem(422, {
          code: "PK_MISMATCH",
          detail: { code: "PK_MISMATCH", message: "m", expected_columns: ["uid"] },
        }),
    });
    await mount();
    await choose(1);
    await page.getByTestId("bulk-delete-open").click();
    await expect.element(page.getByTestId("bulk-refused")).toHaveTextContent("primary key changed");
    expect(calls.bulkDeletes).toHaveLength(1);
    await expect.element(page.getByTestId("selection-bar")).not.toBeInTheDocument();
  });
});

describe("deleting one row (task 50)", () => {
  it("previews the row, masked, and deletes it with the token from the row panel", async () => {
    const calls = serveTable("users", {
      remove: (_body, info) => {
        const confirmed = new URL(info.request.url).searchParams.get("confirmed") === "true";
        return confirmed
          ? { confirmed: true, deleted: true }
          : { confirmed: false, row: readRows("users")[0], confirm_token: "one-tok" };
      },
    });
    await mount();
    await expect.element(grid()).toBeVisible();
    await page.getByRole("button", { name: "Open row 1" }).click();
    await page.getByTestId("row-delete").click();
    const preview = page.getByTestId("delete-row-preview");
    await expect.element(preview).toHaveTextContent("ada@example.com");
    // The masked column is shown as masked, never as its value.
    await expect.element(preview).not.toHaveTextContent("111-11-1111");
    expect(calls.deletes[0]).toMatchObject({
      route: "path",
      query: { pk_column: "id", confirmed: "false", cascade: "false" },
    });
    await expectNoAxeViolations(document.body);
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete row" }).click();
    await expect.poll(() => calls.deletes.length).toBe(2);
    expect(calls.deletes[1].query).toMatchObject({ confirmed: "true", confirm_token: "one-tok" });
    await expect.element(page.getByText("Row deleted")).toBeVisible();
    await expect.element(page.getByTestId("row-panel")).not.toBeInTheDocument();
  });

  it("names the foreign key that blocks a delete and points at cascade", async () => {
    serveTable("users", {
      remove: (_body, info) =>
        new URL(info.request.url).searchParams.get("confirmed") === "true"
          ? problem(409, {
              code: "FK_VIOLATION",
              detail: {
                code: "FK_VIOLATION",
                message: "m",
                constraint: "orders_buyer_fk",
                db_detail: "x",
              },
            })
          : { confirmed: false, row: readRows("users")[0], confirm_token: "one-tok" },
    });
    await mount();
    await expect.element(grid()).toBeVisible();
    await page.getByRole("button", { name: "Open row 1" }).click();
    await page.getByTestId("row-delete").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete row" }).click();
    await expect
      .element(page.getByTestId("delete-row-refused"))
      .toHaveTextContent("Also delete rows that reference it");
    await expect
      .element(page.getByTestId("delete-row-refused"))
      .toHaveTextContent("orders_buyer_fk");
  });
});

describe("bulk edit (tasks 52, 53)", () => {
  async function previewAge(value: string) {
    await page.getByTestId("bulk-edit-open").click();
    await page.getByTestId("bulk-add-column").click();
    await page.getByRole("option", { name: /^age/ }).click();
    const age = page.getByLabelText("age", { exact: true });
    await age.click();
    await userEvent.keyboard(value);
    await page.getByTestId("bulk-preview-button").click();
  }

  it("previews one value for each row with __version__, and confirms the same rows", async () => {
    const calls = serveTable("users");
    await mount();
    await choose(1, 3);
    await previewAge("40");
    await expect.element(page.getByTestId("bulk-summary")).toHaveTextContent("2 would change");
    const sent = calls.bulkUpdates[0].body;
    expect(sent).toMatchObject({ pk_column: "id" });
    const rows = sent.rows as Record<string, unknown>[];
    expect(rows.map((row) => row.id)).toEqual(["1", "3"]);
    expect(rows[0]).toMatchObject({ age: 40, __version__: { id: "1", age: 36 } });
    // A masked column is not in the row as read that is sent back.
    expect(rows[0].__version__).not.toHaveProperty("ssn");
    await expectNoAxeViolations(document.body);
    await page.getByTestId("bulk-confirm").click();
    await expect.poll(() => calls.bulkUpdates.length).toBe(2);
    expect(calls.bulkUpdates[1].body).toEqual({
      ...sent,
      confirmed: true,
      confirm_token: "upd-tok",
    });
    await expect.element(page.getByTestId("bulk-result")).toHaveTextContent("Rows changed: 2");
    await expect.element(page.getByTestId("selection-bar")).not.toBeInTheDocument();
  });

  it("sends pk_columns with every key column in each row for a composite key", async () => {
    const calls = serveTable("line_items");
    await mount("line_items");
    await choose(1, 2);
    await page.getByTestId("bulk-edit-open").click();
    await page.getByTestId("bulk-add-column").click();
    await page.getByRole("option", { name: /^qty/ }).click();
    await page.getByLabelText("qty", { exact: true }).fill("5");
    await page.getByTestId("bulk-preview-button").click();
    await expect.poll(() => calls.bulkUpdates.length).toBe(1);
    const sent = calls.bulkUpdates[0].body;
    expect(sent.pk_columns).toEqual(["order_id", "sku"]);
    expect(sent).not.toHaveProperty("pk_column");
    for (const row of sent.rows as Record<string, unknown>[]) {
      expect(row).toHaveProperty("order_id");
      expect(row).toHaveProperty("sku");
      expect(row.qty).toBe(5);
    }
  });

  it("holds Confirm while a row is locked or stale, and leaves those rows out", async () => {
    const calls = serveTable("users", {
      bulkUpdate: (body) => {
        const rows = body.rows as Record<string, unknown>[];
        if (body.confirmed) {
          return {
            confirmed: true,
            updated: rows.length,
            results: rows.map((r) => ({ pk: r.id, status: "updated" })),
          };
        }
        const items = rows.map((r) => ({
          pk: r.id,
          status: r.id === "1" ? "locked" : r.id === "3" ? "stale" : "would_update",
          proposed: { age: r.age },
          changes: { age: { from: 1, to: r.age } },
          lock_holder: r.id === "1" ? otherHolder : null,
          stale_conflicts: r.id === "3" ? [{ column: "age", expected: 54, actual: 55 }] : [],
        }));
        const count = (status: string) => items.filter((i) => i.status === status).length;
        return {
          confirmed: false,
          confirm_token: "upd-tok",
          preview: items,
          summary: {
            would_update: count("would_update"),
            not_found: 0,
            locked: count("locked"),
            stale: count("stale"),
          },
        };
      },
    });
    await mount();
    await choose(1, 2, 3);
    await previewAge("40");
    await expect.element(page.getByTestId("bulk-blocking")).toBeVisible();
    await expect.element(page.getByTestId("bulk-preview")).toHaveTextContent("grace@example.com");
    await expect.element(page.getByTestId("bulk-preview")).toHaveTextContent("Changed: age");
    await expect.element(page.getByTestId("bulk-confirm")).not.toBeInTheDocument();
    await page.getByTestId("bulk-leave-out").click();
    await expect.poll(() => calls.bulkUpdates.length).toBe(2);
    expect((calls.bulkUpdates[1].body.rows as { id: string }[]).map((r) => r.id)).toEqual([
      "9007199254740993",
    ]);
    await expect.element(page.getByTestId("bulk-confirm")).toBeEnabled();
  });

  it("asks for a new preview when a value changes after one", async () => {
    const calls = serveTable("users");
    await mount();
    await choose(1);
    await previewAge("40");
    await expect.element(page.getByTestId("bulk-confirm")).toBeVisible();
    await page.getByLabelText("age", { exact: true }).fill("41");
    await expect.element(page.getByTestId("bulk-confirm")).not.toBeInTheDocument();
    await expect.element(page.getByTestId("bulk-preview-button")).toBeEnabled();
    expect(calls.bulkUpdates).toHaveLength(1);
  });
});

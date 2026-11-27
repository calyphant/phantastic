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

// Phase 4 tasks 43, 45 and 48: the row panel's inserts and updates through msw, each refusal
// family landing where task 41 puts it, a stale row resolved, Save and add another, editing in
// a cell with its lock, and the undo toast.

// Toasts live in one module-wide list: a test starts with none left from the one before.
afterEach(unmountEditor);
beforeEach(() => {
  toast.dismiss();
});

const mount = () => render(Fixture, { input: () => gridInput("users") });
const grid = () => page.getByRole("grid", { name: /^Rows of / });
const panel = () => page.getByTestId("row-panel");
const field = (name: string) => page.getByLabelText(name, { exact: true });
const cell = (name: string) => page.getByRole("gridcell", { name, exact: true });

async function openFirstRow() {
  await expect.element(grid()).toBeVisible();
  await page.getByRole("button", { name: "Open row 1" }).click();
  await expect.element(panel()).toBeVisible();
}

async function replace(name: string, text: string) {
  const input = field(name);
  await input.click();
  await userEvent.keyboard("{Control>}a{/Control}");
  await userEvent.keyboard(text);
}

describe("the row panel (task 43)", () => {
  it("inserts only the touched columns with the epochs, and pins the new row", async () => {
    const calls = serveTable("users");
    await mount();
    await expect.element(grid()).toBeVisible();
    await page.getByTestId("new-row").click();
    await expect.element(page.getByRole("heading", { name: "New row in users" })).toBeVisible();
    await field("email").fill("new@example.com");
    await expectNoAxeViolations(document.body);
    await page.getByTestId("row-save").click();
    await expect.poll(() => calls.inserts.length).toBe(1);
    expect(calls.inserts[0].body).toEqual({
      base_schema_epoch: SCHEMA_EPOCH,
      base_table_epoch: expect.any(Number),
      data: { email: "new@example.com" },
    });
    await expect.element(page.getByText("Row added")).toBeVisible();
    await expect.element(page.getByTestId("pinned-rows")).toHaveTextContent("new@example.com");
    await expect.element(panel()).not.toBeInTheDocument();
  });

  it("updates the changed columns with the row as read, holding and then releasing the lock", async () => {
    const calls = serveTable("users");
    await mount();
    await openFirstRow();
    await expect.poll(() => calls.claims.length).toBe(1);
    expect(calls.claims[0]).toMatchObject({ route: "path", query: { pk_column: "id" } });
    await replace("age", "37");
    await page.getByTestId("row-save").click();
    await expect.poll(() => calls.updates.length).toBe(1);
    const sent = calls.updates[0];
    expect(sent.route).toBe("path");
    expect(sent.query).toMatchObject({ pk_column: "id", schema_name: "public" });
    expect(sent.body.data).toEqual({ age: 37 });
    // The row as read, without its masked column, so the server can tell a stale row.
    expect(sent.body.row_version).toMatchObject({ id: "1", age: 36, email: "ada@example.com" });
    expect(sent.body.row_version).not.toHaveProperty("ssn");
    await expect.poll(() => calls.releases.length).toBeGreaterThanOrEqual(1);
    await expect.element(page.getByText("Row saved")).toBeVisible();
  });

  it("puts a constraint on its field, a domain check on its rule, and a grant at the top", async () => {
    let answer: Response = problem(422, {
      code: "CHECK_VIOLATION",
      detail: {
        code: "CHECK_VIOLATION",
        message: "m",
        table: "users",
        constraint: "age_not_negative",
        columns: ["age"],
      },
    });
    serveTable("users", { update: () => answer });
    await mount();
    await openFirstRow();
    await replace("age", "-1");
    await page.getByTestId("row-save").click();
    await expect
      .element(page.getByTestId("field-age").getByTestId("field-error"))
      .toHaveTextContent("age_not_negative");

    answer = problem(422, {
      code: "CHECK_VIOLATION",
      detail: {
        code: "CHECK_VIOLATION",
        message: "m",
        table: "users",
        constraint: "age_not_negative",
        columns: null,
      },
    });
    await page.getByTestId("row-save").click();
    await expect
      .element(page.getByTestId("rule-age_not_negative").getByRole("alert"))
      .toBeVisible();

    answer = problem(403, { code: "MISSING_GRANT", detail: { code: "MISSING_GRANT" } });
    await page.getByTestId("row-save").click();
    await expect.element(page.getByTestId("panel-errors")).toBeVisible();
    // The draft is kept through every refusal.
    await expect.element(field("age")).toHaveValue("-1");
  });

  it("places a unique violation on its column and an update foreign key at the top", async () => {
    let answer: Response = problem(409, {
      code: "UNIQUE_VIOLATION",
      detail: {
        code: "UNIQUE_VIOLATION",
        message: "m",
        table: "users",
        constraint: "users_email_key",
        columns: ["email"],
      },
    });
    serveTable("users", { update: () => answer });
    await mount();
    await openFirstRow();
    await replace("email", "grace@example.com");
    await page.getByTestId("row-save").click();
    await expect
      .element(page.getByTestId("field-email").getByTestId("field-error"))
      .toHaveTextContent("users_email_key");
    answer = problem(409, {
      code: "UPDATE_FK_VIOLATION",
      detail: {
        code: "UPDATE_FK_VIOLATION",
        message: "m",
        constraint: "orders_buyer_fk",
        db_detail: "x",
      },
    });
    await page.getByTestId("row-save").click();
    await expect.element(page.getByTestId("panel-errors")).toHaveTextContent("orders_buyer_fk");
  });

  it("places NOT NULL on its field, an insert foreign key on its column, a 413 at the top, and waits out a 429", async () => {
    let answer: Response = problem(422, {
      code: "NOT_NULL_VIOLATION",
      detail: {
        code: "NOT_NULL_VIOLATION",
        message: "m",
        table: "line_items",
        constraint: null,
        columns: ["qty"],
      },
    });
    serveTable("line_items", { insert: () => answer });
    render(Fixture, { input: () => gridInput("line_items") });
    await expect.element(grid()).toBeVisible();
    await page.getByTestId("new-row").click();
    await field("order_id").fill("11");
    await field("sku").fill("Z");
    await page.getByTestId("row-save").click();
    await expect.element(page.getByTestId("field-qty").getByTestId("field-error")).toBeVisible();

    answer = problem(409, {
      code: "INSERT_FK_VIOLATION",
      detail: {
        code: "INSERT_FK_VIOLATION",
        message: "m",
        constraint: "line_items_buyer_fk",
        column: "buyer_id",
        db_detail: "x",
      },
    });
    await page.getByTestId("row-save").click();
    await expect
      .element(page.getByTestId("field-buyer_id").getByTestId("field-error"))
      .toHaveTextContent("line_items_buyer_fk");

    answer = new Response("Request Entity Too Large", { status: 413 });
    await page.getByTestId("row-save").click();
    await expect.element(page.getByTestId("panel-errors")).toBeVisible();

    answer = problem(429, { code: "RATE_LIMITED" }, { retryAfter: 3 });
    await page.getByTestId("row-save").click();
    await expect.element(page.getByTestId("row-save")).toBeDisabled();
    await expect.element(page.getByText(/Try again in \d s\./)).toBeVisible();
    // Save comes back once the three seconds are over.
    await expect.element(page.getByTestId("row-save"), { timeout: 5000 }).toBeEnabled();
  });

  it("shows a stale row side by side and saves against the live values", async () => {
    let first = true;
    const calls = serveTable("users", {
      update: (body) => {
        if (first) {
          first = false;
          return problem(409, {
            code: "STALE_ROW",
            detail: {
              code: "STALE_ROW",
              message: "m",
              conflicts: [{ column: "age", expected: 36, actual: 40 }],
            },
          });
        }
        return { ...readRows("users")[0], ...(body.data as object) };
      },
    });
    await mount();
    await openFirstRow();
    await replace("age", "37");
    await page.getByTestId("row-save").click();
    await expect.element(page.getByTestId("conflict-view")).toBeVisible();
    await expect.element(page.getByTestId("conflict-view")).toHaveTextContent("40");
    await expectNoAxeViolations(document.body);
    await page.getByRole("button", { name: "Keep mine" }).click();
    await page.getByRole("button", { name: "Use these values" }).click();
    await page.getByTestId("row-save").click();
    await expect.poll(() => calls.updates.length).toBe(2);
    expect(calls.updates[1].body.data).toEqual({ age: 37 });
    expect(calls.updates[1].body.row_version).toMatchObject({ age: 40 });
  });

  it("keeps the panel open with a fresh draft after Save and add another", async () => {
    const calls = serveTable("users");
    await mount();
    await expect.element(grid()).toBeVisible();
    await page.getByTestId("new-row").click();
    await field("email").fill("one@example.com");
    await page.getByRole("button", { name: "Save and add another" }).click();
    await expect.poll(() => calls.inserts.length).toBe(1);
    await expect.element(panel()).toBeVisible();
    await expect.element(field("email")).toHaveValue("");
    await field("email").fill("two@example.com");
    await page.getByTestId("row-save").click();
    await expect.poll(() => calls.inserts.length).toBe(2);
    expect(calls.inserts.map((c) => (c.body.data as { email: string }).email)).toEqual([
      "one@example.com",
      "two@example.com",
    ]);
  });
});

describe("editing in a cell (task 45)", () => {
  it("edits on Enter, saves on Enter with the lock claimed and released, and moves down", async () => {
    const calls = serveTable("users");
    await mount();
    await expect.element(grid()).toBeVisible();
    (cell("ada@example.com").element() as HTMLElement).focus();
    await userEvent.keyboard("x");
    // A stray key never starts an edit.
    await expect.poll(() => calls.claims.length).toBe(0);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => calls.claims.length).toBe(1);
    await expect.element(page.getByTestId("mark-mine")).toBeVisible();
    await userEvent.keyboard("{Control>}a{/Control}ada@calyphant.dev{Enter}");
    await expect.poll(() => calls.updates.length).toBe(1);
    expect(calls.updates[0].body.data).toEqual({ email: "ada@calyphant.dev" });
    await expect.poll(() => calls.releases.length).toBeGreaterThanOrEqual(1);
    await expect.element(page.getByTestId("name-box")).toHaveTextContent("email, row 2");
  });

  it("cancels on Escape without sending anything", async () => {
    const calls = serveTable("users");
    await mount();
    await expect.element(grid()).toBeVisible();
    await cell("ada@example.com").dblClick();
    await expect.poll(() => calls.claims.length).toBe(1);
    await expect.element(page.getByTestId("mark-mine")).toBeVisible();
    await userEvent.keyboard("{Control>}a{/Control}nope{Escape}");
    await expect.poll(() => calls.releases.length).toBeGreaterThanOrEqual(1);
    expect(calls.updates).toHaveLength(0);
    await expect.element(cell("ada@example.com")).toBeVisible();
  });

  it("opens the row panel for a column whose editor does not fit a cell", async () => {
    serveTable("users");
    await mount();
    await expect.element(grid()).toBeVisible();
    await page.getByRole("gridcell", { name: /theme/ }).first().dblClick();
    await expect.element(panel()).toBeVisible();
  });

  it("names the member holding a row and does not edit it (409 ROW_LOCKED)", async () => {
    const calls = serveTable("users", {
      claim: () =>
        problem(409, {
          code: "ROW_LOCKED",
          detail: { code: "ROW_LOCKED", message: "m", holder: otherHolder, ttl: 24 },
        }),
    });
    await mount();
    await expect.element(grid()).toBeVisible();
    await cell("ada@example.com").dblClick();
    await expect.element(page.getByText(/grace@example\.com/).first()).toBeVisible();
    expect(calls.updates).toHaveLength(0);
    await expect.element(page.getByTestId("mark-mine")).not.toBeInTheDocument();
  });
});

describe("undo (task 48)", () => {
  async function saveAge(calls: ReturnType<typeof serveTable>) {
    await mount();
    await openFirstRow();
    await replace("age", "37");
    await page.getByTestId("row-save").click();
    await expect.poll(() => calls.updates.length).toBe(1);
  }

  it("sends the replaced values as data and the written ones as row_version", async () => {
    const calls = serveTable("users");
    await saveAge(calls);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => calls.updates.length).toBe(2);
    expect(calls.updates[1].body.data).toEqual({ age: 36 });
    expect(calls.updates[1].body.row_version).toMatchObject({ age: 37 });
    await expect.element(page.getByText("Change undone")).toBeVisible();
  });

  it("does not undo over another member's change, and offers Reload", async () => {
    let count = 0;
    const calls = serveTable("users", {
      update: (body) => {
        count += 1;
        if (count === 1) return { ...readRows("users")[0], ...(body.data as object) };
        return problem(409, {
          code: "STALE_ROW",
          detail: {
            code: "STALE_ROW",
            message: "m",
            conflicts: [{ column: "age", expected: 37, actual: 50 }],
          },
        });
      },
    });
    await saveAge(calls);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.element(page.getByText(/was not undone: age/)).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Reload" })).toBeVisible();
  });
});

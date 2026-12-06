import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type {
  AddForeignKeyBody,
  AlterForeignKeyBody,
  RenameForeignKeyBody,
} from "#lib/api/index.ts";
import { tableListOf } from "#lib/testing/api/fixtures/schema.ts";
import { schemaNames } from "#lib/testing/api/fixtures/tables.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { recordWrites, refusalOf } from "#lib/testing/api/schema-writes.ts";
import { structureReads } from "#lib/testing/api/structure.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import { structureOf, tablePageOf } from "#lib/testing/schema-structure.ts";
import Fixture from "../table/table.fixture.svelte";

// Phase 5 task 54 (D19): a key into another schema, the actions changed and the key renamed with
// the path read from the body, a mismatch the server refuses shown as the console's own fault
// (D13), and an incoming key leading to the table it comes from.

vi.mock("$app/state", async () => ({
  page: (await import("#lib/testing/nav.svelte.ts")).nav.page,
}));
vi.mock("$app/navigation", async () => ({
  goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto,
}));

type Sent<B> = B & { dry_run: boolean; base_schema_epoch: number };
const EPOCH = 7;

beforeEach(async () => {
  worker.use(
    sessionFresh(),
    handle(op.listSchemasApiV1SchemaConnectionIdSchemasGet, () => ({
      schemas: [...schemaNames],
    })),
    handle(op.listTablesApiV1SchemaConnectionIdTablesGet, ({ request }) =>
      tableListOf(new URL(request.url).searchParams.get("schema_name") ?? "public")
    ),
    ...structureReads({ policy: { review_required_risk_levels: [] } })
  );
  await page.viewport(1280, 900);
});

const side = () => page.getByRole("complementary");
const button = (name: string | RegExp) => side().getByRole("button", { name });

async function show(table: string) {
  nav.reset(tablePageOf(table, "relationships"));
  return render(Fixture, { structure: structureOf(table) });
}

async function pick(trigger: string, option: string) {
  await side().getByLabelText(trigger, { exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function keyAction(key: string, item: string) {
  await page.getByTestId(`fk-actions-${key}`).click();
  await page.getByRole("menuitem", { name: item }).click();
}

describe("the relationship editors", () => {
  it("adds a key referencing a table in another schema", async () => {
    const add = recordWrites(op.addForeignKeyApiV1SchemaConnectionIdConstraintsFkPost, "ADD FK");
    worker.use(add.handler);
    const screen = await show("orders");
    await page.getByTestId("add-foreign-key").click();
    await pick("Referenced schema", "sales");
    await pick("Referenced table", "invoices");
    await pick("Column", "id");
    await pick("Refers to", "id");
    await pick("When the referenced row is deleted", "CASCADE");
    await button("Preview change").click();
    await expect.element(side().getByText("ADD FK")).toBeVisible();
    await expectNoAxeViolations(screen.container);
    expect(add.sent[0]!.body).toEqual({
      schema_name: "public",
      table: "orders",
      name: "orders_id_fkey",
      columns: ["id"],
      ref_columns: ["id"],
      ref_schema: "sales",
      ref_table: "invoices",
      on_delete: "CASCADE",
      on_update: "NO ACTION",
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies Sent<AddForeignKeyBody>);
  });

  it("changes a key's actions with the same name in the path and the body", async () => {
    const alter = recordWrites(
      op.alterForeignKeyApiV1SchemaConnectionIdConstraintsFkConstraintNamePut,
      "ALTER FK"
    );
    worker.use(alter.handler);
    await show("orders");
    await keyAction("orders_user_fk", "Edit");
    await expect
      .element(side().getByText("Changing the actions drops and recreates the key."))
      .toBeVisible();
    await pick("When the referenced row is deleted", "SET NULL");
    await button("Preview change").click();
    await expect.element(side().getByText("ALTER FK")).toBeVisible();
    const sent = alter.sent[0]!;
    expect(sent.body).toMatchObject({
      schema_name: "public",
      table: "orders",
      constraint_name: "orders_user_fk",
      columns: ["user_id"],
      ref_columns: ["id"],
      ref_schema: "public",
      ref_table: "users",
      on_delete: "SET NULL",
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies Partial<Sent<AlterForeignKeyBody>>);
    expect(sent.params.constraint_name).toBe(sent.body.constraint_name);
  });

  it("renames a key with `old_name` equal to the path", async () => {
    const rename = recordWrites(
      op.renameForeignKeyApiV1SchemaConnectionIdConstraintsFkConstraintNameRenamePatch,
      "RENAME FK"
    );
    worker.use(rename.handler);
    await show("orders");
    await keyAction("orders_user_fk", "Rename");
    await side().getByLabelText("New name").fill("orders_buyer_fk");
    await button("Preview change").click();
    await expect.element(side().getByText("RENAME FK")).toBeVisible();
    const sent = rename.sent[0]!;
    expect(sent.body).toEqual({
      schema_name: "public",
      table: "orders",
      old_name: "orders_user_fk",
      new_name: "orders_buyer_fk",
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies Sent<RenameForeignKeyBody>);
    expect(sent.params.constraint_name).toBe("orders_user_fk");
  });

  it("shows a refused path and body mismatch as the console's own fault", async () => {
    const rename = recordWrites(
      op.renameForeignKeyApiV1SchemaConnectionIdConstraintsFkConstraintNameRenamePatch,
      "RENAME FK",
      () => refusalOf(400, "BODY_PATH_MISMATCH", "old_name must equal the path's constraint_name.")
    );
    worker.use(rename.handler);
    const screen = await show("orders");
    await keyAction("orders_user_fk", "Rename");
    await side().getByLabelText("New name").fill("orders_buyer_fk");
    await button("Preview change").click();
    await expect.element(side().getByText("Something went wrong.")).toBeVisible();
    // The draft stays for another try once the console is fixed.
    await expect.element(side().getByLabelText("New name")).toHaveValue("orders_buyer_fk");
    await expectNoAxeViolations(screen.container);
  });

  it("links an incoming key to the table it comes from", async () => {
    await show("users");
    const incoming = page.getByTestId("incoming-keys");
    await expect
      .element(incoming.getByRole("link", { name: "orders", exact: true }))
      .toHaveAttribute("href", tablePageOf("orders"));
  });
});

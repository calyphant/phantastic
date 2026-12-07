import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type {
  AddCheckConstraintBody,
  AddPrimaryKeyBody,
  AddUniqueConstraintBody,
  DropConstraintBody,
} from "#lib/api/index.ts";
import { op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { previewOf, recordWrites } from "#lib/testing/api/schema-writes.ts";
import { structureReads } from "#lib/testing/api/structure.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import { structureOf, tablePageOf } from "#lib/testing/schema-structure.ts";
import Fixture from "../table/table.fixture.svelte";

// Phase 5 task 51 (D18): each constraint body, a composite primary key, a check with `>= 0` sent
// as a number, the primary key offered only while the table has none, and a primary key drop
// the server rates destructive.

vi.mock("$app/state", async () => ({
  page: (await import("#lib/testing/nav.svelte.ts")).nav.page,
}));
vi.mock("$app/navigation", async () => ({
  goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto,
}));

type Sent<B> = B & { dry_run: boolean; base_schema_epoch: number };
const EPOCH = 7;

beforeEach(async () => {
  worker.use(sessionFresh(), ...structureReads());
  await page.viewport(1280, 900);
});

const side = () => page.getByRole("complementary");
const button = (name: string | RegExp) => side().getByRole("button", { name });

async function addOn(table: string) {
  nav.reset(tablePageOf(table, "constraints"));
  const screen = await render(Fixture, { structure: structureOf(table) });
  await page.getByTestId("add-constraint").click();
  return screen;
}

async function pick(trigger: string, option: string) {
  await side().getByLabelText(trigger, { exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

describe("the constraint editors", () => {
  it("adds a composite primary key to a table that has none", async () => {
    const pk = recordWrites(op.addPrimaryKeyApiV1SchemaConnectionIdConstraintsPkPost, "ADD PK");
    worker.use(pk.handler);
    const screen = await addOn("legacy");
    await expect.element(side().getByRole("radio", { name: "Primary key" })).toBeChecked();
    await side().getByLabelText("id", { exact: true }).click();
    await side().getByLabelText("payload", { exact: true }).click();
    await button("Preview change").click();
    await expect.element(side().getByText("ADD PK")).toBeVisible();
    await expectNoAxeViolations(screen.container);
    expect(pk.sent[0]!.body).toEqual({
      schema_name: "public",
      table: "legacy",
      name: "legacy_pkey",
      columns: ["id", "payload"],
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies Sent<AddPrimaryKeyBody>);
  });

  it("hides the primary key on a table that has one, and adds a unique constraint", async () => {
    const unique = recordWrites(
      op.addUniqueConstraintApiV1SchemaConnectionIdConstraintsUniquePost,
      "ADD UNIQUE"
    );
    worker.use(unique.handler);
    await addOn("users");
    expect(side().getByRole("radio", { name: "Primary key" }).elements()).toHaveLength(0);
    await expect.element(side().getByRole("radio", { name: "Unique" })).toBeChecked();
    await side().getByLabelText("Constraint name").fill("users_status_age_key");
    await side().getByLabelText("status", { exact: true }).click();
    await side().getByLabelText("age", { exact: true }).click();
    await button("Preview change").click();
    await expect.element(side().getByText("ADD UNIQUE")).toBeVisible();
    expect(unique.sent[0]!.body).toEqual({
      schema_name: "public",
      table: "users",
      name: "users_status_age_key",
      columns: ["status", "age"],
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies Sent<AddUniqueConstraintBody>);
  });

  it("sends a check of `>= 0` with the value as a number", async () => {
    const check = recordWrites(
      op.addCheckConstraintApiV1SchemaConnectionIdConstraintsCheckPost,
      "ADD CHECK"
    );
    worker.use(check.handler);
    await addOn("users");
    await side().getByRole("radio", { name: "Check" }).click();
    await pick("Column", "age");
    await expect.element(side().getByLabelText("Rule")).toHaveTextContent(">=");
    await side().getByLabelText("Value").fill("0");
    await button("Preview change").click();
    await expect.element(side().getByText("ADD CHECK")).toBeVisible();
    expect(check.sent[0]!.body).toEqual({
      schema_name: "public",
      table: "users",
      name: "users_age_check",
      column_name: "age",
      constraint: { operator: ">=", value: 0 },
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies Sent<AddCheckConstraintBody>);

    // IS NOT NULL takes no value, and none is sent.
    await pick("Rule", "IS NOT NULL");
    expect(side().getByLabelText("Value").elements()).toHaveLength(0);
    await button("Preview change").click();
    await expect.poll(() => check.sent.length).toBe(2);
    expect(check.sent[1]!.body.constraint).toEqual({ operator: "IS NOT NULL" });
  });

  it("drops the primary key by its listed name, showing the server's destructive rating", async () => {
    const sql = "ALTER TABLE public.users DROP CONSTRAINT users_pkey";
    const drop = recordWrites(
      op.dropConstraintApiV1SchemaConnectionIdConstraintsConstraintNameDelete,
      sql,
      (sent) =>
        sent.body.dry_run
          ? previewOf(sql, {
              risk_level: "destructive",
              risk_reasons: ["Rows lose their identity; two foreign keys point here."],
            })
          : undefined
    );
    worker.use(drop.handler);
    nav.reset(tablePageOf("users", "constraints"));
    const screen = await render(Fixture, { structure: structureOf("users") });
    await page.getByTestId("constraint-actions-users_pkey").click();
    await page.getByRole("menuitem", { name: "Drop" }).click();
    await button("Preview change").click();
    await expect.element(side().getByText("Destructive")).toBeVisible();
    await expect
      .element(side().getByText("Rows lose their identity; two foreign keys point here."))
      .toBeVisible();
    // The workspace reviews destructive changes, so the panel sends it for review.
    await expect.element(side().getByRole("radio", { name: "Send for review" })).toBeChecked();
    await expectNoAxeViolations(screen.container);
    const sent = drop.sent[0]!;
    expect(sent.body).toEqual({
      schema_name: "public",
      table: "users",
      cascade: false,
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies Sent<DropConstraintBody>);
    expect(sent.url.pathname).toMatch(/\/constraints\/users_pkey$/);
    expect(sent.url.search).toBe("");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { AddColumnBody, AlterColumnBody, DropColumnBody } from "#lib/api/index.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { tableDetails } from "#lib/testing/api/fixtures/tables.ts";
import { appliedOf, previewOf, recordWrites } from "#lib/testing/api/schema-writes.ts";
import { structureReads } from "#lib/testing/api/structure.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import { structureOf, tablePageOf } from "#lib/testing/schema-structure.ts";
import Fixture from "../table/table.fixture.svelte";

// Phase 5 task 43: the column editors send the generated request bodies, the alter only what
// changed (D14), the drop through the typed confirmation, and a stale preview is redone with the
// schema's newer epoch.

vi.mock("$app/state", async () => ({
  page: (await import("#lib/testing/nav.svelte.ts")).nav.page,
}));
vi.mock("$app/navigation", async () => ({
  goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto,
}));

const users = tableDetails.users!;
let epoch = users.schema_epoch ?? 7;

beforeEach(async () => {
  epoch = users.schema_epoch ?? 7;
  nav.reset(tablePageOf("users"));
  worker.use(
    sessionFresh(),
    // The detail answers with the epoch the spec moves, as a schema change elsewhere would.
    handle(op.getTableApiV1SchemaConnectionIdTablesTableNameGet, () => ({
      ...users,
      schema_epoch: epoch,
    })),
    ...structureReads()
  );
  await page.viewport(1280, 900);
});

const side = () => page.getByRole("complementary");
const button = (name: string | RegExp) => side().getByRole("button", { name });

async function columnAction(column: string, item: string) {
  await page.getByTestId(`column-actions-${column}`).click();
  await page.getByRole("menuitem", { name: item }).click();
}

describe("the column editors", () => {
  it("adds a column with the body AddColumnBody describes", async () => {
    const add = recordWrites(op.addColumnApiV1SchemaConnectionIdColumnsPost, "ALTER TABLE …");
    worker.use(add.handler);
    const screen = await render(Fixture, { structure: structureOf("users") });
    await page.getByTestId("add-column").click();
    await side().getByLabelText("Column name").fill("nickname");
    await side().getByLabelText("Comment").fill("What friends call them");
    await side().getByRole("combobox", { name: "Type" }).click();
    await page.getByPlaceholder("Search").fill("text");
    await page.getByRole("listbox").getByRole("option", { name: "text", exact: true }).click();
    await button("Preview change").click();
    await expect.element(side().getByText("ALTER TABLE …")).toBeVisible();
    await expectNoAxeViolations(screen.container);

    const expected = {
      schema_name: "public",
      table_name: "users",
      column: {
        name: "nickname",
        data_type: "text",
        nullable: true,
        unique: false,
        default: null,
        comment: "What friends call them",
      },
      dry_run: true,
      base_schema_epoch: epoch,
    } satisfies AddColumnBody & { dry_run: boolean; base_schema_epoch: number };
    expect(add.sent[0]!.body).toEqual(expected);
    expect(add.sent[0]!.body).not.toHaveProperty("save_as_migration");

    await button("Apply now").click();
    await expect.element(side().getByText("Change applied")).toBeVisible();
    expect(add.sent[1]!.body).toEqual({ ...expected, dry_run: false, apply_mode: "now" });
  });

  it("alters only the fields that changed, naming the column in the path", async () => {
    const alter = recordWrites(
      op.alterColumnAtomicApiV1SchemaConnectionIdTablesTableNameColumnsColumnNamePut,
      "ALTER TABLE public.users RENAME COLUMN email TO contact_email"
    );
    worker.use(alter.handler);
    await render(Fixture, { structure: structureOf("users") });
    await columnAction("email", "Edit");
    const name = side().getByLabelText("New name");
    await expect.element(name).toHaveValue("email");
    await name.fill("contact_email");
    await button("Preview change").click();
    await expect.element(side().getByText(/RENAME COLUMN email TO contact_email/)).toBeVisible();

    expect(alter.sent[0]!.body).toEqual({
      schema_name: "public",
      table_name: "users",
      column_name: "email",
      new_name: "contact_email",
      dry_run: true,
      base_schema_epoch: epoch,
    } satisfies AlterColumnBody & { dry_run: boolean; base_schema_epoch: number });
    expect(alter.sent[0]!.url.pathname).toMatch(/\/tables\/users\/columns\/email$/);
  });

  it("drops a column only after the typed confirmation, cascade off unless chosen", async () => {
    const challenge = {
      code: "CONFIRMATION_CHALLENGE" as const,
      confirm_token: "cf_drop",
      expires_in_seconds: 600,
    };
    const sql = "ALTER TABLE public.users DROP COLUMN nickname";
    const drop = recordWrites(op.dropColumnApiV1SchemaConnectionIdColumnsDelete, sql, (sent) =>
      sent.body.dry_run
        ? previewOf(sql, { risk_level: "destructive", risk_reasons: ["drops data"] })
        : sent.body.confirmed
          ? appliedOf(sql, { risk_level: "destructive" })
          : previewOf(sql, {
              dry_run: false,
              status: "blocked",
              code: "CONFIRMATION_REQUIRED",
              requires_confirmation: true,
              risk_level: "destructive",
              warnings: [challenge],
            })
    );
    // Applied here rather than sent for review, so the confirmation is the step under test.
    worker.use(drop.handler, ...structureReads({ policy: { review_required_risk_levels: [] } }));
    await render(Fixture, { structure: structureOf("users") });
    await columnAction("email", "Drop");
    await button("Preview change").click();
    await expect.element(side().getByText("drops data")).toBeVisible();
    expect(drop.sent[0]!.body).toEqual({
      schema_name: "public",
      table_name: "users",
      column_name: "email",
      cascade: false,
      dry_run: true,
      base_schema_epoch: epoch,
    } satisfies DropColumnBody & { dry_run: boolean; base_schema_epoch: number });
    // A drop sends its options in the body, never the query.
    expect(drop.sent[0]!.url.search).toBe("");

    await button("Apply now").click();
    const dialog = page.getByRole("alertdialog");
    const confirm = dialog.getByRole("button", { name: "Confirm change" });
    await expect.element(confirm).toBeDisabled();
    expect(document.body.textContent).not.toContain("cf_drop");
    await dialog
      .getByRole("textbox", { name: "Type public.users.email to confirm" })
      .fill("public.users.email");
    await userEvent.click(confirm);
    await expect.element(side().getByText("Change applied")).toBeVisible();
    expect(drop.sent.at(-1)!.body).toMatchObject({
      dry_run: false,
      confirmed: true,
      confirm_token: "cf_drop",
    });
    // The token travels in the body only.
    expect(drop.sent.at(-1)!.url.search).toBe("");
  });

  it("links extensions_required to the Extensions page", async () => {
    const sql = "ALTER TABLE public.users ADD COLUMN embedding vector(3)";
    const add = recordWrites(op.addColumnApiV1SchemaConnectionIdColumnsPost, sql, (sent) =>
      sent.body.dry_run ? previewOf(sql, { extensions_required: ["vector"] }) : undefined
    );
    worker.use(add.handler);
    await render(Fixture, { structure: structureOf("users") });
    await page.getByTestId("add-column").click();
    await side().getByLabelText("Column name").fill("embedding");
    await side().getByRole("combobox", { name: "Type" }).click();
    await page
      .getByRole("option", { name: /^vector/ })
      .first()
      .click();
    await button("Preview change").click();
    await expect
      .element(side().getByRole("link", { name: "Enable extensions" }))
      .toHaveAttribute(
        "href",
        `/w/${structureOf("users").workspaceId}/c/${structureOf("users").connection.id}/extensions`
      );
  });

  it("refetches and previews again with the newer epoch when the schema went stale", async () => {
    const sql = "ALTER TABLE public.users RENAME COLUMN email TO mail";
    const alter = recordWrites(
      op.alterColumnAtomicApiV1SchemaConnectionIdTablesTableNameColumnsColumnNamePut,
      sql,
      (sent) => {
        if (sent.body.dry_run !== false) return undefined;
        // Someone else changed the schema between the preview and the apply.
        epoch += 1;
        return previewOf(sql, {
          dry_run: false,
          status: "blocked",
          code: "STALE_SCHEMA",
          client_schema_epoch: Number(sent.body.base_schema_epoch),
          current_schema_epoch: epoch,
        });
      }
    );
    worker.use(alter.handler);
    await render(Fixture, { structure: structureOf("users") });
    await columnAction("email", "Edit");
    await side().getByLabelText("New name").fill("mail");
    await button("Preview change").click();
    const first = epoch;
    await button("Apply now").click();
    await expect.poll(() => alter.sent.length).toBe(3);
    const again = alter.sent[2]!.body;
    expect(again).toMatchObject({ dry_run: true, base_schema_epoch: first + 1 });
    await expect.element(button("Apply now")).toBeEnabled();
  });
});

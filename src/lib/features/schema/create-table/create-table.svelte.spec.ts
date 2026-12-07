import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { CreateTableBody } from "#lib/api/index.ts";
import {
  readWriteConnection,
  unverifiedConnection,
} from "#lib/testing/api/fixtures/connections.ts";
import {
  epochsOf,
  indexMethods,
  policyCapabilities,
  roles,
  tableListOf,
} from "#lib/testing/api/fixtures/schema.ts";
import { schemaNames, SCHEMA_EPOCH } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { appliedOf, previewOf, recordWrites } from "#lib/testing/api/schema-writes.ts";
import { structureReads } from "#lib/testing/api/structure.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import Fixture from "./new-table.fixture.svelte";

// Phase 5 task 67 (D22): a new table goes out as one request with every part, a table with RLS
// on is a security change the review rules decide, a destructive answer takes the typed
// confirmation, and once applied the panel goes to the new table's page.

vi.mock("$app/state", async () => ({
  page: (await import("#lib/testing/nav.svelte.ts")).nav.page,
}));
vi.mock("$app/navigation", async () => ({
  goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto,
}));

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const props = {
  workspaceId: WS,
  connection: readWriteConnection,
  role: "owner",
  guest: false,
  impersonating: false,
  schema: "public",
};

beforeEach(async () => {
  nav.reset(`/w/${WS}/c/${CONN}/schema/public`);
  worker.use(
    sessionFresh(),
    handle(op.getSchemaEpochsApiV1SchemaConnectionIdSchemaEpochsGet, () => epochsOf("public")),
    handle(op.listIndexMethodsApiV1SchemaIndexMethodsGet, () => structuredClone(indexMethods)),
    handle(op.listPolicyCapabilitiesApiV1SchemaPolicyCapabilitiesGet, () =>
      structuredClone(policyCapabilities)
    ),
    handle(op.listRolesApiV1SchemaConnectionIdRolesGet, () => structuredClone(roles)),
    handle(op.listSchemasApiV1SchemaConnectionIdSchemasGet, () => ({ schemas: [...schemaNames] })),
    handle(op.listTablesApiV1SchemaConnectionIdTablesGet, ({ request }) =>
      tableListOf(new URL(request.url).searchParams.get("schema_name") ?? "public")
    ),
    ...structureReads({ policy: { review_required_risk_levels: [] } })
  );
  await page.viewport(1280, 900);
});

const side = () => page.getByRole("complementary");
const button = (name: string | RegExp) => side().getByRole("button", { name });

async function pick(scope: ReturnType<typeof side>, label: string, option: string) {
  await scope.getByLabelText(label, { exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function open() {
  const screen = await render(Fixture, { button: props });
  await page.getByTestId("new-table").click();
  return screen;
}

describe("New table", () => {
  it("disables New table with the reason on an unverified connection, and hides it from a viewer", async () => {
    const screen = await render(Fixture, {
      button: { ...props, connection: unverifiedConnection },
    });
    const newTable = page.getByTestId("new-table");
    await expect.element(newTable).toBeDisabled();
    await expect
      .element(newTable)
      .toHaveAttribute("title", "Write access to this connection isn't verified yet");
    screen.unmount();

    await render(Fixture, { button: { ...props, role: "viewer" } });
    await expect.element(page.getByRole("main")).toBeInTheDocument();
    expect(page.getByTestId("new-table").elements()).toHaveLength(0);
  });

  // About forty steps through every section of the form: two seconds alone, but well past the
  // default 15 s when the whole browser project shares the machine.
  it(
    "sends one request with every part, and opens the new table once applied",
    { timeout: 45_000 },
    async () => {
      const create = recordWrites(
        op.createTableApiV1SchemaConnectionIdTablesPost,
        "CREATE TABLE …"
      );
      worker.use(create.handler);
      const screen = await open();
      await expect.element(button("Preview change")).toBeDisabled();
      await side().getByLabelText("Table name").fill("projects");

      await side().getByTestId("new-table-add-column").click();
      await side().getByLabelText("Column name").nth(1).fill("owner_id");
      const second = side().getByTestId("new-table-column").nth(1);
      await second.getByRole("combobox", { name: "Type" }).click();
      await page.getByPlaceholder("Search").fill("bigint");
      await page.getByRole("listbox").getByRole("option", { name: "bigint", exact: true }).click();
      await second.getByLabelText("Comment").fill("Who runs it");

      await button("Add foreign key").click();
      const fk = side().getByTestId("new-table-fk");
      await fk.getByLabelText("Constraint name").fill("projects_owner_fk");
      await pick(fk, "Referenced table", "users");
      await pick(fk, "Column", "owner_id");
      await pick(fk, "Refers to", "id");

      await button("Add index").click();
      const index = side().getByTestId("new-table-index");
      await index.getByLabelText("Index name").fill("projects_owner_idx");
      await index.getByLabelText("owner_id", { exact: true }).click();

      await button("Add unique constraint").click();
      const unique = side().getByTestId("new-table-unique");
      await unique.getByRole("textbox").fill("projects_owner_key");
      await unique.getByLabelText("owner_id", { exact: true }).click();

      await button("Add check constraint").click();
      const check = side().getByTestId("new-table-check");
      await check.getByRole("textbox").first().fill("projects_owner_positive");
      await pick(check, "Column", "owner_id");
      await check.getByLabelText("Value").fill("0");

      await expect.element(side().getByTestId("new-table-problems")).not.toBeInTheDocument();
      await button("Preview change").click();
      await expect.element(side().getByText("CREATE TABLE …")).toBeVisible();
      await expectNoAxeViolations(screen.container);

      expect(create.sent).toHaveLength(1);
      const body = create.sent[0]!.body;
      expect(body).toEqual({
        schema_name: "public",
        table_name: "projects",
        columns: [
          {
            name: "id",
            data_type: "uuid",
            nullable: false,
            unique: false,
            primary_key: true,
            default: "auto_uuid",
            comment: null,
          },
          {
            name: "owner_id",
            data_type: "bigint",
            nullable: true,
            unique: false,
            primary_key: false,
            default: null,
            comment: "Who runs it",
          },
        ],
        foreign_keys: [
          {
            name: "projects_owner_fk",
            columns: ["owner_id"],
            ref_schema: "public",
            ref_table: "users",
            ref_columns: ["id"],
            on_delete: "NO ACTION",
            on_update: "NO ACTION",
          },
        ],
        indexes: [
          {
            name: "projects_owner_idx",
            columns: ["owner_id"],
            method: "btree",
            unique: false,
            predicate: null,
          },
        ],
        unique_constraints: [{ name: "projects_owner_key", columns: ["owner_id"] }],
        check_constraints: [
          {
            name: "projects_owner_positive",
            column_name: "owner_id",
            constraint: { operator: ">=", value: 0 },
          },
        ],
        rls: null,
        dry_run: true,
        base_schema_epoch: SCHEMA_EPOCH,
      } satisfies CreateTableBody);
      expect(body).not.toHaveProperty("table_foreign_keys");

      await button("Apply now").click();
      await expect
        .poll(() => nav.goto.mock.calls.at(-1)?.[0])
        .toBe(`/w/${WS}/c/${CONN}/schema/public/tables/projects`);
      await expect.element(side()).not.toBeInTheDocument();
    }
  );

  it("treats a table with RLS on as a security change, policy included", async () => {
    const create = recordWrites(
      op.createTableApiV1SchemaConnectionIdTablesPost,
      "CREATE TABLE …",
      (sent) =>
        sent.body.dry_run
          ? previewOf("CREATE TABLE …", { risk_level: "security_sensitive" })
          : undefined
    );
    worker.use(create.handler);
    await open();
    await side().getByLabelText("Table name").fill("notes");
    await side().getByLabelText("Turn on row-level security").click();
    await side().getByTestId("new-table-add-policy").click();
    await side().getByLabelText("Policy name").fill("notes_own");
    await expect.element(button("Preview change")).toBeDisabled();
    await side().getByTestId("policy-add-using").click();
    await button("Preview change").click();
    // The workspace reviews nothing, yet a security change at this level is sent for review.
    await expect.element(side().getByRole("radio", { name: "Send for review" })).toBeChecked();
    expect(side().getByRole("radio", { name: "Apply now" }).elements()).toHaveLength(0);
    const body = create.sent[0]!.body as CreateTableBody;
    expect(body.rls).toMatchObject({
      enabled: true,
      forced: false,
      policies: [{ name: "notes_own", command: "SELECT" }],
    });
  });

  it("asks for the typed name when the server wants confirmation", async () => {
    const sql = "CREATE TABLE public.users_archive (…)";
    const create = recordWrites(op.createTableApiV1SchemaConnectionIdTablesPost, sql, (sent) =>
      sent.body.dry_run
        ? previewOf(sql, { risk_level: "destructive", risk_reasons: ["Replaces a dropped table."] })
        : sent.body.confirmed
          ? appliedOf(sql)
          : previewOf(sql, {
              dry_run: false,
              status: "blocked",
              code: "CONFIRMATION_REQUIRED",
              requires_confirmation: true,
              risk_level: "destructive",
              warnings: [
                {
                  code: "CONFIRMATION_CHALLENGE",
                  confirm_token: "cf_new",
                  expires_in_seconds: 600,
                },
              ],
            })
    );
    worker.use(create.handler);
    await open();
    await side().getByLabelText("Table name").fill("users_archive");
    await button("Preview change").click();
    await button("Apply now").click();
    const dialog = page.getByRole("alertdialog");
    await dialog
      .getByRole("textbox", { name: "Type public.users_archive to confirm" })
      .fill("public.users_archive");
    await dialog.getByRole("button", { name: "Confirm change" }).click();
    await expect.poll(() => nav.goto.mock.calls.length).toBe(1);
    expect(create.sent.at(-1)!.body).toMatchObject({ confirmed: true, confirm_token: "cf_new" });
    expect(String(nav.goto.mock.calls[0]![0])).not.toContain("cf_new");
  });
});

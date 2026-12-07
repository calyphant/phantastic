import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type {
  AlterPolicyBody,
  CreatePolicyBody,
  GrantPrivilegeBody,
  RevokePrivilegeBody,
} from "#lib/api/index.ts";
import { policyCapabilities, roles } from "#lib/testing/api/fixtures/schema.ts";
import { sensitiveColumns } from "#lib/testing/api/fixtures/tables.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { appliedOf, previewOf, recordWrites, refusalOf } from "#lib/testing/api/schema-writes.ts";
import { structureReads } from "#lib/testing/api/structure.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import { structureOf, tablePageOf } from "#lib/testing/schema-structure.ts";
import Fixture from "../table/table.fixture.svelte";

// Phase 5 task 60 (D12, D20, D21, D36): who may change security, the typed confirmation for
// turning RLS off, the policy rules held back before preview, the edit body, the grant refusals
// landing on their fields, the data API warning, and the masked columns' own actions.

vi.mock("$app/state", async () => ({
  page: (await import("#lib/testing/nav.svelte.ts")).nav.page,
}));
vi.mock("$app/navigation", async () => ({
  goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto,
}));

type Sent<B> = B & { dry_run: boolean; base_schema_epoch: number };
const EPOCH = 7;

beforeEach(async () => {
  nav.reset(tablePageOf("users", "security"));
  worker.use(
    sessionFresh(),
    handle(op.listRolesApiV1SchemaConnectionIdRolesGet, () => structuredClone(roles)),
    handle(op.listPolicyCapabilitiesApiV1SchemaPolicyCapabilitiesGet, () =>
      structuredClone(policyCapabilities)
    ),
    // The workspace reviews nothing here: what the panel offers comes from the change alone.
    ...structureReads({ policy: { review_required_risk_levels: [] } })
  );
  await page.viewport(1280, 900);
});

const side = () => page.getByRole("complementary");
const button = (name: string | RegExp) => side().getByRole("button", { name });

async function show(role = "owner") {
  return render(Fixture, { structure: structureOf("users", { role }) });
}

describe("the Security tab's editors", () => {
  it("lets an editor change security and refuses a viewer before any request", async () => {
    const rls = recordWrites(
      op.disableRlsApiV1SchemaConnectionIdTablesTableNameRlsDisablePost,
      "x"
    );
    const grant = recordWrites(op.grantPrivilegeApiV1SchemaConnectionIdGrantsPost, "x");
    worker.use(rls.handler, grant.handler);
    const screen = await show("editor");
    await expect.element(page.getByTestId("rls-disable")).toBeEnabled();
    await expect.element(page.getByTestId("policy-add")).toBeEnabled();
    await expect.element(page.getByTestId("grant-add")).toBeEnabled();
    // Masking is an admin's console setting, not a schema change.
    expect(page.getByTestId("mask-column").elements()).toHaveLength(0);
    screen.unmount();

    await show("viewer");
    await expect.element(page.getByTestId("rls-state")).toBeVisible();
    for (const id of ["rls-disable", "policy-add", "grant-add", "mask-column", "unmask-ssn"]) {
      expect(page.getByTestId(id).elements()).toHaveLength(0);
    }
    expect(rls.sent).toHaveLength(0);
    expect(grant.sent).toHaveLength(0);
  });

  it("turns RLS off only after the table's name is typed", async () => {
    const sql = "ALTER TABLE public.users DISABLE ROW LEVEL SECURITY";
    const challenge = {
      code: "CONFIRMATION_CHALLENGE" as const,
      confirm_token: "cf_rls",
      expires_in_seconds: 600,
    };
    const rls = recordWrites(
      op.disableRlsApiV1SchemaConnectionIdTablesTableNameRlsDisablePost,
      sql,
      (sent) =>
        sent.body.dry_run
          ? previewOf(sql, {
              risk_level: "security_sensitive",
              risk_reasons: ["Every row becomes visible to roles with SELECT."],
            })
          : sent.body.confirmed
            ? appliedOf(sql, { status: "needs-review", migration_id: "mig_rls" })
            : previewOf(sql, {
                dry_run: false,
                status: "blocked",
                code: "CONFIRMATION_REQUIRED",
                requires_confirmation: true,
                risk_level: "security_sensitive",
                warnings: [challenge],
              })
    );
    worker.use(rls.handler);
    await show();
    await page.getByTestId("rls-disable").click();
    await button("Preview change").click();
    await expect
      .element(side().getByText("Every row becomes visible to roles with SELECT."))
      .toBeVisible();
    // A security change at security_sensitive goes to review even where the workspace asks none.
    await expect.element(side().getByRole("radio", { name: "Send for review" })).toBeChecked();
    expect(side().getByRole("radio", { name: "Apply now" }).elements()).toHaveLength(0);
    await button("Send for review").click();
    const dialog = page.getByRole("alertdialog");
    const confirm = dialog.getByRole("button", { name: "Confirm change" });
    await expect.element(confirm).toBeDisabled();
    await dialog
      .getByRole("textbox", { name: "Type public.users to confirm" })
      .fill("public.users");
    await confirm.click();
    await expect.element(side().getByText("It is waiting for review.")).toBeVisible();
    expect(rls.sent.at(-1)!.body).toMatchObject({
      dry_run: false,
      apply_mode: "review_required",
      confirmed: true,
      confirm_token: "cf_rls",
    });
  });

  it("drops a With check condition when the command becomes SELECT, before any preview", async () => {
    const create = recordWrites(
      op.createPolicyApiV1SchemaConnectionIdTablesTableNamePoliciesPost,
      "CREATE POLICY …",
      (sent) =>
        sent.body.dry_run
          ? previewOf("CREATE POLICY …", { risk_level: "security_sensitive" })
          : undefined
    );
    worker.use(create.handler);
    const screen = await show();
    await page.getByTestId("policy-add").click();
    await side().getByLabelText("Policy name").fill("users_self_update");
    await side().getByTestId("policy-command").click();
    await page.getByRole("option", { name: "UPDATE", exact: true }).click();
    await side().getByTestId("policy-add-with_check").click();
    await expect.element(side().getByTestId("policy-side-with_check")).toBeVisible();

    await side().getByTestId("policy-command").click();
    await page.getByRole("option", { name: "SELECT", exact: true }).click();
    await expect.element(side().getByTestId("policy-side-with_check")).not.toBeInTheDocument();
    await side().getByTestId("policy-add-using").click();
    await button("Preview change").click();
    await expect.element(side().getByText("CREATE POLICY …")).toBeVisible();
    // security_sensitive offers Review even though the workspace lists no level for it.
    await expect.element(side().getByRole("radio", { name: "Send for review" })).toBeChecked();
    await expectNoAxeViolations(screen.container);

    const body = create.sent[0]!.body as Sent<CreatePolicyBody>;
    expect(body.policy.command).toBe("SELECT");
    expect(body.policy.with_check).toBeNull();
    expect(body.policy.using).not.toBeNull();
  });

  it("edits a policy without sending its command", async () => {
    const alter = recordWrites(
      op.alterPolicyApiV1SchemaConnectionIdTablesTableNamePoliciesPolicyNamePatch,
      "ALTER POLICY …"
    );
    worker.use(alter.handler);
    await show();
    await page.getByTestId("policy-edit-own_rows").click();
    await side().getByLabelText("Policy name").fill("own_rows_v2");
    await button("Preview change").click();
    await expect.element(side().getByText("ALTER POLICY …")).toBeVisible();
    const sent = alter.sent[0]!;
    expect(sent.body).toMatchObject({
      schema_name: "public",
      new_name: "own_rows_v2",
      roles: ["authenticated"],
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies Partial<Sent<AlterPolicyBody>>);
    expect(sent.body).not.toHaveProperty("command");
    expect(sent.body.current_policy_ast).toMatchObject({ name: "own_rows", command: "SELECT" });
    expect(sent.params.policy_name).toBe("own_rows");
  });

  it("lands a vanished grantee on the role field and warns about the data API", async () => {
    const grant = recordWrites(op.grantPrivilegeApiV1SchemaConnectionIdGrantsPost, "GRANT", () =>
      refusalOf(400, "GRANTEE_ROLE_NOT_FOUND", "The role reporting no longer exists.")
    );
    worker.use(grant.handler);
    await show();
    await page.getByTestId("grant-add").click();
    await side().getByRole("combobox", { name: "Role" }).click();
    await page.getByRole("option", { name: /^authenticated/ }).click();
    await expect
      .element(side().getByTestId("data-api-warning"))
      .toHaveTextContent(/public data API/);
    await side().getByRole("combobox", { name: "Role" }).click();
    await page.getByRole("option", { name: /^reporting/ }).click();
    await button("Preview change").click();
    await expect
      .element(side().getByTestId("role-error"))
      .toHaveTextContent("The role reporting no longer exists.");
    expect(grant.sent[0]!.body).toEqual({
      schema_name: "public",
      table: "users",
      grantee: "reporting",
      privilege: "SELECT",
      with_grant_option: false,
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies Sent<GrantPrivilegeBody>);
  });

  it("says the roles could not be read, and that a chosen role's exposure is unknown", async () => {
    worker.use(
      handle(op.listRolesApiV1SchemaConnectionIdRolesGet, () => problem(403, { code: "FORBIDDEN" }))
    );
    await show();
    await page.getByTestId("policy-edit-own_rows").click();
    await expect.element(side().getByTestId("roles-read")).toHaveAttribute("data-state", "error");
    await expect.element(side().getByTestId("roles-read")).toHaveAttribute("role", "alert");
    await expect.element(side().getByTestId("data-api-unknown")).toBeVisible();
    expect(side().getByTestId("data-api-warning").elements()).toHaveLength(0);
  });

  it("sends a MAINTAIN revoke, and lands PRIVILEGE_NOT_SUPPORTED on the privilege", async () => {
    const revoke = recordWrites(
      op.revokePrivilegeApiV1SchemaConnectionIdGrantsDelete,
      "REVOKE",
      () => refusalOf(400, "PRIVILEGE_NOT_SUPPORTED", "MAINTAIN needs PostgreSQL 17 or later.")
    );
    worker.use(revoke.handler);
    await show();
    await page.getByTestId("revoke-reporting-MAINTAIN").click();
    await button("Preview change").click();
    await expect
      .element(side().getByTestId("privilege-error"))
      .toHaveTextContent("MAINTAIN needs PostgreSQL 17 or later.");
    const sent = revoke.sent[0]!;
    expect(sent.body).toEqual({
      schema_name: "public",
      table: "users",
      grantee: "reporting",
      privilege: "MAINTAIN",
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies Sent<RevokePrivilegeBody>);
    expect(sent.url.search).toBe("");
  });

  it("masks and unmasks columns with the grid's own actions", async () => {
    let list = [...(sensitiveColumns.sensitive_columns["public.users"] ?? [])];
    const puts: unknown[] = [];
    worker.use(
      handle(op.getSensitiveColumnsEndpointApiV1TablesConnectionIdSensitiveColumnsGet, () => ({
        ...sensitiveColumns,
        sensitive_columns: { ...sensitiveColumns.sensitive_columns, "public.users": list },
      })),
      handle(
        op.setSensitiveColumnsApiV1TablesConnectionIdSensitiveColumnsPut,
        async ({ request }) => {
          const body = (await request.json()) as { columns: string[] };
          puts.push(body);
          list = body.columns;
          return {
            schema_name: "public",
            table_name: "users",
            columns: list,
            display_column_cleared: list.includes("email"),
          } as never;
        }
      )
    );
    const screen = await show();
    await expect.element(page.getByTestId("masked-list")).toHaveTextContent("ssn");

    await page.getByTestId("mask-column").click();
    await page.getByRole("menuitem", { name: "email", exact: true }).click();
    const dialog = page.getByRole("alertdialog");
    // email is the display column, which the confirm says before anything is sent.
    await expect.element(dialog).toHaveTextContent(/display column/i);
    expect(puts).toHaveLength(0);
    await dialog.getByRole("button", { name: "Mask values" }).click();
    await expect.element(page.getByTestId("unmask-email")).toBeVisible();
    expect(puts[0]).toEqual({
      schema_name: "public",
      table_name: "users",
      columns: ["ssn", "email"],
    });
    await expectNoAxeViolations(screen.container);

    await page.getByTestId("unmask-ssn").click();
    const typed = page.getByRole("alertdialog");
    await expect.element(typed.getByRole("button", { name: "Unmask values" })).toBeDisabled();
    await typed.getByRole("textbox").fill("ssn");
    await typed.getByRole("button", { name: "Unmask values" }).click();
    await expect.element(page.getByTestId("unmask-ssn")).not.toBeInTheDocument();
    expect(puts[1]).toEqual({ schema_name: "public", table_name: "users", columns: ["email"] });
  });
});

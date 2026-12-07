import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { AlterTriggerBody, CreateTriggerBody, DropTriggerBody } from "#lib/api/index.ts";
import { triggerFunctions } from "#lib/testing/api/fixtures/schema.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { appliedOf, previewOf, recordWrites, refusalOf } from "#lib/testing/api/schema-writes.ts";
import { structureReads } from "#lib/testing/api/structure.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import { structureOf, tablePageOf } from "#lib/testing/schema-structure.ts";
import Fixture from "../table/table.fixture.svelte";

// Phase 5 task 63 (D34): the create body, INSTEAD OF on views only, the state change that stops
// a trigger said to be risky, a rename and a state change in one body, the drop's typed
// confirmation, the extension's refusal in its own words, and a viewer kept out.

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
    handle(op.listTriggerFunctionsApiV1SchemaConnectionIdTriggerFunctionsGet, () =>
      structuredClone(triggerFunctions)
    ),
    ...structureReads({ policy: { review_required_risk_levels: [] } })
  );
  await page.viewport(1280, 900);
});

const side = () => page.getByRole("complementary");
const button = (name: string | RegExp) => side().getByRole("button", { name });

async function show(table: string, role = "owner") {
  nav.reset(tablePageOf(table, "triggers"));
  return render(Fixture, { structure: structureOf(table, { role }) });
}

async function triggerAction(trigger: string, item: string) {
  await page.getByTestId(`trigger-actions-${trigger}`).click();
  await page.getByRole("menuitem", { name: item }).click();
}

describe("the trigger editors", () => {
  it("creates a trigger with the body CreateTriggerBody describes", async () => {
    const create = recordWrites(
      op.createTriggerApiV1SchemaConnectionIdTablesTableNameTriggersPost,
      "CREATE TRIGGER …"
    );
    worker.use(create.handler);
    const screen = await show("audit_log");
    await page.getByTestId("add-trigger").click();
    // Only BEFORE and AFTER on a table.
    await expect.element(side().getByRole("radio", { name: "BEFORE" })).toBeChecked();
    await expect.element(side().getByRole("radio", { name: "AFTER" })).toBeVisible();
    expect(side().getByRole("radio", { name: "INSTEAD OF" }).elements()).toHaveLength(0);

    await side().getByLabelText("Trigger name").fill("audit_log_touch_again");
    await side().getByRole("combobox", { name: "Function" }).click();
    await page.getByRole("option", { name: /^public\.set_updated_at/ }).click();
    await side().getByLabelText("action", { exact: true }).click();
    await button("Preview change").click();
    await expect.element(side().getByText("CREATE TRIGGER …")).toBeVisible();
    await expectNoAxeViolations(screen.container);
    expect(create.sent[0]!.body).toEqual({
      schema_name: "public",
      name: "audit_log_touch_again",
      timing: "BEFORE",
      events: ["UPDATE"],
      level: "ROW",
      function_schema: "public",
      function_name: "set_updated_at",
      update_columns: ["action"],
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies Sent<CreateTriggerBody>);
    expect(create.sent[0]!.params.table_name).toBe("audit_log");
  });

  it("says the trigger functions could not be read, and reads them again on request", async () => {
    let fail = true;
    worker.use(
      handle(op.listTriggerFunctionsApiV1SchemaConnectionIdTriggerFunctionsGet, () =>
        fail ? problem(403, { code: "FORBIDDEN" }) : structuredClone(triggerFunctions)
      )
    );
    await show("audit_log");
    await page.getByTestId("add-trigger").click();
    const alert = side().getByRole("alert").filter({ hasText: "trigger functions" });
    await expect.element(alert).toHaveTextContent(/could not/i);
    fail = false;
    await alert.getByRole("button", { name: "Try again" }).click();
    await expect.element(alert).not.toBeInTheDocument();
    await side().getByRole("combobox", { name: "Function" }).click();
    await expect
      .element(page.getByRole("option", { name: /^public\.set_updated_at/ }))
      .toBeVisible();
  });

  it("offers INSTEAD OF on a view, and only that", async () => {
    await show("active_users");
    await page.getByTestId("add-trigger").click();
    await expect.element(side().getByRole("radio", { name: "INSTEAD OF" })).toBeChecked();
    expect(side().getByRole("radio", { name: "BEFORE" }).elements()).toHaveLength(0);
    expect(side().getByRole("radio", { name: "AFTER" }).elements()).toHaveLength(0);
  });

  it("says why disabling is risky, and sends a rename and a state change in one body", async () => {
    const sql = "ALTER TABLE public.audit_log DISABLE TRIGGER audit_log_touch";
    const alter = recordWrites(
      op.alterTriggerApiV1SchemaConnectionIdTablesTableNameTriggersTriggerNamePatch,
      sql,
      (sent) =>
        sent.body.dry_run
          ? previewOf(sql, {
              risk_level: "risky",
              risk_reasons: ["updated_at stops being set on update."],
            })
          : undefined
    );
    worker.use(alter.handler);
    const screen = await show("audit_log");
    await triggerAction("audit_log_touch", "Edit");
    await side().getByRole("radio", { name: "Disabled" }).click();
    await expect
      .element(
        side().getByText("The trigger stops running; whatever it kept in step falls behind.")
      )
      .toBeVisible();
    await side().getByLabelText("New name").fill("audit_log_touch_paused");
    await button("Preview change").click();
    await expect.element(side().getByText("updated_at stops being set on update.")).toBeVisible();
    await expect.element(side().getByText("Risky", { exact: true })).toBeVisible();
    await expectNoAxeViolations(screen.container);
    const sent = alter.sent[0]!;
    expect(sent.body).toEqual({
      schema_name: "public",
      enable_state: "disabled",
      new_name: "audit_log_touch_paused",
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies Sent<AlterTriggerBody>);
    expect(sent.params).toMatchObject({
      table_name: "audit_log",
      trigger_name: "audit_log_touch",
    });
  });

  it("drops a trigger only after its typed confirmation", async () => {
    const sql = "DROP TRIGGER audit_log_notify ON public.audit_log";
    const drop = recordWrites(
      op.dropTriggerApiV1SchemaConnectionIdTablesTableNameTriggersTriggerNameDelete,
      sql,
      (sent) =>
        sent.body.dry_run
          ? previewOf(sql, { risk_level: "destructive" })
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
                    confirm_token: "cf_trg",
                    expires_in_seconds: 600,
                  },
                ],
              })
    );
    worker.use(drop.handler);
    await show("audit_log");
    await triggerAction("audit_log_notify", "Drop");
    await button("Preview change").click();
    await expect.poll(() => drop.sent.length).toBe(1);
    expect(drop.sent[0]!.body).toEqual({
      schema_name: "public",
      cascade: false,
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies Sent<DropTriggerBody>);
    expect(drop.sent[0]!.url.search).toBe("");
    await button("Apply now").click();
    const dialog = page.getByRole("alertdialog");
    const confirm = dialog.getByRole("button", { name: "Confirm change" });
    await expect.element(confirm).toBeDisabled();
    await dialog
      .getByRole("textbox", { name: "Type public.audit_log.audit_log_notify to confirm" })
      .fill("public.audit_log.audit_log_notify");
    await confirm.click();
    await expect.element(side().getByText("Change applied")).toBeVisible();
    expect(drop.sent.at(-1)!.body).toMatchObject({ confirmed: true, confirm_token: "cf_trg" });
  });

  it("shows the server's words when an extension owns the trigger", async () => {
    const alter = recordWrites(
      op.alterTriggerApiV1SchemaConnectionIdTablesTableNameTriggersTriggerNamePatch,
      "ALTER TRIGGER",
      () => refusalOf(409, "EXTENSION_OWNED_OBJECT", "The extension postgis owns this trigger.")
    );
    worker.use(alter.handler);
    const screen = await show("audit_log");
    await triggerAction("audit_log_touch", "Edit");
    await side().getByLabelText("New name").fill("renamed");
    await button("Preview change").click();
    await expect
      .element(side().getByText("The extension postgis owns this trigger."))
      .toBeVisible();
    await expect.element(side().getByText("The change was refused")).toBeVisible();
    await expectNoAxeViolations(screen.container);
  });

  it("keeps a viewer out before any request", async () => {
    const create = recordWrites(
      op.createTriggerApiV1SchemaConnectionIdTablesTableNameTriggersPost,
      "x"
    );
    worker.use(create.handler);
    const screen = await show("audit_log", "viewer");
    await expect.element(page.getByTestId("triggers-list")).toBeVisible();
    expect(page.getByTestId("add-trigger").elements()).toHaveLength(0);
    expect(page.getByTestId("trigger-actions-audit_log_touch").elements()).toHaveLength(0);
    expect(create.sent).toHaveLength(0);
    await expectNoAxeViolations(screen.container);
  });
});

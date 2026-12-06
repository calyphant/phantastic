import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type {
  AddEnumValueBody,
  CreateEnumBody,
  DropEnumBody,
  RenameEnumValueBody,
} from "#lib/api/index.ts";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { epochsOf, typesBySchema } from "#lib/testing/api/fixtures/schema.ts";
import { SCHEMA_EPOCH } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { appliedOf, previewOf, recordWrites } from "#lib/testing/api/schema-writes.ts";
import { structureReads } from "#lib/testing/api/structure.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import { viewOf } from "#lib/testing/schema-structure.ts";
import Fixture from "../page.fixture.svelte";
import TypeList from "./TypeList.svelte";

// Phase 5 task 74 (D26): each kind of type renders, only enums take writes (and not one an
// extension owns), the enum bodies, `after` and `before` never together, a value rename the
// server rates risky, a value drop that never sends a request, and the enum drop's confirmation.

vi.mock("$app/state", async () => ({
  page: (await import("#lib/testing/nav.svelte.ts")).nav.page,
}));
vi.mock("$app/navigation", async () => ({
  goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto,
}));

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const input = {
  workspaceId: WS,
  connection: readWriteConnection,
  role: "owner",
  guest: false,
  impersonating: false,
  schema: "public",
  seed: null,
};
type Sent<B> = B & { dry_run: boolean; base_schema_epoch: number };
let typeReads = 0;

beforeEach(async () => {
  typeReads = 0;
  nav.reset(`/w/${WS}/c/${CONN}/schema/public/types`);
  worker.use(
    sessionFresh(),
    handle(op.getSchemaEpochsApiV1SchemaConnectionIdSchemaEpochsGet, () => epochsOf("public")),
    handle(op.listTypesApiV1SchemaConnectionIdTypesGet, () => {
      typeReads += 1;
      return structuredClone(typesBySchema.public!);
    }),
    ...structureReads({ policy: { review_required_risk_levels: [] } })
  );
  await page.viewport(1280, 900);
});

const side = () => page.getByRole("complementary");
const button = (name: string | RegExp) => side().getByRole("button", { name });

async function show() {
  const screen = await render(Fixture, viewOf(TypeList, input));
  await expect.element(page.getByTestId("types-list")).toBeVisible();
  return screen;
}

async function enumAction(item: string) {
  await page.getByTestId("enum-actions-order_status").click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

async function pick(label: string, option: string) {
  await side().getByLabelText(label, { exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

describe("types", () => {
  it("renders each kind, with writes on enums only and never on an extension's type", async () => {
    const screen = await show();
    await expect
      .element(page.getByTestId("type-order_status"))
      .toHaveTextContent(/open.*paid.*shipped.*cancelled/);
    await expect
      .element(page.getByTestId("type-positive_int"))
      .toHaveTextContent("CHECK ((VALUE > 0))");
    await expect.element(page.getByTestId("type-point2")).toHaveTextContent(/x.*double precision/);
    await expect
      .element(page.getByTestId("type-citext"))
      .toHaveTextContent("Owned by the extension citext; read-only here.");
    await expect.element(page.getByTestId("enum-actions-order_status")).toBeEnabled();
    for (const name of ["positive_int", "point2", "citext"]) {
      expect(page.getByTestId(`enum-actions-${name}`).elements()).toHaveLength(0);
    }
    await expect
      .element(page.getByText("Domains and composite types are read-only here."))
      .toBeVisible();
    await expectNoAxeViolations(screen.container);
  });

  it("creates an enum with its values in order, and holds back a repeated value", async () => {
    const create = recordWrites(op.createEnumApiV1SchemaConnectionIdEnumsPost, "CREATE TYPE …");
    worker.use(create.handler);
    await show();
    await page.getByTestId("new-enum").click();
    await side().getByLabelText("Enum name").fill("priority");
    const values = side().getByLabelText("Values, in order");
    await values.fill("low\nhigh\nlow");
    await expect.element(side().getByText("Each value must be different.")).toBeVisible();
    await expect.element(button("Preview change")).toBeDisabled();
    await values.fill("low\nnormal\nhigh");
    await button("Preview change").click();
    await expect.element(side().getByText("CREATE TYPE …")).toBeVisible();
    expect(create.sent).toHaveLength(1);
    expect(create.sent[0]!.body).toEqual({
      schema_name: "public",
      name: "priority",
      values: ["low", "normal", "high"],
      dry_run: true,
      base_schema_epoch: SCHEMA_EPOCH,
    } satisfies Sent<CreateEnumBody>);
  });

  it("adds a value after one, or before one, never both", async () => {
    const add = recordWrites(
      op.addEnumValueApiV1SchemaConnectionIdEnumsEnumNameValuesPost,
      "ALTER TYPE … ADD VALUE"
    );
    worker.use(add.handler);
    const screen = await show();
    await enumAction("Add a value to order_status");
    await side().getByLabelText("Value", { exact: true }).fill("refunded");
    await pick("Position", "After");
    await pick("After", "paid");
    await button("Preview change").click();
    await expect.poll(() => add.sent.length).toBe(1);
    expect(add.sent[0]!.body).toEqual({
      schema_name: "public",
      value: "refunded",
      after: "paid",
      dry_run: true,
      base_schema_epoch: SCHEMA_EPOCH,
    } satisfies Sent<AddEnumValueBody>);
    expect(add.sent[0]!.params.enum_name).toBe("order_status");
    await expectNoAxeViolations(screen.container);

    await pick("Position", "Before");
    await button(/Preview/).click();
    await expect.poll(() => add.sent.length).toBe(2);
    expect(add.sent[1]!.body).toMatchObject({ value: "refunded", before: "paid" });
    expect(add.sent[1]!.body).not.toHaveProperty("after");
  });

  it("renames a value, showing the server's risky rating", async () => {
    const sql = "ALTER TYPE public.order_status RENAME VALUE 'open' TO 'pending'";
    const rename = recordWrites(
      op.renameEnumValueApiV1SchemaConnectionIdEnumsEnumNameValuesPatch,
      sql,
      (sent) =>
        sent.body.dry_run
          ? previewOf(sql, {
              risk_level: "risky",
              risk_reasons: ["Queries comparing with 'open' stop matching."],
            })
          : undefined
    );
    worker.use(rename.handler);
    await show();
    await enumAction("Rename a value of order_status");
    await side().getByLabelText("New value").fill("pending");
    await button("Preview change").click();
    await expect.element(side().getByText("Risky", { exact: true })).toBeVisible();
    await expect
      .element(side().getByText("Queries comparing with 'open' stop matching."))
      .toBeVisible();
    expect(rename.sent[0]!.body).toEqual({
      schema_name: "public",
      old_value: "open",
      new_value: "pending",
      dry_run: true,
      base_schema_epoch: SCHEMA_EPOCH,
    } satisfies Sent<RenameEnumValueBody>);
  });

  it("never sends a value drop, and says why", async () => {
    const drop = recordWrites(
      op.dropEnumValueApiV1SchemaConnectionIdEnumsEnumNameValuesValueDelete,
      "x"
    );
    worker.use(drop.handler);
    await show();
    await page.getByTestId("enum-actions-order_status").click();
    const item = page.getByRole("menuitem", { name: /Drop a value/ });
    await expect.element(item).toHaveAttribute("data-disabled", "");
    await expect
      .element(item)
      .toHaveTextContent(
        "PostgreSQL cannot drop an enum value; replace the type in a reviewed migration."
      );
    expect(drop.sent).toHaveLength(0);
  });

  it("drops the enum only after its typed confirmation", async () => {
    const sql = "DROP TYPE public.order_status";
    const drop = recordWrites(op.dropEnumApiV1SchemaConnectionIdEnumsEnumNameDelete, sql, (sent) =>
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
                  confirm_token: "cf_enum",
                  expires_in_seconds: 600,
                },
              ],
            })
    );
    worker.use(drop.handler);
    await show();
    await enumAction("Drop");
    await button("Preview change").click();
    await expect.poll(() => drop.sent.length).toBe(1);
    expect(drop.sent[0]!.body).toEqual({
      schema_name: "public",
      cascade: false,
      dry_run: true,
      base_schema_epoch: SCHEMA_EPOCH,
    } satisfies Sent<DropEnumBody>);
    expect(drop.sent[0]!.url.search).toBe("");
    await button("Apply now").click();
    const dialog = page.getByRole("alertdialog");
    await expect.element(dialog.getByRole("button", { name: "Confirm change" })).toBeDisabled();
    await dialog
      .getByRole("textbox", { name: "Type public.order_status to confirm" })
      .fill("public.order_status");
    const before = typeReads;
    await dialog.getByRole("button", { name: "Confirm change" }).click();
    await expect.element(side().getByText("Change applied")).toBeVisible();
    expect(drop.sent.at(-1)!.body).toMatchObject({ confirmed: true, confirm_token: "cf_enum" });
    // The list reads again after the change; the test ends once it has, not while it is in flight.
    await expect.poll(() => typeReads).toBeGreaterThan(before);
  });
});

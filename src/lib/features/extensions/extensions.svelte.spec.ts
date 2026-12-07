import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { ConnectionResponse, DisableRequest, EnableRequest } from "#lib/api/index.ts";
import {
  readOnlyConnection,
  readWriteConnection,
  unverifiedConnection,
} from "#lib/testing/api/fixtures/connections.ts";
import { epochsOf, extensionCatalogue } from "#lib/testing/api/fixtures/schema.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { appliedOf, previewOf, recordWrites } from "#lib/testing/api/schema-writes.ts";
import { structureReads } from "#lib/testing/api/structure.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import { viewOf } from "#lib/testing/schema-structure.ts";
import Fixture from "../schema/page.fixture.svelte";
import ExtensionCatalogue from "./ExtensionCatalogue.svelte";

// Phase 5 task 84 (D12, D30): the catalogue as returned with its uncurated entry, enable's three
// calls (preview, submit, confirmed submit), remove's `cascade` sent false until chosen, a
// read-only connection kept to the preview and Save for later, a viewer kept out, the database's
// refusal of the install shown with the migration it left, and `?extension=` arriving marked.

vi.mock("$app/state", async () => ({
  page: (await import("#lib/testing/nav.svelte.ts")).nav.page,
}));
vi.mock("$app/navigation", async () => ({
  goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto,
}));

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const EPOCH = 7;
type Sent<B> = B & { dry_run: boolean; base_schema_epoch: number };

beforeEach(async () => {
  nav.reset(`/w/${WS}/c/${CONN}/schema/public/extensions`);
  worker.use(
    sessionFresh(),
    handle(op.listAllExtensionsApiV1ExtensionsConnectionIdGet, () =>
      structuredClone(extensionCatalogue)
    ),
    handle(op.getSchemaEpochsApiV1SchemaConnectionIdSchemaEpochsGet, () => epochsOf("public")),
    ...structureReads({ policy: { review_required_risk_levels: [] } })
  );
  await page.viewport(1280, 900);
});

const side = () => page.getByRole("complementary");
const button = (name: string | RegExp) => side().getByRole("button", { name });

async function show(role = "owner", connection: ConnectionResponse = readWriteConnection) {
  const screen = await render(
    Fixture,
    viewOf(ExtensionCatalogue, {
      workspaceId: WS,
      connection,
      role,
      guest: false,
      impersonating: false,
      schema: "public",
      seed: null,
    })
  );
  await expect.element(page.getByTestId("extensions-table")).toBeVisible();
  return screen;
}

describe("the extensions catalogue", () => {
  it("keeps a viewer out before any request", async () => {
    const enable = recordWrites(op.enableApiV1ExtensionsConnectionIdEnablePost, "x");
    worker.use(enable.handler);
    const screen = await show("viewer");
    expect(page.getByTestId("extension-action-vector").elements()).toHaveLength(0);
    expect(page.getByTestId("extension-action-postgis").elements()).toHaveLength(0);
    expect(enable.sent).toHaveLength(0);
    await expectNoAxeViolations(screen.container);
  });

  it("lists the counts as returned, the uncurated entry as it arrives, and the linked one marked", async () => {
    nav.reset(`/w/${WS}/c/${CONN}/schema/public/extensions?extension=vector`);
    const screen = await show();
    await expect
      .element(page.getByTestId("extension-counts"))
      .toHaveTextContent("2 installed of 4 available");
    await expect
      .element(page.getByTestId("extension-pg_custom_thing"))
      .toHaveTextContent(/Not reviewed by Calyphant/);
    await expect
      .element(page.getByTestId("extension-vector"))
      .toHaveAttribute("aria-current", "true");
    expect(page.getByTestId("extension-postgis").element().hasAttribute("aria-current")).toBe(
      false
    );
    await expectNoAxeViolations(screen.container);
  });

  it("enables in three calls: preview, submit, and the confirmed submit", async () => {
    const sql = 'CREATE EXTENSION IF NOT EXISTS "vector" SCHEMA public';
    const enable = recordWrites(op.enableApiV1ExtensionsConnectionIdEnablePost, sql, (sent) =>
      sent.body.dry_run
        ? previewOf(sql)
        : sent.body.confirmed
          ? appliedOf(sql)
          : previewOf(sql, {
              dry_run: false,
              status: "blocked",
              code: "CONFIRMATION_REQUIRED",
              requires_confirmation: true,
              warnings: [
                {
                  code: "CONFIRMATION_CHALLENGE",
                  confirm_token: "cf_ext",
                  expires_in_seconds: 600,
                },
              ],
            })
    );
    worker.use(enable.handler);
    const screen = await show();
    await page.getByTestId("extension-action-vector").click();
    await expect.element(side().getByText("Installs into the schema public.")).toBeVisible();
    await button("Preview change").click();
    await expect.element(side().getByText(sql)).toBeVisible();
    await expectNoAxeViolations(screen.container);
    // The preview carries no confirmation token; only the confirmed submit does.
    expect(enable.sent[0]!.body).toEqual({
      name: "vector",
      schema_name: "public",
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies Sent<EnableRequest>);

    await button("Apply now").click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("button", { name: "Confirm change" }).click();
    await expect.element(side().getByText("Change applied")).toBeVisible();
    expect(enable.sent).toHaveLength(3);
    expect(enable.sent[1]!.body).toMatchObject({ dry_run: false, apply_mode: "now" });
    expect(enable.sent[1]!.body).not.toHaveProperty("confirmed");
    expect(enable.sent[2]!.body).toMatchObject({
      dry_run: false,
      apply_mode: "now",
      confirmed: true,
      confirm_token: "cf_ext",
    });
    expect(enable.sent.every((s) => !("save_as_migration" in s.body))).toBe(true);
  });

  it("removes with `cascade` false until it is chosen", async () => {
    const remove = recordWrites(
      op.disableApiV1ExtensionsConnectionIdExtensionNameDelete,
      'DROP EXTENSION "postgis"'
    );
    worker.use(remove.handler);
    await show();
    await page.getByTestId("extension-action-postgis").click();
    await button("Preview change").click();
    await expect.poll(() => remove.sent.length).toBe(1);
    expect(remove.sent[0]!.body).toEqual({
      cascade: false,
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies Sent<DisableRequest>);
    expect(remove.sent[0]!.params.extension_name).toBe("postgis");

    await side().getByLabelText("Also remove dependent objects").click();
    await button("Preview change").click();
    await expect.poll(() => remove.sent.length).toBe(2);
    expect(remove.sent[1]!.body).toMatchObject({ cascade: true, dry_run: true });
  });

  it("confirms the previewed `cascade`, and locks the checkbox while the submit runs", async () => {
    const sql = 'DROP EXTENSION "postgis"';
    const bodies: Record<string, unknown>[] = [];
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    worker.use(
      handle(op.disableApiV1ExtensionsConnectionIdExtensionNameDelete, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        bodies.push(body);
        if (body.dry_run) return previewOf(sql) as never;
        if (body.confirmed) return appliedOf(sql) as never;
        await held;
        return previewOf(sql, {
          dry_run: false,
          status: "blocked",
          code: "CONFIRMATION_REQUIRED",
          requires_confirmation: true,
          warnings: [
            { code: "CONFIRMATION_CHALLENGE", confirm_token: "cf_drop", expires_in_seconds: 600 },
          ],
        }) as never;
      })
    );
    await show();
    await page.getByTestId("extension-action-postgis").click();
    await button("Preview change").click();
    await expect.element(side().getByText(sql)).toBeVisible();
    await button("Apply now").click();
    await expect.poll(() => bodies.length).toBe(2);
    const box = side().getByLabelText("Also remove dependent objects");
    // A tick while the submit runs: refused by the disabled box, and never sent if it got through.
    (box.element() as HTMLElement).click();
    await expect.element(box).toBeDisabled();
    await expect.element(box).not.toBeChecked();
    release();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("button", { name: "Confirm change" }).click();
    await expect.element(side().getByText("Change applied")).toBeVisible();
    expect(bodies.map((b) => b.cascade)).toEqual([false, false, false]);
    expect(bodies[2]).toMatchObject({ confirmed: true, confirm_token: "cf_drop" });
  });

  it.each([
    ["read-only", readOnlyConnection],
    ["unverified", unverifiedConnection],
  ])("keeps a %s connection to the preview and Save for later", async (_, connection) => {
    const sql = 'CREATE EXTENSION IF NOT EXISTS "vector" SCHEMA public';
    const enable = recordWrites(op.enableApiV1ExtensionsConnectionIdEnablePost, sql, (sent) =>
      sent.body.apply_mode === "pending"
        ? appliedOf(sql, { status: "pending", migration_id: "mig_ext", migration_label: "vector" })
        : undefined
    );
    worker.use(enable.handler);
    await show("owner", connection);
    await page.getByTestId("extension-action-vector").click();
    await button("Preview change").click();
    await expect.element(side().getByRole("radio", { name: "Save for later" })).toBeChecked();
    expect(side().getByRole("radio").elements()).toHaveLength(1);
    expect(side().getByRole("button", { name: "Apply now" }).elements()).toHaveLength(0);
    await button("Save for later").click();
    await expect.element(side().getByText("Saved as migration vector")).toBeVisible();
    expect(enable.sent.at(-1)!.body).toMatchObject({ dry_run: false, apply_mode: "pending" });
  });

  it("shows the database's refusal of the install with the migration it recorded", async () => {
    const sql = 'CREATE EXTENSION IF NOT EXISTS "vector" SCHEMA public';
    const enable = recordWrites(op.enableApiV1ExtensionsConnectionIdEnablePost, sql, (sent) =>
      sent.body.dry_run === false
        ? previewOf(sql, {
            dry_run: false,
            status: "blocked",
            code: "INSUFFICIENT_PRIVILEGES",
            migration_id: "mig_priv",
            migration_label: "vector",
          })
        : undefined
    );
    worker.use(enable.handler);
    const screen = await show();
    await page.getByTestId("extension-action-vector").click();
    await button("Preview change").click();
    await button("Apply now").click();
    await expect
      .element(side().getByTestId("extension-privileges"))
      .toHaveTextContent(/recorded as a migration/);
    await expectNoAxeViolations(screen.container);
    expect(enable.sent).toHaveLength(2);
  });
});

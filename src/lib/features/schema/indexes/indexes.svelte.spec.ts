import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { CreateIndexBody, DropIndexBody } from "#lib/api/index.ts";
import { extensionCatalogue, indexMethods } from "#lib/testing/api/fixtures/schema.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { appliedOf, previewOf, recordWrites } from "#lib/testing/api/schema-writes.ts";
import { structureReads } from "#lib/testing/api/structure.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import { structureOf, tablePageOf } from "#lib/testing/schema-structure.ts";
import Fixture from "../table/table.fixture.svelte";

// Phase 5 task 48 (D11, D17): the index editors' bodies, the build without locking writes sent
// once at the top level, a connection that must register the change, and the server's own risk
// for a drop.

vi.mock("$app/state", async () => ({
  page: (await import("#lib/testing/nav.svelte.ts")).nav.page,
}));
vi.mock("$app/navigation", async () => ({
  goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto,
}));

beforeEach(async () => {
  nav.reset(tablePageOf("users", "indexes"));
  worker.use(
    sessionFresh(),
    handle(op.listIndexMethodsApiV1SchemaIndexMethodsGet, () => structuredClone(indexMethods)),
    // pgvector installed, so its methods are offered.
    handle(op.listAllExtensionsApiV1ExtensionsConnectionIdGet, () => ({
      ...extensionCatalogue,
      extensions: extensionCatalogue.extensions.map((entry) =>
        entry.name === "vector" ? { ...entry, installed: true } : entry
      ),
    })),
    ...structureReads({ policy: { review_required_risk_levels: [] } })
  );
  await page.viewport(1280, 900);
});

const side = () => page.getByRole("complementary");
const button = (name: string | RegExp) => side().getByRole("button", { name });
const EPOCH = 7;

describe("the index editors", () => {
  it("sends an hnsw index with its options flat on `index`, built without locking writes", async () => {
    const create = recordWrites(op.createIndexApiV1SchemaConnectionIdIndexesPost, "CREATE INDEX …");
    worker.use(create.handler);
    const screen = await render(Fixture, { structure: structureOf("users") });
    await page.getByTestId("add-index").click();
    await side().getByLabelText("Index name").fill("users_profile_hnsw");
    await side().getByLabelText("profile", { exact: true }).click();
    await side().getByTestId("index-method").click();
    await page.getByRole("option", { name: /^hnsw/ }).click();
    await side().getByLabelText("Connections per node (m)").fill("16");
    await side().getByLabelText("Build search width (ef_construction)").fill("64");
    await side().getByLabelText("Build without locking writes").click();
    await button("Preview change").click();
    await expect.element(side().getByText("CREATE INDEX …")).toBeVisible();
    await expectNoAxeViolations(screen.container);

    const body = create.sent[0]!.body;
    expect(body).toEqual({
      schema_name: "public",
      table_name: "users",
      concurrently: true,
      index: {
        name: "users_profile_hnsw",
        columns: ["profile"],
        method: "hnsw",
        unique: false,
        predicate: null,
        vector_m: 16,
        vector_ef_construction: 64,
      },
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies CreateIndexBody);
    // The build mode is said once, at the top level (D17).
    expect(body.index).not.toHaveProperty("concurrently");
  });

  it("offers only Save for later when the connection must register the change", async () => {
    const sql = "CREATE INDEX users_age_idx ON public.users (age)";
    const create = recordWrites(op.createIndexApiV1SchemaConnectionIdIndexesPost, sql, (sent) =>
      sent.body.dry_run === false && sent.body.apply_mode === "now"
        ? problem(409, { code: "MIGRATION_REGISTRATION_REQUIRED" })
        : sent.body.apply_mode === "pending"
          ? appliedOf(sql, { status: "pending", migration_id: "mig_9", migration_label: "age" })
          : undefined
    );
    worker.use(create.handler);
    await render(Fixture, { structure: structureOf("users") });
    await page.getByTestId("add-index").click();
    await side().getByLabelText("age", { exact: true }).click();
    await button("Preview change").click();
    await button("Apply now").click();
    await expect.element(side().getByRole("radio", { name: "Save for later" })).toBeChecked();
    expect(side().getByRole("radio").elements()).toHaveLength(1);
    await button("Save for later").click();
    await expect.element(side().getByText("Saved as migration age")).toBeVisible();
    expect(create.sent.at(-1)!.body).toMatchObject({ dry_run: false, apply_mode: "pending" });
  });

  it("drops an index with its options in the body, showing the server's usage-based risk", async () => {
    const sql = "DROP INDEX public.users_active_idx";
    const drop = recordWrites(
      op.dropIndexApiV1SchemaConnectionIdIndexesIndexNameDelete,
      sql,
      (sent) =>
        sent.body.dry_run
          ? previewOf(sql, {
              risk_level: "risky",
              risk_reasons: ["The index answered 1,204 scans in the last day."],
            })
          : undefined
    );
    worker.use(drop.handler);
    const screen = await render(Fixture, { structure: structureOf("users") });
    await page.getByTestId("index-actions-users_active_idx").click();
    await page.getByRole("menuitem", { name: "Drop" }).click();
    await button("Preview change").click();
    await expect
      .element(side().getByText("The index answered 1,204 scans in the last day."))
      .toBeVisible();
    await expectNoAxeViolations(screen.container);

    const sent = drop.sent[0]!;
    expect(sent.body).toEqual({
      schema_name: "public",
      dry_run: true,
      base_schema_epoch: EPOCH,
    } satisfies DropIndexBody);
    expect(sent.url.pathname).toMatch(/\/indexes\/users_active_idx$/);
    expect(sent.url.search).toBe("");
  });
});

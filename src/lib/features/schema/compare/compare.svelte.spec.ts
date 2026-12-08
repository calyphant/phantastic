import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { DiffJobResponse, DiffResult } from "#lib/api/index.ts";
import { readOnlyConnection, readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { refusalOf } from "#lib/testing/api/schema-writes.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import Fixture from "./compare.fixture.svelte";

vi.mock("$app/state", async () => ({
  page: (await import("#lib/testing/nav.svelte.ts")).nav.page,
}));
vi.mock("$app/navigation", async () => ({
  goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto,
}));

const HERE = "/w/w1/c/c1/schema/public/compare";
beforeEach(() => nav.reset(HERE));

// Phase 5 task 79 (D28, D29): each source end to end through msw, the shared `429` pause, a
// `TIMEOUT` retried, a `413` read as a file too large, a lost job compared again, and saving.

const props = { workspaceId: workspaces.owner.id, connection: readWriteConnection, role: "owner" };

const result: DiffResult = {
  source_label: "Production",
  target_label: "Replica",
  diff_source: "live",
  has_destructive_changes: true,
  summary: "2 changes, 1 destructive.",
  changes: [
    {
      kind: "table_added",
      object_type: "table",
      object_name: "audit_log",
      table_name: null,
      detail: null,
      is_destructive: false,
      sql: null,
      migration_version: null,
      migration_order_index: null,
      migration_label: null,
    },
    {
      kind: "column_dropped",
      object_type: "column",
      object_name: "legacy_flag",
      table_name: "users",
      detail: "Its data is lost.",
      is_destructive: true,
      sql: null,
      migration_version: null,
      migration_order_index: null,
      migration_label: null,
    },
  ],
  sql: "CREATE TABLE public.audit_log (id bigint);\nALTER TABLE public.users DROP COLUMN legacy_flag;",
};

const pending: DiffJobResponse = { job_id: "job-1", status: "PENDING", result: null, error: null };
const completed = (r: DiffResult = result, error: string | null = null): DiffJobResponse => ({
  job_id: "job-1",
  status: "COMPLETED",
  result: r,
  error,
});

/** The workspace's connections and a status read that answers each call from `reads` in turn. */
function answers(reads: (() => DiffJobResponse | Response)[] = [() => completed()]) {
  let at = 0;
  return [
    sessionFresh(),
    handle(op.listConnectionsApiV1ConnectionsGet, () => ({
      items: [readWriteConnection, readOnlyConnection],
      total: 2,
      limit: 100,
      offset: 0,
    })),
    handle(op.getDiffStatusApiV1SchemaDiffJobIdStatusGet, () =>
      reads[Math.min(at++, reads.length - 1)]!()
    ),
  ];
}

async function chooseTarget() {
  await page.getByTestId("compare-target").click();
  await page.getByRole("option", { name: readOnlyConnection.name }).click();
}

afterEach(() => vi.restoreAllMocks());

describe("Compare's source tab", () => {
  it("opens the tab the URL names and keeps a choice in ?source=", async () => {
    worker.use(...answers());
    nav.reset(`${HERE}?source=backup`);
    await render(Fixture, props);
    await expect
      .element(page.getByTestId("compare-tab-backup"))
      .toHaveAttribute("aria-selected", "true");
    await page.getByTestId("compare-tab-sql").click();
    expect(nav.goto).toHaveBeenLastCalledWith(`${HERE}?source=sql`, {
      replace: true,
      reset: false,
    });
    await expect.element(page.getByRole("textbox", { name: "Target schema SQL" })).toBeVisible();
    await page.getByTestId("compare-tab-connection").click();
    expect(nav.goto).toHaveBeenLastCalledWith(HERE, { replace: true, reset: false });
  });
});

describe("Compare", () => {
  it("compares with another connection, never itself, and saves the SQL as a migration", async () => {
    let started: unknown = null;
    let saved: unknown = null;
    worker.use(
      ...answers([() => ({ ...pending, status: "PROCESSING" }), () => completed()]),
      handle(op.requestSchemaDiffApiV1SchemaDiffPost, async ({ request }) => {
        started = await request.json();
        return pending;
      }),
      handle(
        op.createDiffMigrationApiV1SchemaConnectionIdDiffMigrationPost,
        async ({ request }) => {
          saved = await request.json();
          return {
            migration_id: "m1",
            version: "20261205120000",
            label: "Match replica",
            generated_by: "diff",
            has_conflict: true,
            syntax_valid: true,
            parser_fallback_objects: [
              { name: "legacy_flag", table_name: "users", object_type: "column" } as never,
            ],
          };
        }
      )
    );
    await render(Fixture, props);
    await expect.element(page.getByTestId("compare-run")).toBeDisabled();
    await page.getByTestId("compare-target").click();
    await expect
      .element(page.getByRole("option", { name: readWriteConnection.name }))
      .not.toBeInTheDocument();
    await page.getByRole("option", { name: readOnlyConnection.name }).click();
    await page.getByTestId("compare-run").click();
    await expect.element(page.getByTestId("compare-running")).toBeVisible();
    await expect.element(page.getByTestId("diff-result"), { timeout: 6_000 }).toBeVisible();
    expect(started).toEqual({
      source_connection_id: readWriteConnection.id,
      target_connection_id: readOnlyConnection.id,
      schema_name: "public",
    });
    await expect
      .element(page.getByTestId("diff-direction"))
      .toHaveTextContent("Production compared with Replica");
    await expect.element(page.getByTestId("diff-group-table")).toHaveTextContent("audit_log");
    await expect
      .element(page.getByTestId("diff-group-column"))
      .toHaveTextContent("users.legacy_flag");
    await expect.element(page.getByText("Destructive: 1")).toBeVisible();
    await expectNoAxeViolations(document.body);

    await page.getByTestId("save-diff").click();
    await expect
      .element(page.getByText("This SQL changes this connection to match Replica."))
      .toBeVisible();
    await page.getByLabelText("Label").fill("Match replica");
    await page.getByRole("dialog").getByRole("button", { name: "Save as migration" }).click();
    await expect.element(page.getByTestId("diff-saved")).toHaveTextContent("20261205120000");
    // The migrations detail page exists in this build, so the saved migration is linked (D32).
    await expect
      .element(page.getByTestId("diff-saved-link"))
      .toHaveAttribute("href", `/w/${props.workspaceId}/c/${props.connection.id}/migrations/m1`);
    await expect.element(page.getByTestId("diff-saved-conflict")).toBeVisible();
    await expect
      .element(page.getByTestId("diff-saved-fallback"))
      .toHaveTextContent("users.legacy_flag");
    expect(saved).toEqual({ label: "Match replica", up_sql: result.sql, down_sql: null });
  });

  it("compares pasted SQL, and shows a partial result's error as a banner", async () => {
    let body: unknown = null;
    worker.use(
      ...answers([
        () => completed({ ...result, diff_source: "schema_only" }, "2 objects skipped."),
      ]),
      handle(
        op.diffLiveAgainstSqlApiV1SchemaConnectionIdDiffAgainstSqlPost,
        async ({ request }) => {
          body = await request.json();
          return pending;
        }
      )
    );
    await render(Fixture, props);
    await page.getByTestId("compare-tab-sql").click();
    await page.getByRole("textbox", { name: "Target schema SQL" }).click();
    await userEvent.keyboard("CREATE TABLE audit_log (id bigint);");
    await page.getByTestId("compare-run").click();
    await expect.element(page.getByTestId("diff-partial")).toHaveTextContent("2 objects skipped.");
    await expect.element(page.getByText("Compared by schema only.")).toBeVisible();
    expect(body).toEqual({
      schema_name: "public",
      schema_sql: "CREATE TABLE audit_log (id bigint);",
    });
  });

  it("refuses a file that is not .gz or over 64 MiB before upload, and reads a 413", async () => {
    let uploads = 0;
    worker.use(
      ...answers(),
      handle(op.diffLiveAgainstCalyphApiV1SchemaConnectionIdDiffAgainstCalyphPost, () => {
        uploads += 1;
        return new Response(JSON.stringify({ detail: "Request entity too large" }), {
          status: 413,
          headers: { "content-type": "application/json" },
        });
      })
    );
    await render(Fixture, props);
    await page.getByTestId("compare-tab-backup").click();
    const input = page.getByLabelText("Backup file (.gz)");
    await input.upload(new File([new Uint8Array([1])], "schema.sql"));
    await expect.element(page.getByTestId("compare-file-problem")).toHaveTextContent(".gz");
    await expect.element(page.getByTestId("compare-run")).toBeDisabled();

    vi.spyOn(Blob.prototype, "size", "get").mockReturnValue(64 * 1024 * 1024 + 1);
    await input.upload(new File([new Uint8Array([1])], "big.calyph.gz"));
    await expect.element(page.getByTestId("compare-file-problem")).toHaveTextContent("64 MiB");
    vi.restoreAllMocks();

    await input.upload(new File([new Uint8Array([1])], "ok.calyph.gz"));
    await expect.element(page.getByTestId("compare-file-problem")).not.toBeInTheDocument();
    await page.getByTestId("compare-run").click();
    await expect.element(page.getByTestId("compare-too-large")).toBeVisible();
    expect(uploads).toBe(1);
  });

  it("says in its own words that the server refused the file as a backup", async () => {
    worker.use(
      ...answers(),
      handle(op.diffLiveAgainstCalyphApiV1SchemaConnectionIdDiffAgainstCalyphPost, () =>
        refusalOf(400, "BACKUP_FILE_INVALID", "File must be a .calyph.gz backup file.")
      )
    );
    const screen = await render(Fixture, props);
    await page.getByTestId("compare-tab-backup").click();
    await page
      .getByLabelText("Backup file (.gz)")
      .upload(new File([new Uint8Array([1])], "renamed.calyph.gz"));
    await page.getByTestId("compare-run").click();
    await expect
      .element(page.getByText("That file is not a Calyphant backup.", { exact: false }))
      .toBeVisible();
    expect(page.getByText("Something went wrong.").elements()).toHaveLength(0);
    await expectNoAxeViolations(screen.container);
  });

  it("words the server's refusal of a schema name it cannot quote (422 SCHEMA_NAME_INVALID)", async () => {
    let sent: unknown = null;
    worker.use(
      ...answers(),
      handle(
        op.diffLiveAgainstCalyphApiV1SchemaConnectionIdDiffAgainstCalyphPost,
        async ({ request }) => {
          sent = (await request.formData()).get("schema_name");
          return new Response(
            JSON.stringify({
              code: "SCHEMA_NAME_INVALID",
              error: "schema_name must not contain a double quote.",
              detail: {
                code: "SCHEMA_NAME_INVALID",
                message: "schema_name must not contain a double quote.",
              },
              request_id: "spec",
            }),
            { status: 422, headers: { "content-type": "application/json" } }
          );
        }
      )
    );
    const screen = await render(Fixture, props);
    await page.getByTestId("compare-tab-backup").click();
    await page.getByLabelText("Schema", { exact: true }).fill('my"schema');
    await page
      .getByLabelText("Backup file (.gz)")
      .upload(new File([new Uint8Array([1])], "ok.calyph.gz"));
    await page.getByTestId("compare-run").click();
    await expect
      .element(page.getByText("That schema name cannot be compared.", { exact: false }))
      .toBeVisible();
    expect(sent).toBe('my"schema');
    await expectNoAxeViolations(screen.container);
  });

  it("shows why the server refused to save the SQL (400 SCHEMA_REQUEST_INVALID)", async () => {
    worker.use(
      ...answers(),
      handle(op.requestSchemaDiffApiV1SchemaDiffPost, () => pending),
      handle(op.createDiffMigrationApiV1SchemaConnectionIdDiffMigrationPost, () =>
        refusalOf(400, "SCHEMA_REQUEST_INVALID", "up_sql has an unterminated string literal.")
      )
    );
    await render(Fixture, props);
    await chooseTarget();
    await page.getByTestId("compare-run").click();
    await expect.element(page.getByTestId("diff-result"), { timeout: 6_000 }).toBeVisible();
    await page.getByTestId("save-diff").click();
    await page.getByLabelText("Label").fill("Match replica");
    await page.getByRole("dialog").getByRole("button", { name: "Save as migration" }).click();
    await expect
      .element(page.getByRole("dialog").getByText("up_sql has an unterminated string literal."))
      .toBeVisible();
    expect(page.getByText("Something went wrong.").elements()).toHaveLength(0);
  });

  it("pauses Compare on every tab after a 429, until Retry-After passes", async () => {
    worker.use(
      ...answers(),
      handle(op.diffLiveAgainstSqlApiV1SchemaConnectionIdDiffAgainstSqlPost, () =>
        problem(429, { code: "RATE_LIMITED" }, { retryAfter: 1 })
      )
    );
    await render(Fixture, props);
    await page.getByTestId("compare-tab-sql").click();
    await page.getByRole("textbox", { name: "Target schema SQL" }).click();
    await userEvent.keyboard("CREATE TABLE t (id int);");
    await page.getByTestId("compare-run").click();
    await expect.element(page.getByTestId("compare-paused")).toBeVisible();
    await expect.element(page.getByTestId("compare-failed")).not.toBeInTheDocument();
    await page.getByTestId("compare-tab-connection").click();
    await chooseTarget();
    await expect.element(page.getByTestId("compare-run")).toBeDisabled();
    await expect
      .element(page.getByTestId("compare-paused"), { timeout: 3_000 })
      .not.toBeInTheDocument();
    await expect.element(page.getByTestId("compare-run")).toBeEnabled();
  });

  it("offers a retry after TIMEOUT, and to compare again when the job is gone", async () => {
    let starts = 0;
    worker.use(
      ...answers([
        () => ({ ...pending, status: "TIMEOUT", error: "Timed out." }),
        () => problem(404, { code: "DIFF_JOB_NOT_FOUND" }),
        () => completed(),
      ]),
      handle(op.requestSchemaDiffApiV1SchemaDiffPost, () => {
        starts += 1;
        return pending;
      })
    );
    await render(Fixture, props);
    await chooseTarget();
    await page.getByTestId("compare-run").click();
    await expect.element(page.getByTestId("compare-timeout")).toBeVisible();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect.element(page.getByTestId("compare-expired")).toBeVisible();
    await page.getByRole("button", { name: "Compare again" }).click();
    await expect.element(page.getByTestId("diff-result")).toBeVisible();
    expect(starts).toBe(3);
  });

  it("shows a failed job's fixed error as given", async () => {
    worker.use(
      ...answers([() => ({ ...pending, status: "FAILED", error: "The comparison failed." })]),
      handle(op.requestSchemaDiffApiV1SchemaDiffPost, () => pending)
    );
    await render(Fixture, props);
    await chooseTarget();
    await page.getByTestId("compare-run").click();
    await expect
      .element(page.getByTestId("compare-failed"))
      .toHaveTextContent("The comparison failed.");
  });

  it("disables saving for a viewer with the reason, and for empty SQL", async () => {
    worker.use(
      ...answers([() => completed({ ...result, changes: [], sql: "" })]),
      handle(op.requestSchemaDiffApiV1SchemaDiffPost, () => pending)
    );
    await render(Fixture, { ...props, role: "viewer" });
    await chooseTarget();
    await page.getByTestId("compare-run").click();
    await expect
      .element(page.getByTestId("diff-same"))
      .toHaveTextContent("This connection already matches Replica.");
    await expect.element(page.getByTestId("save-diff")).not.toBeInTheDocument();
  });
});

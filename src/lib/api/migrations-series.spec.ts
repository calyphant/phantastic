import { describe, expect, it } from "vitest";
import {
  activateSeries,
  applyRun,
  archiveSeries,
  cancelRun,
  compareSeries,
  createApiClient,
  createEnvironment,
  createPromotionRun,
  createSeries,
  deleteEnvironment,
  deleteSeries,
  driftCheck,
  getBundle,
  getMergeConflicts,
  getPromotionRun,
  getSeries,
  getSeriesTree,
  importRun,
  listEnvironments,
  mergeSeries,
  rebaseSeries,
  restoreSeries,
  simulateSeries,
  updateEnvironment,
  updateSeries,
  type Client,
} from "#lib/api/index.ts";
import { zActivateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdActivatePostQuery } from "#lib/api/generated/zod.gen.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { handle, op } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";

// Phase 6 task 7: the series and promotion wrappers send their generated shapes. Activation is the
// one route with its idempotency key in the query (D15); promotion apply sends `async_apply` in
// the body (D13).

const client = createApiClient({ baseUrl: "http://api.test" });
const SERIES = "5e000000-0000-4000-8000-000000000002";
const TARGET = "5e000000-0000-4000-8000-000000000001";
const RUN = "9a000000-0000-4000-8000-000000000001";
const KEY = "11111111-2222-4333-8444-555555555555";

type Seen = { body: unknown; query: string; params: Record<string, unknown> };

function capture(operation: Parameters<typeof handle>[0]) {
  const seen: Seen = { body: undefined, query: "", params: {} };
  server.use(
    handle(operation, async ({ request, params }) => {
      seen.query = new URL(request.url).search;
      seen.params = params;
      const text = await request.text();
      seen.body = text ? JSON.parse(text) : undefined;
      return {} as never;
    })
  );
  return seen;
}

describe("series wrappers", () => {
  it("reads the tree once with limit 500", async () => {
    const seen = capture(op.getMigrationSeriesTreeApiV1MigrationsConnectionIdSeriesTreeGet);
    await getSeriesTree(client, CONNECTION_ID);
    expect(seen.query).toBe("?limit=500&offset=0");
  });

  it("activates with the key in the query and no body", async () => {
    const seen = capture(
      op.activateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdActivatePost
    );
    await activateSeries(client, CONNECTION_ID, SERIES, KEY);
    expect(seen.query).toBe(`?idempotency_key=${KEY}`);
    expect(seen.body).toBeUndefined();
  });

  it("refuses a series key over 128 characters by the generated schema", () => {
    const parse = (key: string) =>
      zActivateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdActivatePostQuery.safeParse({
        idempotency_key: key,
      }).success;
    expect(parse(KEY)).toBe(true);
    expect(parse("k".repeat(129))).toBe(false);
  });

  it.each([
    [
      "createSeries",
      op.createMigrationSeriesApiV1MigrationsConnectionIdSeriesPost,
      (c: Client) => createSeries(c, CONNECTION_ID, { name: "billing", idempotency_key: KEY }),
      { name: "billing", idempotency_key: KEY },
    ],
    [
      "updateSeries",
      op.updateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdPatch,
      (c: Client) => updateSeries(c, CONNECTION_ID, SERIES, { retention_hold: true }),
      { retention_hold: true },
    ],
    [
      "archiveSeries",
      op.archiveMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdArchivePost,
      (c: Client) => archiveSeries(c, CONNECTION_ID, SERIES, KEY),
      { idempotency_key: KEY },
    ],
    [
      "restoreSeries",
      op.restoreMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdRestorePost,
      (c: Client) => restoreSeries(c, CONNECTION_ID, SERIES, KEY),
      { idempotency_key: KEY },
    ],
    [
      "simulateSeries",
      op.simulateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdSimulatePost,
      (c: Client) => simulateSeries(c, CONNECTION_ID, SERIES, { schema_name: "public" }),
      { schema_name: "public" },
    ],
    [
      "rebaseSeries",
      op.rebaseMigrationSeriesApiV1MigrationsConnectionIdSeriesSourceSeriesIdRebasePost,
      (c: Client) =>
        rebaseSeries(c, CONNECTION_ID, SERIES, { target_series_id: TARGET, idempotency_key: KEY }),
      { target_series_id: TARGET, idempotency_key: KEY },
    ],
    [
      "mergeSeries",
      op.mergeMigrationSeriesApiV1MigrationsConnectionIdSeriesSourceSeriesIdMergePost,
      (c: Client) =>
        mergeSeries(c, CONNECTION_ID, SERIES, {
          target_series_id: TARGET,
          mode: "squash",
          squash_label: "Billing v2",
          idempotency_key: KEY,
        }),
      {
        target_series_id: TARGET,
        mode: "squash",
        squash_label: "Billing v2",
        idempotency_key: KEY,
      },
    ],
  ] as const)("%s sends its generated body", async (_name, operation, call, body) => {
    const seen = capture(operation);
    await call(client);
    expect(seen.body).toEqual(body);
  });

  it("reads one series, compares and lists merge conflicts by path", async () => {
    const one = capture(op.getMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdGet);
    await getSeries(client, CONNECTION_ID, SERIES);
    expect(one.params.series_id).toBe(SERIES);
    const compare = capture(
      op.compareMigrationSeriesApiV1MigrationsConnectionIdSeriesSourceSeriesIdCompareTargetSeriesIdGet
    );
    await compareSeries(client, CONNECTION_ID, SERIES, TARGET);
    expect(compare.params).toMatchObject({ source_series_id: SERIES, target_series_id: TARGET });
    const conflicts = capture(
      op.getSeriesMergeConflictsApiV1MigrationsConnectionIdSeriesSourceSeriesIdMergeConflictsTargetSeriesIdGet
    );
    await getMergeConflicts(client, CONNECTION_ID, SERIES, TARGET);
    expect(conflicts.params).toMatchObject({ source_series_id: SERIES, target_series_id: TARGET });
    const removed = capture(
      op.deleteMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdDelete
    );
    await deleteSeries(client, CONNECTION_ID, SERIES);
    expect(removed.params.series_id).toBe(SERIES);
  });
});

describe("promotion wrappers", () => {
  it("creates a run with the target connection and environment", async () => {
    const seen = capture(
      op.createPromotionRunApiV1MigrationsSourceConnectionIdSeriesSeriesIdPromotionRunsPost
    );
    await createPromotionRun(client, CONNECTION_ID, SERIES, {
      target_connection_id: "t-conn",
      target_environment_id: "env-1",
      source_schema: "public",
    });
    expect(seen.params).toMatchObject({ source_connection_id: CONNECTION_ID, series_id: SERIES });
    expect(seen.body).toEqual({
      target_connection_id: "t-conn",
      target_environment_id: "env-1",
      source_schema: "public",
    });
  });

  it("applies a run with async_apply in the body and the drift report's epoch and checksum", async () => {
    const seen = capture(op.applyPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdApplyPost);
    await applyRun(
      client,
      RUN,
      { schema: "public", epoch: 7, checksum: "sha256:abc" },
      { idempotencyKey: KEY, confirmToken: "tok" }
    );
    expect(seen.query).toBe("");
    expect(seen.body).toEqual({
      async_apply: true,
      target_schema: "public",
      current_target_schema_epoch: 7,
      current_target_schema_checksum: "sha256:abc",
      idempotency_key: KEY,
      confirmed: true,
      confirm_token: "tok",
    });
  });

  it.each([
    [
      "driftCheck",
      op.checkPromotionDriftApiV1MigrationsPromotionRunsPromotionRunIdDriftCheckPost,
      (c: Client) => driftCheck(c, RUN, { target_schema: "public" }),
      { target_schema: "public" },
    ],
    [
      "importRun",
      op.importPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdImportPost,
      (c: Client) => importRun(c, RUN, { target_schema: "public", target_environment_id: "env-1" }),
      { target_schema: "public", target_environment_id: "env-1" },
    ],
    [
      "createEnvironment",
      op.createPromotionEnvironmentApiV1MigrationsEnvironmentsPost,
      (c: Client) =>
        createEnvironment(c, { connection_id: CONNECTION_ID, name: "Staging", kind: "staging" }),
      { connection_id: CONNECTION_ID, name: "Staging", kind: "staging" },
    ],
    [
      "updateEnvironment",
      op.updatePromotionEnvironmentApiV1MigrationsEnvironmentsEnvironmentIdPatch,
      (c: Client) => updateEnvironment(c, "env-1", { name: "Prod" }),
      { name: "Prod" },
    ],
  ] as const)("%s sends its generated body", async (_name, operation, call, body) => {
    const seen = capture(operation);
    await call(client);
    expect(seen.body).toEqual(body);
  });

  it("reads, cancels and bundles a run, and lists and deletes environments", async () => {
    const read = capture(op.getPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdGet);
    await getPromotionRun(client, RUN);
    expect(read.params.promotion_run_id).toBe(RUN);
    const cancel = capture(
      op.cancelPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdCancelPost
    );
    await cancelRun(client, RUN);
    expect(cancel.params.promotion_run_id).toBe(RUN);
    const bundle = capture(
      op.getPromotionBundleApiV1MigrationsPromotionRunsPromotionRunIdBundleGet
    );
    await getBundle(client, RUN);
    expect(bundle.params.promotion_run_id).toBe(RUN);
    const list = capture(op.listPromotionEnvironmentsApiV1MigrationsEnvironmentsGet);
    await listEnvironments(client);
    expect(list.query).toBe("");
    const removed = capture(
      op.deletePromotionEnvironmentApiV1MigrationsEnvironmentsEnvironmentIdDelete
    );
    await deleteEnvironment(client, "env-1");
    expect(removed.params.environment_id).toBe("env-1");
  });
});

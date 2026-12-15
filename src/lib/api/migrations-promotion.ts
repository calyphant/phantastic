import type { Client } from "./client";
import {
  applyPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdApplyPost,
  cancelPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdCancelPost,
  checkPromotionDriftApiV1MigrationsPromotionRunsPromotionRunIdDriftCheckPost,
  createPromotionEnvironmentApiV1MigrationsEnvironmentsPost,
  createPromotionRunApiV1MigrationsSourceConnectionIdSeriesSeriesIdPromotionRunsPost,
  deletePromotionEnvironmentApiV1MigrationsEnvironmentsEnvironmentIdDelete,
  getPromotionBundleApiV1MigrationsPromotionRunsPromotionRunIdBundleGet,
  getPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdGet,
  importPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdImportPost,
  listPromotionEnvironmentsApiV1MigrationsEnvironmentsGet,
  updatePromotionEnvironmentApiV1MigrationsEnvironmentsEnvironmentIdPatch,
} from "./generated/sdk.gen";
import type {
  CreatePromotionRunRequest,
  MigrationEnvironmentCreateRequest,
  MigrationEnvironmentListResponse,
  MigrationEnvironmentResponse,
  MigrationEnvironmentUpdateRequest,
  PromotionBundleResponse,
  PromotionDriftCheckRequest,
  PromotionDriftReport,
  PromotionImportRequest,
  PromotionRunResponse,
} from "./generated/types.gen";
import { gatesOf, raw, type GateInput } from "./migration-gates";

export type {
  MigrationEnvironmentListResponse,
  MigrationEnvironmentResponse,
  PromotionDriftReport,
  PromotionRunResponse,
};

// Environments and promotion runs (src/docs/api/migrations.md, "Promotion"), Phase 6 task 7.

/** `GET /migrations/environments`, in the order returned (promotion order, then name; D28). */
export async function listEnvironments(
  client: Client,
  signal?: AbortSignal
): Promise<MigrationEnvironmentListResponse> {
  const { data } = await listPromotionEnvironmentsApiV1MigrationsEnvironmentsGet({
    client,
    throwOnError: true,
    signal,
  });
  return data;
}

/** `POST /migrations/environments` (admin). */
export async function createEnvironment(
  client: Client,
  body: MigrationEnvironmentCreateRequest,
  signal?: AbortSignal
): Promise<MigrationEnvironmentResponse> {
  const { data } = await createPromotionEnvironmentApiV1MigrationsEnvironmentsPost({
    client,
    throwOnError: true,
    body,
    signal,
  });
  return data;
}

/** `PATCH /migrations/environments/{id}` (admin). */
export async function updateEnvironment(
  client: Client,
  environmentId: string,
  body: MigrationEnvironmentUpdateRequest,
  signal?: AbortSignal
): Promise<MigrationEnvironmentResponse> {
  const { data } = await updatePromotionEnvironmentApiV1MigrationsEnvironmentsEnvironmentIdPatch({
    client,
    throwOnError: true,
    path: { environment_id: environmentId },
    body,
    signal,
  });
  return data;
}

/** `DELETE /migrations/environments/{id}` (admin): immediate and hard (D28). */
export async function deleteEnvironment(
  client: Client,
  environmentId: string,
  signal?: AbortSignal
): Promise<void> {
  await deletePromotionEnvironmentApiV1MigrationsEnvironmentsEnvironmentIdDelete({
    client,
    throwOnError: true,
    path: { environment_id: environmentId },
    signal,
  });
}

/** `POST /migrations/{source}/series/{series_id}/promotion-runs` (admin; D27). */
export async function createPromotionRun(
  client: Client,
  sourceConnectionId: string,
  seriesId: string,
  body: CreatePromotionRunRequest,
  signal?: AbortSignal
): Promise<PromotionRunResponse> {
  const { data } =
    await createPromotionRunApiV1MigrationsSourceConnectionIdSeriesSeriesIdPromotionRunsPost({
      client,
      throwOnError: true,
      path: { source_connection_id: sourceConnectionId, series_id: seriesId },
      body,
      signal,
    });
  return data;
}

const run = (runId: string) => ({ promotion_run_id: runId });

/** `GET /migrations/promotion-runs/{id}`: the wizard's step comes from here (D27). */
export async function getPromotionRun(
  client: Client,
  runId: string,
  signal?: AbortSignal
): Promise<PromotionRunResponse> {
  const { data } = await getPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdGet({
    client,
    throwOnError: true,
    path: run(runId),
    signal,
  });
  return data;
}

/** `POST .../drift-check`: its own answer updates the run (D27). */
export async function driftCheck(
  client: Client,
  runId: string,
  body: PromotionDriftCheckRequest,
  signal?: AbortSignal
): Promise<PromotionRunResponse> {
  const { data } =
    await checkPromotionDriftApiV1MigrationsPromotionRunsPromotionRunIdDriftCheckPost({
      client,
      throwOnError: true,
      path: run(runId),
      body,
      signal,
    });
  return data;
}

/** `POST .../import`: the run's environment unchanged, or the one chosen for a run without (D27). */
export async function importRun(
  client: Client,
  runId: string,
  body: PromotionImportRequest,
  signal?: AbortSignal
): Promise<PromotionRunResponse> {
  const { data } = await importPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdImportPost({
    client,
    throwOnError: true,
    path: run(runId),
    body,
    signal,
  });
  return data;
}

/** The target's state from the drift report, which apply must name (D27). */
export interface PromotionTarget {
  schema: string;
  epoch: number | null;
  checksum: string | null;
}

/** `POST .../apply` with `async_apply: true` in the body (D13), read by `applyAnswer`. */
export async function applyRun(
  client: Client,
  runId: string,
  target: PromotionTarget,
  input: GateInput,
  signal?: AbortSignal
) {
  return raw(
    await applyPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdApplyPost({
      client,
      throwOnError: false,
      path: run(runId),
      body: {
        async_apply: true,
        target_schema: target.schema,
        current_target_schema_epoch: target.epoch,
        current_target_schema_checksum: target.checksum,
        ...gatesOf(input),
      },
      signal,
    })
  );
}

/** `POST .../cancel`. */
export async function cancelRun(
  client: Client,
  runId: string,
  signal?: AbortSignal
): Promise<PromotionRunResponse> {
  const { data } = await cancelPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdCancelPost({
    client,
    throwOnError: true,
    path: run(runId),
    signal,
  });
  return data;
}

/** `GET .../bundle`: the checksum and expiry shown before import. */
export async function getBundle(
  client: Client,
  runId: string,
  signal?: AbortSignal
): Promise<PromotionBundleResponse> {
  const { data } = await getPromotionBundleApiV1MigrationsPromotionRunsPromotionRunIdBundleGet({
    client,
    throwOnError: true,
    path: run(runId),
    signal,
  });
  return data;
}

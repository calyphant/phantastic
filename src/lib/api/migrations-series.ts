import type { Client } from "./client";
import {
  activateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdActivatePost,
  archiveMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdArchivePost,
  compareMigrationSeriesApiV1MigrationsConnectionIdSeriesSourceSeriesIdCompareTargetSeriesIdGet,
  createMigrationSeriesApiV1MigrationsConnectionIdSeriesPost,
  deleteMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdDelete,
  getMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdGet,
  getMigrationSeriesTreeApiV1MigrationsConnectionIdSeriesTreeGet,
  getSeriesMergeConflictsApiV1MigrationsConnectionIdSeriesSourceSeriesIdMergeConflictsTargetSeriesIdGet,
  mergeMigrationSeriesApiV1MigrationsConnectionIdSeriesSourceSeriesIdMergePost,
  rebaseMigrationSeriesApiV1MigrationsConnectionIdSeriesSourceSeriesIdRebasePost,
  restoreMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdRestorePost,
  simulateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdSimulatePost,
  updateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdPatch,
} from "./generated/sdk.gen";
import type {
  CreateMigrationSeriesRequest,
  DeleteMigrationSeriesResponse,
  MergeConflictItem,
  MergeConflictResolution,
  MergeConflictsResponse,
  MergeMigrationSeriesRequest,
  MigrationSeriesActivateResponse,
  MigrationSeriesCompareResponse,
  MigrationSeriesOperationResponse,
  MigrationSeriesResponse,
  MigrationSeriesTreeResponse,
  RebaseMigrationSeriesRequest,
  SeriesSimulationResponse,
  SimulateMigrationSeriesRequest,
  UpdateMigrationSeriesRequest,
} from "./generated/types.gen";

export type {
  MergeConflictItem,
  MergeConflictResolution,
  MergeConflictsResponse,
  MergeMigrationSeriesRequest,
  MigrationSeriesCompareResponse,
  MigrationSeriesOperationResponse,
  MigrationSeriesResponse,
  MigrationSeriesTreeResponse,
  RebaseMigrationSeriesRequest,
};

// The branch (series) routes (src/docs/api/migrations.md, "Series"), Phase 6 task 7. Series keys
// are 8 to 128 characters, shorter than the migration routes' 160; a UUID fits both (D15).

const at = (connectionId: string) => ({ connection_id: connectionId });
const one = (connectionId: string, seriesId: string) => ({
  connection_id: connectionId,
  series_id: seriesId,
});
const pair = (connectionId: string, sourceSeriesId: string) => ({
  connection_id: connectionId,
  source_series_id: sourceSeriesId,
});

/** The tree's page size: one read serves the switcher, the canvas and the list (D23). */
export const SERIES_TREE_LIMIT = 500;

/** `GET .../series/tree?limit=500`. The order is the server's. */
export async function getSeriesTree(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<MigrationSeriesTreeResponse> {
  const { data } = await getMigrationSeriesTreeApiV1MigrationsConnectionIdSeriesTreeGet({
    client,
    throwOnError: true,
    path: at(connectionId),
    query: { limit: SERIES_TREE_LIMIT, offset: 0 },
    signal,
  });
  return data;
}

/** `GET .../series/{series_id}`: a branch's panel. */
export async function getSeries(
  client: Client,
  connectionId: string,
  seriesId: string,
  signal?: AbortSignal
): Promise<MigrationSeriesResponse> {
  const { data } = await getMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdGet({
    client,
    throwOnError: true,
    path: one(connectionId, seriesId),
    signal,
  });
  return data;
}

/** `POST .../series`. */
export async function createSeries(
  client: Client,
  connectionId: string,
  body: CreateMigrationSeriesRequest,
  signal?: AbortSignal
): Promise<MigrationSeriesResponse> {
  const { data } = await createMigrationSeriesApiV1MigrationsConnectionIdSeriesPost({
    client,
    throwOnError: true,
    path: at(connectionId),
    body,
    signal,
  });
  return data;
}

/** `PATCH .../series/{series_id}`: rename, description, retention hold. */
export async function updateSeries(
  client: Client,
  connectionId: string,
  seriesId: string,
  body: UpdateMigrationSeriesRequest,
  signal?: AbortSignal
): Promise<MigrationSeriesResponse> {
  const { data } = await updateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdPatch({
    client,
    throwOnError: true,
    path: one(connectionId, seriesId),
    body,
    signal,
  });
  return data;
}

/** `DELETE .../series/{series_id}`: the server refuses the active branch and any with history. */
export async function deleteSeries(
  client: Client,
  connectionId: string,
  seriesId: string,
  signal?: AbortSignal
): Promise<DeleteMigrationSeriesResponse> {
  const { data } = await deleteMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdDelete({
    client,
    throwOnError: true,
    path: one(connectionId, seriesId),
    signal,
  });
  return data;
}

/** `POST .../series/{series_id}/activate?idempotency_key=`: the one route with its key in the query. */
export async function activateSeries(
  client: Client,
  connectionId: string,
  seriesId: string,
  idempotencyKey: string,
  signal?: AbortSignal
): Promise<MigrationSeriesActivateResponse> {
  const { data } =
    await activateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdActivatePost({
      client,
      throwOnError: true,
      path: one(connectionId, seriesId),
      query: { idempotency_key: idempotencyKey },
      signal,
    });
  return data;
}

/** `POST .../series/{series_id}/archive`. */
export async function archiveSeries(
  client: Client,
  connectionId: string,
  seriesId: string,
  idempotencyKey: string,
  signal?: AbortSignal
): Promise<MigrationSeriesResponse> {
  const { data } = await archiveMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdArchivePost(
    {
      client,
      throwOnError: true,
      path: one(connectionId, seriesId),
      body: { idempotency_key: idempotencyKey },
      signal,
    }
  );
  return data;
}

/** `POST .../series/{series_id}/restore`. */
export async function restoreSeries(
  client: Client,
  connectionId: string,
  seriesId: string,
  idempotencyKey: string,
  signal?: AbortSignal
): Promise<MigrationSeriesResponse> {
  const { data } = await restoreMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdRestorePost(
    {
      client,
      throwOnError: true,
      path: one(connectionId, seriesId),
      body: { idempotency_key: idempotencyKey },
      signal,
    }
  );
  return data;
}

/** `POST .../series/{series_id}/simulate`: read as `projection_confidence` allows (D26). */
export async function simulateSeries(
  client: Client,
  connectionId: string,
  seriesId: string,
  body: SimulateMigrationSeriesRequest,
  signal?: AbortSignal
): Promise<SeriesSimulationResponse> {
  const { data } =
    await simulateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdSimulatePost({
      client,
      throwOnError: true,
      path: one(connectionId, seriesId),
      body,
      signal,
    });
  return data;
}

/** `GET .../series/{source}/compare/{target}` (D25). */
export async function compareSeries(
  client: Client,
  connectionId: string,
  sourceSeriesId: string,
  targetSeriesId: string,
  signal?: AbortSignal
): Promise<MigrationSeriesCompareResponse> {
  const { data } =
    await compareMigrationSeriesApiV1MigrationsConnectionIdSeriesSourceSeriesIdCompareTargetSeriesIdGet(
      {
        client,
        throwOnError: true,
        path: { ...pair(connectionId, sourceSeriesId), target_series_id: targetSeriesId },
        signal,
      }
    );
  return data;
}

/** `GET .../series/{source}/merge-conflicts/{target}` (D25). */
export async function getMergeConflicts(
  client: Client,
  connectionId: string,
  sourceSeriesId: string,
  targetSeriesId: string,
  signal?: AbortSignal
): Promise<MergeConflictsResponse> {
  const { data } =
    await getSeriesMergeConflictsApiV1MigrationsConnectionIdSeriesSourceSeriesIdMergeConflictsTargetSeriesIdGet(
      {
        client,
        throwOnError: true,
        path: { ...pair(connectionId, sourceSeriesId), target_series_id: targetSeriesId },
        signal,
      }
    );
  return data;
}

/** `POST .../series/{source}/rebase` (D25). */
export async function rebaseSeries(
  client: Client,
  connectionId: string,
  sourceSeriesId: string,
  body: RebaseMigrationSeriesRequest,
  signal?: AbortSignal
): Promise<MigrationSeriesOperationResponse> {
  const { data } =
    await rebaseMigrationSeriesApiV1MigrationsConnectionIdSeriesSourceSeriesIdRebasePost({
      client,
      throwOnError: true,
      path: pair(connectionId, sourceSeriesId),
      body,
      signal,
    });
  return data;
}

/** `POST .../series/{source}/merge` (D25). */
export async function mergeSeries(
  client: Client,
  connectionId: string,
  sourceSeriesId: string,
  body: MergeMigrationSeriesRequest,
  signal?: AbortSignal
): Promise<MigrationSeriesOperationResponse> {
  const { data } =
    await mergeMigrationSeriesApiV1MigrationsConnectionIdSeriesSourceSeriesIdMergePost({
      client,
      throwOnError: true,
      path: pair(connectionId, sourceSeriesId),
      body,
      signal,
    });
  return data;
}

import type { Client } from "./client";
import {
  createDiffMigrationApiV1SchemaConnectionIdDiffMigrationPost,
  diffLiveAgainstCalyphApiV1SchemaConnectionIdDiffAgainstCalyphPost,
  diffLiveAgainstSqlApiV1SchemaConnectionIdDiffAgainstSqlPost,
  getDiffStatusApiV1SchemaDiffJobIdStatusGet,
  migrationHistoryDiffApiV1SchemaConnectionIdHistoryDiffPost,
  requestSchemaDiffApiV1SchemaDiffPost,
} from "./generated/sdk.gen";
import type {
  ChangeKind,
  DiffJobResponse,
  DiffMigrationResponse,
  DiffResult,
  HistoryDiffRequest,
  HistoryDiffResponse,
  SchemaChangeView,
} from "./generated/types.gen";

export type {
  ChangeKind,
  DiffJobResponse,
  DiffMigrationResponse,
  DiffResult,
  HistoryDiffResponse,
  SchemaChangeView,
};

// Compare (Phase 5 task 9, D28, D29; schema-intelligence.md). Every source runs as a job that
// answers `202` with a `DiffJobResponse`, read through `getDiffJob` until it settles. This
// connection is always the source, so a result's `sql` changes this connection to match the
// target. The synchronous `POST /schema/{id}/diff` is not used.

/** The largest backup file the server reads: 64 MiB (D28). */
export const MAX_BACKUP_BYTES = 64 * 1024 * 1024;

/** `POST /schema/diff`: this connection against another one. */
export async function startConnectionDiff(
  client: Client,
  connectionId: string,
  targetConnectionId: string,
  schemaName: string,
  signal?: AbortSignal
): Promise<DiffJobResponse> {
  const { data } = await requestSchemaDiffApiV1SchemaDiffPost({
    client,
    throwOnError: true,
    body: {
      source_connection_id: connectionId,
      target_connection_id: targetConnectionId,
      schema_name: schemaName,
    },
    signal,
  });
  return data;
}

/** `POST /schema/{id}/diff-against-sql`: this connection against pasted SQL. */
export async function diffAgainstSql(
  client: Client,
  connectionId: string,
  body: { schema_name: string; schema_sql: string; live_label?: string; sql_label?: string },
  signal?: AbortSignal
): Promise<DiffJobResponse> {
  const { data } = await diffLiveAgainstSqlApiV1SchemaConnectionIdDiffAgainstSqlPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

/** `POST /schema/{id}/diff-against-calyph`: this connection against a `.gz` backup, as multipart. */
export async function diffAgainstBackup(
  client: Client,
  connectionId: string,
  body: { schema_name: string; backup_file: File; live_label?: string; calyph_label?: string },
  signal?: AbortSignal
): Promise<DiffJobResponse> {
  const { data } = await diffLiveAgainstCalyphApiV1SchemaConnectionIdDiffAgainstCalyphPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

/** `GET /schema/diff/{job}/status`: one job's state and, once completed, its result. */
export async function getDiffJob(
  client: Client,
  jobId: string,
  signal?: AbortSignal
): Promise<DiffJobResponse> {
  const { data } = await getDiffStatusApiV1SchemaDiffJobIdStatusGet({
    client,
    throwOnError: true,
    path: { job_id: jobId },
    signal,
  });
  return data;
}

/** `POST /schema/{id}/diff-migration`: no diff route returns a down script, so `down_sql` is null (D29). */
export async function saveDiffAsMigration(
  client: Client,
  connectionId: string,
  body: { label: string; up_sql: string },
  signal?: AbortSignal
): Promise<DiffMigrationResponse> {
  const { data } = await createDiffMigrationApiV1SchemaConnectionIdDiffMigrationPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body: { ...body, down_sql: null },
    signal,
  });
  return data;
}

/** "Compare schema at these points" on the timeline (Phase 6 task 63): two migration versions. */
export type HistoryDiff = Pick<HistoryDiffRequest, "from_version" | "to_version" | "semantic">;

/**
 * `POST /schema/{id}/history-diff`: the schema between two points of the migration history.
 * Structural unless `semantic` is set. A `429` keeps its `Retry-After` on the `ApiError`.
 */
export async function historyDiff(
  client: Client,
  connectionId: string,
  body: HistoryDiff,
  signal?: AbortSignal
): Promise<HistoryDiffResponse> {
  const { data } = await migrationHistoryDiffApiV1SchemaConnectionIdHistoryDiffPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body: { from_version: body.from_version, to_version: body.to_version, semantic: body.semantic },
    signal,
  });
  return data;
}

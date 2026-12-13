import type { Client } from "./client";
import {
  adoptLiveDriftApiV1MigrationsConnectionIdDriftAdoptPost,
  applyAllPendingApiV1MigrationsConnectionIdApplyAllPost,
  applyCompensatingRewindApiV1MigrationsConnectionIdRewindApplyPost,
  applyMigrationApiV1MigrationsConnectionIdMigrationIdApplyPost,
  cancelMigrationApprovalRequestApiV1MigrationsConnectionIdMigrationIdApprovalCancelPost,
  cancelMigrationNotificationApiV1MigrationsConnectionIdNotificationsNotificationIdCancelPost,
  createMigrationApiV1MigrationsConnectionIdPost,
  createMigrationApplyWindowApiV1MigrationsConnectionIdApplyWindowsPost,
  createMigrationApprovalCommentApiV1MigrationsConnectionIdMigrationIdApprovalCommentsPost,
  createMigrationApprovalRequestApiV1MigrationsConnectionIdMigrationIdApprovalRequestsPost,
  createMigrationApprovalReviewApiV1MigrationsConnectionIdMigrationIdApprovalReviewsPost,
  deadLetterMigrationNotificationApiV1MigrationsConnectionIdNotificationsNotificationIdDeadLetterPost,
  deleteMigrationApiV1MigrationsConnectionIdMigrationIdDelete,
  deleteMigrationApplyWindowApiV1MigrationsConnectionIdApplyWindowsWindowIdDelete,
  explainMigrationConflictsApiV1MigrationsConnectionIdMigrationIdExplainConflictsPost,
  exportMigrationApiV1MigrationsConnectionIdMigrationIdExportGet,
  getApplyStatusApiV1MigrationsConnectionIdApplyStatusGet,
  getMigrationApiV1MigrationsConnectionIdMigrationIdGet,
  getMigrationApprovalStatusApiV1MigrationsConnectionIdMigrationIdApprovalStatusGet,
  getMigrationConflictDiffApiV1MigrationsConnectionIdMigrationIdConflictDiffGet,
  getMigrationGovernancePolicyApiV1MigrationsConnectionIdGovernancePolicyGet,
  getMigrationRolloutDiagnosticsApiV1MigrationsConnectionIdAdminDiagnosticsGet,
  getPendingConflictsApiV1MigrationsConnectionIdConflictsGet,
  listMigrationApplyWindowsApiV1MigrationsConnectionIdApplyWindowsGet,
  listMigrationApprovalCommentsApiV1MigrationsConnectionIdMigrationIdApprovalCommentsGet,
  listMigrationApprovalRequestsApiV1MigrationsConnectionIdApprovalRequestsGet,
  listMigrationForceAuditsApiV1MigrationsConnectionIdForceAuditsGet,
  listMigrationGovernanceEventsApiV1MigrationsConnectionIdEventsGet,
  listMigrationNotificationsApiV1MigrationsConnectionIdNotificationsGet,
  listMigrationsApiV1MigrationsConnectionIdGet,
  planCompensatingRewindApiV1MigrationsConnectionIdRewindPlanPost,
  putMigrationGovernancePolicyApiV1MigrationsConnectionIdGovernancePolicyPut,
  resolveConflictApiV1MigrationsConnectionIdMigrationIdResolvePost,
  retryMigrationNotificationApiV1MigrationsConnectionIdNotificationsNotificationIdRetryPost,
  rollbackMigrationApiV1MigrationsConnectionIdMigrationIdRollbackPost,
  rollbackToMigrationApiV1MigrationsConnectionIdRollbackToTargetMigrationIdPost,
  simulateRewindPlanApiV1MigrationsConnectionIdRewindPlanSimulatePost,
  simulateRollbackToApiV1MigrationsConnectionIdRollbackToTargetMigrationIdSimulatePost,
  splitMigrationApiV1MigrationsConnectionIdMigrationIdSplitPost,
  suggestRenameResolutionApiV1MigrationsConnectionIdMigrationIdSuggestRenameResolutionPost,
  updateForceAuditRetentionApiV1MigrationsConnectionIdForceAuditsAuditIdRetentionPatch,
  updateMigrationApplyWindowApiV1MigrationsConnectionIdApplyWindowsWindowIdPatch,
  updateMigrationEventRetentionApiV1MigrationsConnectionIdEventsEventIdRetentionPatch,
  validateMigrationApiV1MigrationsConnectionIdValidatePost,
  verifyMigrationGovernanceEventsApiV1MigrationsConnectionIdEventsVerifyGet,
} from "./generated/sdk.gen";
import type {
  AdoptDriftRequest,
  AdoptDriftResponse,
  ApplyStatusResponse,
  ApplyWindowCreateRequest,
  ApplyWindowDeleteResponse,
  ApplyWindowListResponse,
  ApplyWindowResponse,
  ApplyWindowUpdateRequest,
  ApprovalCommentCreateRequest,
  ApprovalCommentListResponse,
  ApprovalCommentResponse,
  ApprovalRequestCancelRequest,
  ApprovalRequestCreateRequest,
  ApprovalRequestListResponse,
  ApprovalRequestResponse,
  ApprovalReviewCreateRequest,
  ApprovalStatusResponse,
  ConflictDiffResponse,
  CreateMigrationRequest,
  EventChainVerification,
  ExplainConflictsResponse,
  ForceApplyAuditListResponse,
  GovernancePolicyReadResponse,
  GovernancePolicyResponse,
  GovernancePolicyUpdateRequest,
  GovernanceRetentionUpdateRequest,
  GovernanceRetentionUpdateResponse,
  ListMigrationApplyWindowsApiV1MigrationsConnectionIdApplyWindowsGetData,
  ListMigrationApprovalCommentsApiV1MigrationsConnectionIdMigrationIdApprovalCommentsGetData,
  ListMigrationApprovalRequestsApiV1MigrationsConnectionIdApprovalRequestsGetData,
  ListMigrationForceAuditsApiV1MigrationsConnectionIdForceAuditsGetData,
  ListMigrationGovernanceEventsApiV1MigrationsConnectionIdEventsGetData,
  ListMigrationNotificationsApiV1MigrationsConnectionIdNotificationsGetData,
  MigrationEventListResponse,
  MigrationExportResponse,
  MigrationResponse,
  MigrationRolloutDiagnosticsResponse,
  NotificationOutboxCancelRequest,
  NotificationOutboxDeadLetterRequest,
  NotificationOutboxListResponse,
  NotificationOutboxRetryRequest,
  PendingConflictsResponse,
  RenameResolutionSuggestionResponse,
  ResolveConflictRequest,
  RewindPlanResponse,
  RollbackSimulationResponse,
  SplitMigrationRequest,
  SplitMigrationResponse,
  ValidateMigrationRequest,
  ValidateMigrationResponse,
} from "./generated/types.gen";
import { gatesOf as gates, raw, type GateInput } from "./migration-gates";

export type { GovernancePolicyReadResponse, MigrationResponse };
export type {
  AdoptDriftResponse,
  ApplyBlockedNextActionView,
  ApplyLeaseStateView,
  ApplyStatusResponse,
  ApprovalCommentListResponse,
  ApprovalCommentResponse,
  ApprovalRequestListResponse,
  ApprovalRequestResponse,
  ApprovalReviewDecision,
  ApprovalStatusResponse,
  ConfirmationChallengeWarning,
  ConflictDiffResponse,
  ExplainConflictsResponse,
  MigrationApplyBlockedDetail,
  MigrationApplyQueuedResponse,
  MigrationBatchApplyQueuedResponse,
  MigrationErrorResponse,
  MigrationEventListResponse,
  MigrationGovernanceErrorCode,
  NotificationOutboxListResponse,
  NotificationOutboxStatus,
  PendingConflict,
  PendingConflictsResponse,
  RecordConflictSummaryView,
  ResolveConflictRequest,
  RewindPlanResponse,
  RollbackSimulationResponse,
  RollbackToNotAllowedDetail,
  SchemaChangeResult,
  SplitMigrationResponse,
} from "./generated/types.gen";
export type { GateInput, RawAnswer } from "./migration-gates";

// The migrations routes (src/docs/api/migrations.md), one wrapper per route the console calls
// (Phase 6 tasks 4 to 6). Each takes a workspace-scoped client and a signal; none decides risk,
// builds SQL, sorts or retries (C1). The apply and revert writes return the answer as sent, success
// or refusal, so `applyAnswer` can narrow every documented body in one place (D10).

const at = (connectionId: string) => ({ connection_id: connectionId });
const row = (connectionId: string, migrationId: string) => ({
  connection_id: connectionId,
  migration_id: migrationId,
});

// --- Reads (task 4) ----------------------------------------------------------------------------

/**
 * `GET /migrations/{id}/governance-policy?include_effective=true`. With no `environment_id` the
 * connection's policy, else the workspace's, is the one returned; the environments page passes
 * one to read that environment's policy (D28).
 */
export async function getGovernancePolicy(
  client: Client,
  connectionId: string,
  signal?: AbortSignal,
  environmentId?: string
): Promise<GovernancePolicyReadResponse> {
  const { data } = await getMigrationGovernancePolicyApiV1MigrationsConnectionIdGovernancePolicyGet(
    {
      client,
      throwOnError: true,
      path: at(connectionId),
      query: environmentId
        ? { include_effective: true, environment_id: environmentId }
        : { include_effective: true },
      signal,
    }
  );
  return data;
}

/** One page of the timeline in the server's order (D4). */
export interface MigrationPage {
  limit: number;
  offset: number;
  /** A server filter: the server pages after it, so it is part of the key (D4). */
  tableName?: string | null;
}

/**
 * `GET /migrations/{id}`. `applied` is never sent: the status filter covers it locally (D4), so
 * every page holds every status and the order is the server's.
 */
export async function listMigrations(
  client: Client,
  connectionId: string,
  page: MigrationPage,
  signal?: AbortSignal
): Promise<MigrationResponse[]> {
  const { data } = await listMigrationsApiV1MigrationsConnectionIdGet({
    client,
    throwOnError: true,
    path: at(connectionId),
    query: {
      limit: page.limit,
      offset: page.offset,
      ...(page.tableName ? { table_name: page.tableName } : {}),
    },
    signal,
  });
  return data;
}

/**
 * Pending migrations only, for the rebase and squash target pickers (D16), which need the rows of
 * one series that have not been applied; the one place `applied` is sent.
 */
export async function listPendingMigrations(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<MigrationResponse[]> {
  const { data } = await listMigrationsApiV1MigrationsConnectionIdGet({
    client,
    throwOnError: true,
    path: at(connectionId),
    query: { applied: false, limit: 500, offset: 0 },
    signal,
  });
  return data;
}

/** `GET /migrations/{id}/{migration_id}`: one row, with `statements` (D17). */
export async function getMigration(
  client: Client,
  connectionId: string,
  migrationId: string,
  signal?: AbortSignal
): Promise<MigrationResponse> {
  const { data } = await getMigrationApiV1MigrationsConnectionIdMigrationIdGet({
    client,
    throwOnError: true,
    path: row(connectionId, migrationId),
    signal,
  });
  return data;
}

/** `GET /migrations/{id}/apply-status`: whether the connection's apply lease is held (D8). */
export async function getApplyStatus(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<ApplyStatusResponse> {
  const { data } = await getApplyStatusApiV1MigrationsConnectionIdApplyStatusGet({
    client,
    throwOnError: true,
    path: at(connectionId),
    signal,
  });
  return data;
}

/** `GET /migrations/{id}/conflicts`: the timeline's conflict banner (D16). */
export async function getPendingConflicts(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<PendingConflictsResponse> {
  const { data } = await getPendingConflictsApiV1MigrationsConnectionIdConflictsGet({
    client,
    throwOnError: true,
    path: at(connectionId),
    signal,
  });
  return data;
}

/** `GET .../{migration_id}/conflict-diff?schema_name=`: one schema's conflict report (D16). */
export async function getConflictDiff(
  client: Client,
  connectionId: string,
  migrationId: string,
  schemaName: string,
  signal?: AbortSignal
): Promise<ConflictDiffResponse> {
  const { data } =
    await getMigrationConflictDiffApiV1MigrationsConnectionIdMigrationIdConflictDiffGet({
      client,
      throwOnError: true,
      path: row(connectionId, migrationId),
      query: { schema_name: schemaName },
      signal,
    });
  return data;
}

/** `GET .../{migration_id}/export`: a file's name and content, downloaded by the page. */
export async function exportMigration(
  client: Client,
  connectionId: string,
  migrationId: string,
  signal?: AbortSignal
): Promise<MigrationExportResponse> {
  const { data } = await exportMigrationApiV1MigrationsConnectionIdMigrationIdExportGet({
    client,
    throwOnError: true,
    path: row(connectionId, migrationId),
    signal,
  });
  return data;
}

/** `GET .../{migration_id}/approval-status`. */
export async function getApprovalStatus(
  client: Client,
  connectionId: string,
  migrationId: string,
  signal?: AbortSignal
): Promise<ApprovalStatusResponse> {
  const { data } =
    await getMigrationApprovalStatusApiV1MigrationsConnectionIdMigrationIdApprovalStatusGet({
      client,
      throwOnError: true,
      path: row(connectionId, migrationId),
      signal,
    });
  return data;
}

export type ApprovalRequestFilters = NonNullable<
  ListMigrationApprovalRequestsApiV1MigrationsConnectionIdApprovalRequestsGetData["query"]
>;

/** `GET /migrations/{id}/approval-requests`, paged by `limit` and `offset`, in the server's order. */
export async function listApprovalRequests(
  client: Client,
  connectionId: string,
  filters: ApprovalRequestFilters,
  signal?: AbortSignal
): Promise<ApprovalRequestListResponse> {
  const { data } =
    await listMigrationApprovalRequestsApiV1MigrationsConnectionIdApprovalRequestsGet({
      client,
      throwOnError: true,
      path: at(connectionId),
      query: filters,
      signal,
    });
  return data;
}

export type ApprovalCommentFilters = NonNullable<
  ListMigrationApprovalCommentsApiV1MigrationsConnectionIdMigrationIdApprovalCommentsGetData["query"]
>;

/** `GET .../{migration_id}/approval-comments`. */
export async function listApprovalComments(
  client: Client,
  connectionId: string,
  migrationId: string,
  filters: ApprovalCommentFilters,
  signal?: AbortSignal
): Promise<ApprovalCommentListResponse> {
  const { data } =
    await listMigrationApprovalCommentsApiV1MigrationsConnectionIdMigrationIdApprovalCommentsGet({
      client,
      throwOnError: true,
      path: row(connectionId, migrationId),
      query: filters,
      signal,
    });
  return data;
}

export type ApplyWindowFilters = NonNullable<
  ListMigrationApplyWindowsApiV1MigrationsConnectionIdApplyWindowsGetData["query"]
>;

/** `GET /migrations/{id}/apply-windows`, as returned (D21). */
export async function listApplyWindows(
  client: Client,
  connectionId: string,
  filters: ApplyWindowFilters,
  signal?: AbortSignal
): Promise<ApplyWindowListResponse> {
  const { data } = await listMigrationApplyWindowsApiV1MigrationsConnectionIdApplyWindowsGet({
    client,
    throwOnError: true,
    path: at(connectionId),
    query: filters,
    signal,
  });
  return data;
}

export type ForceAuditFilters = NonNullable<
  ListMigrationForceAuditsApiV1MigrationsConnectionIdForceAuditsGetData["query"]
>;

/** `GET /migrations/{id}/force-audits` (admin). */
export async function listForceAudits(
  client: Client,
  connectionId: string,
  filters: ForceAuditFilters,
  signal?: AbortSignal
): Promise<ForceApplyAuditListResponse> {
  const { data } = await listMigrationForceAuditsApiV1MigrationsConnectionIdForceAuditsGet({
    client,
    throwOnError: true,
    path: at(connectionId),
    query: filters,
    signal,
  });
  return data;
}

export type EventFilters = NonNullable<
  ListMigrationGovernanceEventsApiV1MigrationsConnectionIdEventsGetData["query"]
>;

/** `GET /migrations/{id}/events`: a union on `event_type` (D30). */
export async function listEvents(
  client: Client,
  connectionId: string,
  filters: EventFilters,
  signal?: AbortSignal
): Promise<MigrationEventListResponse> {
  const { data } = await listMigrationGovernanceEventsApiV1MigrationsConnectionIdEventsGet({
    client,
    throwOnError: true,
    path: at(connectionId),
    query: filters,
    signal,
  });
  return data;
}

/** `GET /migrations/{id}/events/verify` (admin): the event chain's hash check. */
export async function verifyEvents(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<EventChainVerification> {
  const { data } = await verifyMigrationGovernanceEventsApiV1MigrationsConnectionIdEventsVerifyGet({
    client,
    throwOnError: true,
    path: at(connectionId),
    signal,
  });
  return data;
}

export type DeliveryFilters = NonNullable<
  ListMigrationNotificationsApiV1MigrationsConnectionIdNotificationsGetData["query"]
>;

/** `GET /migrations/{id}/notifications` (admin): the delivery outbox, not the bell (D30). */
export async function listDeliveries(
  client: Client,
  connectionId: string,
  filters: DeliveryFilters,
  signal?: AbortSignal
): Promise<NotificationOutboxListResponse> {
  const { data } = await listMigrationNotificationsApiV1MigrationsConnectionIdNotificationsGet({
    client,
    throwOnError: true,
    path: at(connectionId),
    query: filters,
    signal,
  });
  return data;
}

/** `GET /migrations/{id}/admin/diagnostics` (admin). */
export async function getDiagnostics(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<MigrationRolloutDiagnosticsResponse> {
  const { data } =
    await getMigrationRolloutDiagnosticsApiV1MigrationsConnectionIdAdminDiagnosticsGet({
      client,
      throwOnError: true,
      path: at(connectionId),
      signal,
    });
  return data;
}

// --- Writes (task 5) ---------------------------------------------------------------------------

/** `POST /migrations/{id}/validate`: a dry run on the live database (D18). */
export async function validateMigration(
  client: Client,
  connectionId: string,
  body: ValidateMigrationRequest,
  signal?: AbortSignal
): Promise<ValidateMigrationResponse> {
  const { data } = await validateMigrationApiV1MigrationsConnectionIdValidatePost({
    client,
    throwOnError: true,
    path: at(connectionId),
    body,
    signal,
  });
  return data;
}

/**
 * The create body as the console sends it: the server's validation and conflict check always run,
 * so neither skip flag can be given (D18).
 */
export type NewMigration = Omit<CreateMigrationRequest, "skip_validation" | "skip_conflict_check">;

/** `POST /migrations/{id}`. */
export async function createMigration(
  client: Client,
  connectionId: string,
  body: NewMigration,
  signal?: AbortSignal
): Promise<MigrationResponse> {
  // Rebuilt field by field so an untyped caller's skip flag is never sent either.
  const sent: CreateMigrationRequest = {
    label: body.label,
    up_sql: body.up_sql,
    down_sql: body.down_sql ?? null,
    ...(body.generated_by === undefined ? {} : { generated_by: body.generated_by }),
  };
  const { data } = await createMigrationApiV1MigrationsConnectionIdPost({
    client,
    throwOnError: true,
    path: at(connectionId),
    body: sent,
    signal,
  });
  return data;
}

/** `DELETE /migrations/{id}/{migration_id}`: `204`, or a `400` naming why not (D6). */
export async function deleteMigration(
  client: Client,
  connectionId: string,
  migrationId: string,
  signal?: AbortSignal
): Promise<void> {
  await deleteMigrationApiV1MigrationsConnectionIdMigrationIdDelete({
    client,
    throwOnError: true,
    path: row(connectionId, migrationId),
    signal,
  });
}

/** `POST .../{migration_id}/split`: groups of the detail's statement indexes (D17). */
export async function splitMigration(
  client: Client,
  connectionId: string,
  migrationId: string,
  body: SplitMigrationRequest,
  signal?: AbortSignal
): Promise<SplitMigrationResponse> {
  const { data } = await splitMigrationApiV1MigrationsConnectionIdMigrationIdSplitPost({
    client,
    throwOnError: true,
    path: row(connectionId, migrationId),
    body,
    signal,
  });
  return data;
}

/** `POST .../{migration_id}/resolve` (D16). */
export async function resolveConflict(
  client: Client,
  connectionId: string,
  migrationId: string,
  body: ResolveConflictRequest,
  signal?: AbortSignal
) {
  const { data } = await resolveConflictApiV1MigrationsConnectionIdMigrationIdResolvePost({
    client,
    throwOnError: true,
    path: row(connectionId, migrationId),
    body,
    signal,
  });
  return data;
}

/** `POST .../{migration_id}/explain-conflicts`: advisory, changes nothing (D16). */
export async function explainConflicts(
  client: Client,
  connectionId: string,
  migrationId: string,
  signal?: AbortSignal
): Promise<ExplainConflictsResponse> {
  const { data } =
    await explainMigrationConflictsApiV1MigrationsConnectionIdMigrationIdExplainConflictsPost({
      client,
      throwOnError: true,
      path: row(connectionId, migrationId),
      body: {},
      signal,
    });
  return data;
}

/** `POST .../{migration_id}/suggest-rename-resolution`. */
export async function suggestRenameResolution(
  client: Client,
  connectionId: string,
  migrationId: string,
  signal?: AbortSignal
): Promise<RenameResolutionSuggestionResponse> {
  const { data } =
    await suggestRenameResolutionApiV1MigrationsConnectionIdMigrationIdSuggestRenameResolutionPost({
      client,
      throwOnError: true,
      path: row(connectionId, migrationId),
      signal,
    });
  return data;
}

/** `POST .../{migration_id}/approval-requests` (editor; `reason` is required, D19). */
export async function requestApproval(
  client: Client,
  connectionId: string,
  migrationId: string,
  body: ApprovalRequestCreateRequest,
  signal?: AbortSignal
): Promise<ApprovalRequestResponse> {
  const { data } =
    await createMigrationApprovalRequestApiV1MigrationsConnectionIdMigrationIdApprovalRequestsPost({
      client,
      throwOnError: true,
      path: row(connectionId, migrationId),
      body,
      signal,
    });
  return data;
}

/** `POST .../{migration_id}/approval-reviews` (admin). */
export async function reviewApproval(
  client: Client,
  connectionId: string,
  migrationId: string,
  body: ApprovalReviewCreateRequest,
  signal?: AbortSignal
): Promise<ApprovalStatusResponse> {
  const { data } =
    await createMigrationApprovalReviewApiV1MigrationsConnectionIdMigrationIdApprovalReviewsPost({
      client,
      throwOnError: true,
      path: row(connectionId, migrationId),
      body,
      signal,
    });
  return data;
}

/** `POST .../{migration_id}/approval-cancel` (the creator, or an admin; D19). */
export async function cancelApproval(
  client: Client,
  connectionId: string,
  migrationId: string,
  body: ApprovalRequestCancelRequest,
  signal?: AbortSignal
): Promise<ApprovalStatusResponse> {
  const { data } =
    await cancelMigrationApprovalRequestApiV1MigrationsConnectionIdMigrationIdApprovalCancelPost({
      client,
      throwOnError: true,
      path: row(connectionId, migrationId),
      body,
      signal,
    });
  return data;
}

/** `POST .../{migration_id}/approval-comments` (editor). */
export async function addApprovalComment(
  client: Client,
  connectionId: string,
  migrationId: string,
  body: ApprovalCommentCreateRequest,
  signal?: AbortSignal
): Promise<ApprovalCommentResponse> {
  const { data } =
    await createMigrationApprovalCommentApiV1MigrationsConnectionIdMigrationIdApprovalCommentsPost({
      client,
      throwOnError: true,
      path: row(connectionId, migrationId),
      body,
      signal,
    });
  return data;
}

/** `POST /migrations/{id}/apply-windows` (admin). */
export async function createApplyWindow(
  client: Client,
  connectionId: string,
  body: ApplyWindowCreateRequest,
  signal?: AbortSignal
): Promise<ApplyWindowResponse> {
  const { data } = await createMigrationApplyWindowApiV1MigrationsConnectionIdApplyWindowsPost({
    client,
    throwOnError: true,
    path: at(connectionId),
    body,
    signal,
  });
  return data;
}

/** `PATCH /migrations/{id}/apply-windows/{window_id}` (admin). */
export async function updateApplyWindow(
  client: Client,
  connectionId: string,
  windowId: string,
  body: ApplyWindowUpdateRequest,
  signal?: AbortSignal
): Promise<ApplyWindowResponse> {
  const { data } =
    await updateMigrationApplyWindowApiV1MigrationsConnectionIdApplyWindowsWindowIdPatch({
      client,
      throwOnError: true,
      path: { connection_id: connectionId, window_id: windowId },
      body,
      signal,
    });
  return data;
}

/** `DELETE .../apply-windows/{window_id}`, sent only after the person confirms (D21). */
export async function deleteApplyWindow(
  client: Client,
  connectionId: string,
  windowId: string,
  idempotencyKey: string,
  signal?: AbortSignal
): Promise<ApplyWindowDeleteResponse> {
  const { data } =
    await deleteMigrationApplyWindowApiV1MigrationsConnectionIdApplyWindowsWindowIdDelete({
      client,
      throwOnError: true,
      path: { connection_id: connectionId, window_id: windowId },
      body: { confirm_delete: true, idempotency_key: idempotencyKey },
      signal,
    });
  return data;
}

/** `PUT /migrations/{id}/governance-policy` (owner), at the connection or an environment (D20). */
export async function putGovernancePolicy(
  client: Client,
  connectionId: string,
  body: GovernancePolicyUpdateRequest,
  signal?: AbortSignal,
  environmentId?: string
): Promise<GovernancePolicyResponse> {
  const { data } = await putMigrationGovernancePolicyApiV1MigrationsConnectionIdGovernancePolicyPut(
    {
      client,
      throwOnError: true,
      path: at(connectionId),
      ...(environmentId ? { query: { environment_id: environmentId } } : {}),
      body,
      signal,
    }
  );
  return data;
}

/** `POST /migrations/{id}/drift/adopt` (editor): changes made outside Calyphant (D22). */
export async function adoptDrift(
  client: Client,
  connectionId: string,
  body: AdoptDriftRequest,
  signal?: AbortSignal
): Promise<AdoptDriftResponse> {
  const { data } = await adoptLiveDriftApiV1MigrationsConnectionIdDriftAdoptPost({
    client,
    throwOnError: true,
    path: at(connectionId),
    body,
    signal,
  });
  return data;
}

/** `PATCH .../events/{event_id}/retention` (admin). */
export async function updateEventRetention(
  client: Client,
  connectionId: string,
  eventId: string,
  body: GovernanceRetentionUpdateRequest,
  signal?: AbortSignal
): Promise<GovernanceRetentionUpdateResponse> {
  const { data } =
    await updateMigrationEventRetentionApiV1MigrationsConnectionIdEventsEventIdRetentionPatch({
      client,
      throwOnError: true,
      path: { connection_id: connectionId, event_id: eventId },
      body,
      signal,
    });
  return data;
}

/** `PATCH .../force-audits/{audit_id}/retention` (admin). */
export async function updateForceAuditRetention(
  client: Client,
  connectionId: string,
  auditId: string,
  body: GovernanceRetentionUpdateRequest,
  signal?: AbortSignal
): Promise<GovernanceRetentionUpdateResponse> {
  const { data } =
    await updateForceAuditRetentionApiV1MigrationsConnectionIdForceAuditsAuditIdRetentionPatch({
      client,
      throwOnError: true,
      path: { connection_id: connectionId, audit_id: auditId },
      body,
      signal,
    });
  return data;
}

const delivery = (connectionId: string, notificationId: string) => ({
  connection_id: connectionId,
  notification_id: notificationId,
});

/** `POST .../notifications/{id}/retry` (admin). */
export async function retryDelivery(
  client: Client,
  connectionId: string,
  notificationId: string,
  body: NotificationOutboxRetryRequest,
  signal?: AbortSignal
) {
  const { data } =
    await retryMigrationNotificationApiV1MigrationsConnectionIdNotificationsNotificationIdRetryPost(
      { client, throwOnError: true, path: delivery(connectionId, notificationId), body, signal }
    );
  return data;
}

/** `POST .../notifications/{id}/cancel` (admin). */
export async function cancelDelivery(
  client: Client,
  connectionId: string,
  notificationId: string,
  body: NotificationOutboxCancelRequest,
  signal?: AbortSignal
) {
  const { data } =
    await cancelMigrationNotificationApiV1MigrationsConnectionIdNotificationsNotificationIdCancelPost(
      { client, throwOnError: true, path: delivery(connectionId, notificationId), body, signal }
    );
  return data;
}

/** `POST .../notifications/{id}/dead-letter` (admin). */
export async function deadLetterDelivery(
  client: Client,
  connectionId: string,
  notificationId: string,
  body: NotificationOutboxDeadLetterRequest,
  signal?: AbortSignal
) {
  const { data } =
    await deadLetterMigrationNotificationApiV1MigrationsConnectionIdNotificationsNotificationIdDeadLetterPost(
      { client, throwOnError: true, path: delivery(connectionId, notificationId), body, signal }
    );
  return data;
}

// --- Apply, rollback and rewind (task 6) -------------------------------------------------------

/**
 * `POST .../{migration_id}/apply` with `async_apply: true` in the body, never the deprecated query
 * flag (D13). The gates answer before the `202`, so every refusal still arrives here.
 */
export async function applyMigration(
  client: Client,
  connectionId: string,
  migrationId: string,
  input: GateInput,
  signal?: AbortSignal
) {
  return raw(
    await applyMigrationApiV1MigrationsConnectionIdMigrationIdApplyPost({
      client,
      throwOnError: false,
      path: row(connectionId, migrationId),
      body: { async_apply: true, ...gates(input) },
      signal,
    })
  );
}

/** `POST /migrations/{id}/apply-all`: one token confirms the whole set (D11, D13). */
export async function applyAll(
  client: Client,
  connectionId: string,
  input: GateInput,
  signal?: AbortSignal
) {
  return raw(
    await applyAllPendingApiV1MigrationsConnectionIdApplyAllPost({
      client,
      throwOnError: false,
      path: at(connectionId),
      body: { async_apply: true, ...gates(input) },
      signal,
    })
  );
}

/** A revert's input: a reason (10 to 2000 after trimming, D29) and the gates; no force. */
export interface RevertInput extends Omit<GateInput, "forceReason"> {
  reason: string;
}

/** Rollback and rollback-to take a backup id but not `auto_backup`, so only the picker applies. */
function revertBody(input: RevertInput) {
  const backup = input.backup && "id" in input.backup ? input.backup : undefined;
  return { ...gates({ ...input, backup }), reason: input.reason.trim() };
}

/** `POST .../{migration_id}/rollback`: answers in the response, no async flag (D13). */
export async function rollbackMigration(
  client: Client,
  connectionId: string,
  migrationId: string,
  input: RevertInput,
  signal?: AbortSignal
) {
  return raw(
    await rollbackMigrationApiV1MigrationsConnectionIdMigrationIdRollbackPost({
      client,
      throwOnError: false,
      path: row(connectionId, migrationId),
      body: revertBody(input),
      signal,
    })
  );
}

/** `POST /migrations/{id}/rollback-to/{target}` (D29). */
export async function rollbackTo(
  client: Client,
  connectionId: string,
  targetMigrationId: string,
  input: RevertInput,
  signal?: AbortSignal
) {
  return raw(
    await rollbackToMigrationApiV1MigrationsConnectionIdRollbackToTargetMigrationIdPost({
      client,
      throwOnError: false,
      path: { connection_id: connectionId, target_migration_id: targetMigrationId },
      body: revertBody(input),
      signal,
    })
  );
}

/** `POST /migrations/{id}/rollback-to/{target}/simulate`: no body (D29). */
export async function simulateRollbackTo(
  client: Client,
  connectionId: string,
  targetMigrationId: string,
  signal?: AbortSignal
): Promise<RollbackSimulationResponse> {
  const { data } =
    await simulateRollbackToApiV1MigrationsConnectionIdRollbackToTargetMigrationIdSimulatePost({
      client,
      throwOnError: true,
      path: { connection_id: connectionId, target_migration_id: targetMigrationId },
      signal,
    });
  return data;
}

/** `POST /migrations/{id}/rewind-plan` (D29). */
export async function planRewind(
  client: Client,
  connectionId: string,
  targetMigrationId: string,
  signal?: AbortSignal
): Promise<RewindPlanResponse> {
  const { data } = await planCompensatingRewindApiV1MigrationsConnectionIdRewindPlanPost({
    client,
    throwOnError: true,
    path: at(connectionId),
    body: { target_migration_id: targetMigrationId },
    signal,
  });
  return data;
}

/** `POST /migrations/{id}/rewind-plan/simulate` (D29). */
export async function simulateRewind(
  client: Client,
  connectionId: string,
  targetMigrationId: string,
  signal?: AbortSignal
): Promise<RollbackSimulationResponse> {
  const { data } = await simulateRewindPlanApiV1MigrationsConnectionIdRewindPlanSimulatePost({
    client,
    throwOnError: true,
    path: at(connectionId),
    body: { target_migration_id: targetMigrationId },
    signal,
  });
  return data;
}

/** `POST /migrations/{id}/rewind-apply`: `auto_backup` is allowed here, unlike rollback (D29). */
export async function applyRewind(
  client: Client,
  connectionId: string,
  targetMigrationId: string,
  input: RevertInput,
  signal?: AbortSignal
) {
  return raw(
    await applyCompensatingRewindApiV1MigrationsConnectionIdRewindApplyPost({
      client,
      throwOnError: false,
      path: at(connectionId),
      body: {
        ...gates(input),
        reason: input.reason.trim(),
        target_migration_id: targetMigrationId,
      },
      signal,
    })
  );
}

import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  ApplyAllMigrationsRequest,
  ApplyMigrationRequest,
  CreateMigrationRequest,
  ExportMigrationResponse,
  GetGovernancePolicyParams,
  ListApprovalCommentsParams,
  ListApprovalRequestsParams,
  ListMigrationSeriesParams,
  ListMigrationsParams,
  MigrationApprovalCancelRequest,
  MigrationApprovalCommentRequest,
  MigrationApprovalCommentResponse,
  MigrationApprovalRequest,
  MigrationApprovalRequestResponse,
  MigrationApprovalReviewRequest,
  MigrationApprovalStatusResponse,
  MigrationApplyStatusResponse,
  MigrationApplyWindowDeleteRequest,
  MigrationApplyWindowDeleteResponse,
  MigrationApplyWindowPatchRequest,
  MigrationApplyWindowRequest,
  MigrationApplyWindowResponse,
  MigrationConflictDiffResponse,
  MigrationConflictsResponse,
  MigrationDiagnosticsResponse,
  MigrationEnvironmentListResponse,
  MigrationEnvironmentPatchRequest,
  MigrationEnvironmentRequest,
  MigrationEnvironmentResponse,
  MigrationEventResponse,
  MigrationExplainConflictsRequest,
  MigrationExplainConflictsResponse,
  MigrationFailureType,
  MigrationNotFoundDomain,
  MigrationForceAuditResponse,
  MigrationGovernancePolicyGetResponse,
  MigrationGovernancePolicyRequest,
  MigrationGovernancePolicyResponse,
  MigrationNotificationCancelRequest,
  MigrationNotificationDeadLetterRequest,
  MigrationNotificationDispatchRequest,
  MigrationNotificationDispatchResponse,
  MigrationNotificationResponse,
  MigrationNotificationRetryRequest,
  MigrationPaginatedList,
  MigrationPromotionApplyRequest,
  MigrationPromotionBundleResponse,
  MigrationPromotionDriftCheckRequest,
  MigrationPromotionImportRequest,
  MigrationPromotionRunRequest,
  MigrationPromotionRunResponse,
  MigrationResponse,
  MigrationRetentionRequest,
  MigrationRetentionResponse,
  MigrationSeriesActivateResponse,
  MigrationSeriesCompareResponse,
  MigrationSeriesMergeRequest,
  MigrationSeriesOperationRequest,
  MigrationSeriesOperationResponse,
  MigrationSeriesPatchRequest,
  MigrationSeriesRequest,
  MigrationSeriesResponse,
  MigrationSeriesTreeResponse,
  MigrationSimulationRequest,
  MigrationSeriesSimulationResponse,
  MigrationSplitRequest,
  MigrationSplitResponse,
  MigrationSuggestRenameResolutionResponse,
  ResolveMigrationRequest,
  ResolveMigrationResponse,
  UpdateGovernancePolicyParams,
  ValidateMigrationRequest,
  ValidateMigrationResponse,
} from "../types";

const MIGRATIONS_BASE = "/migrations";

export class MigrationsApi {
  constructor(private readonly client: ApiClient) {}

  list(connectionId: string, params: ListMigrationsParams = {}, token?: string | null) {
    return this.client.request<MigrationResponse[]>(`${MIGRATIONS_BASE}/${connectionId}${query(params)}`, { token, auth: true });
  }

  applyStatus(connectionId: string, token?: string | null) {
    return this.client.request<MigrationApplyStatusResponse>(`${MIGRATIONS_BASE}/${connectionId}/apply-status`, { token, auth: true });
  }

  validate(connectionId: string, body: ValidateMigrationRequest, token?: string | null, signal?: AbortSignal) {
    return this.client.request<ValidateMigrationResponse>(`${MIGRATIONS_BASE}/${connectionId}/validate`, { method: "POST", body, token, auth: true, signal });
  }

  conflicts(connectionId: string, token?: string | null) {
    return this.client.request<MigrationConflictsResponse>(`${MIGRATIONS_BASE}/${connectionId}/conflicts`, { token, auth: true });
  }

  create(connectionId: string, body: CreateMigrationRequest, token?: string | null, signal?: AbortSignal) {
    return this.client.request<MigrationResponse>(`${MIGRATIONS_BASE}/${connectionId}`, { method: "POST", body, token, auth: true, expectedStatuses: [201], signal });
  }

  get(connectionId: string, migrationId: string, token?: string | null) {
    return this.client.request<MigrationResponse>(`${MIGRATIONS_BASE}/${connectionId}/${migrationId}`, { token, auth: true });
  }

  delete(connectionId: string, migrationId: string, token?: string | null, signal?: AbortSignal) {
    return this.client.request<void>(`${MIGRATIONS_BASE}/${connectionId}/${migrationId}`, { method: "DELETE", token, auth: true, expectedStatuses: [204], signal });
  }

  apply(connectionId: string, migrationId: string, body: ApplyMigrationRequest = {}, token?: string | null, signal?: AbortSignal) {
    return this.client.request<MigrationResponse>(`${MIGRATIONS_BASE}/${connectionId}/${migrationId}/apply`, { method: "POST", body, token, auth: true, signal });
  }

  rollback(connectionId: string, migrationId: string, token?: string | null, signal?: AbortSignal) {
    return this.client.request<MigrationResponse>(`${MIGRATIONS_BASE}/${connectionId}/${migrationId}/rollback`, { method: "POST", token, auth: true, signal });
  }

  resolve(connectionId: string, migrationId: string, body: ResolveMigrationRequest, token?: string | null) {
    return this.client.request<ResolveMigrationResponse>(`${MIGRATIONS_BASE}/${connectionId}/${migrationId}/resolve`, { method: "POST", body, token, auth: true });
  }

  applyAll(connectionId: string, body: ApplyAllMigrationsRequest = {}, token?: string | null, signal?: AbortSignal) {
    return this.client.request<MigrationResponse[]>(`${MIGRATIONS_BASE}/${connectionId}/apply-all`, { method: "POST", body, token, auth: true, signal });
  }

  export(connectionId: string, migrationId: string, token?: string | null) {
    return this.client.request<ExportMigrationResponse>(`${MIGRATIONS_BASE}/${connectionId}/${migrationId}/export`, { token, auth: true });
  }

  // ─── Approval workflow ────────────────────────────────────────────────

  approvalStatus(connectionId: string, migrationId: string, token?: string | null) {
    return this.getObject<MigrationApprovalStatusResponse>(`${connectionId}/${migrationId}/approval-status`, token);
  }
  createApprovalRequest(connectionId: string, migrationId: string, body: MigrationApprovalRequest, token?: string | null) {
    return this.postObject<MigrationApprovalRequestResponse>(`${connectionId}/${migrationId}/approval-requests`, body, token, [201]);
  }
  reviewApproval(connectionId: string, migrationId: string, body: MigrationApprovalReviewRequest, token?: string | null) {
    return this.postObject<MigrationApprovalStatusResponse>(`${connectionId}/${migrationId}/approval-reviews`, body, token);
  }
  cancelApproval(connectionId: string, migrationId: string, body: MigrationApprovalCancelRequest, token?: string | null) {
    return this.postObject<MigrationApprovalStatusResponse>(`${connectionId}/${migrationId}/approval-cancel`, body, token);
  }
  addApprovalComment(connectionId: string, migrationId: string, body: MigrationApprovalCommentRequest, token?: string | null) {
    return this.postObject<MigrationApprovalCommentResponse>(`${connectionId}/${migrationId}/approval-comments`, body, token, [201]);
  }
  listApprovalComments(connectionId: string, migrationId: string, params: ListApprovalCommentsParams = {}, token?: string | null) {
    return this.getPaginatedList<MigrationApprovalCommentResponse>(`${connectionId}/${migrationId}/approval-comments${query(params)}`, token);
  }
  listConnectionApprovalRequests(connectionId: string, params: ListApprovalRequestsParams = {}, token?: string | null) {
    return this.getPaginatedList<MigrationApprovalRequestResponse>(`${connectionId}/approval-requests${query(params)}`, token);
  }

  // ─── Apply windows ────────────────────────────────────────────────────

  listApplyWindows(connectionId: string, params: Record<string, unknown> = {}, token?: string | null) {
    return this.getPaginatedList<MigrationApplyWindowResponse>(`${connectionId}/apply-windows${query(params)}`, token);
  }
  createApplyWindow(connectionId: string, body: MigrationApplyWindowRequest, token?: string | null) {
    return this.postObject<MigrationApplyWindowResponse>(`${connectionId}/apply-windows`, body, token, [201]);
  }
  updateApplyWindow(connectionId: string, windowId: string, body: MigrationApplyWindowPatchRequest, token?: string | null) {
    return this.patchObject<MigrationApplyWindowResponse>(`${connectionId}/apply-windows/${windowId}`, body, token);
  }
  deleteApplyWindow(connectionId: string, windowId: string, body: MigrationApplyWindowDeleteRequest, token?: string | null) {
    return this.client.request<MigrationApplyWindowDeleteResponse>(`${MIGRATIONS_BASE}/${connectionId}/apply-windows/${windowId}`, { method: "DELETE", body, token, auth: true });
  }

  // ─── Force-apply audits & governance events ──────────────────────────

  listForceAudits(connectionId: string, params: Record<string, unknown> = {}, token?: string | null) {
    return this.getPaginatedList<MigrationForceAuditResponse>(`${connectionId}/force-audits${query(params)}`, token);
  }
  updateForceAuditRetention(connectionId: string, auditId: string, body: MigrationRetentionRequest, token?: string | null) {
    return this.patchObject<MigrationRetentionResponse>(`${connectionId}/force-audits/${auditId}/retention`, body, token);
  }
  listEvents(connectionId: string, params: Record<string, unknown> = {}, token?: string | null) {
    return this.getPaginatedList<MigrationEventResponse>(`${connectionId}/events${query(params)}`, token);
  }
  updateEventRetention(connectionId: string, eventId: string, body: MigrationRetentionRequest, token?: string | null) {
    return this.patchObject<MigrationRetentionResponse>(`${connectionId}/events/${eventId}/retention`, body, token);
  }

  // ─── Governance policy ────────────────────────────────────────────────

  getGovernancePolicy(connectionId: string, params: GetGovernancePolicyParams = {}, token?: string | null) {
    return this.getObject<MigrationGovernancePolicyGetResponse>(`${connectionId}/governance-policy${query(params)}`, token);
  }
  updateGovernancePolicy(connectionId: string, body: MigrationGovernancePolicyRequest, params: UpdateGovernancePolicyParams = {}, token?: string | null) {
    return this.putObject<MigrationGovernancePolicyResponse>(`${connectionId}/governance-policy${query(params)}`, body, token);
  }

  // ─── Notifications outbox ─────────────────────────────────────────────
  // Admin ops plane only (list/retry/dead-letter/cancel/dispatch) — backs the admin delivery
  // dashboard at migrations/notifications/+page.svelte. `claim`/`sent`/`failed` are worker-internal
  // state transitions the doc itself says aren't frontend-called ("used by external notification
  // workers") — removed from this browser client. End-user migration notifications are read via
  // the platform notifications system (src/lib/api/platform/notifications.ts, /notifications page),
  // not here.

  listNotifications(connectionId: string, params: Record<string, unknown> = {}, token?: string | null) {
    return this.getPaginatedList<MigrationNotificationResponse>(`${connectionId}/notifications${query(params)}`, token);
  }
  dispatchNotifications(connectionId: string, body: MigrationNotificationDispatchRequest = {}, token?: string | null) {
    return this.postObject<MigrationNotificationDispatchResponse>(`${connectionId}/notifications/dispatch`, body, token);
  }
  retryNotification(connectionId: string, notificationId: string, body: MigrationNotificationRetryRequest, token?: string | null) {
    return this.postObject<MigrationNotificationResponse>(`${connectionId}/notifications/${notificationId}/retry`, body, token);
  }
  deadLetterNotification(connectionId: string, notificationId: string, body: MigrationNotificationDeadLetterRequest, token?: string | null) {
    return this.postObject<MigrationNotificationResponse>(`${connectionId}/notifications/${notificationId}/dead-letter`, body, token);
  }
  cancelNotification(connectionId: string, notificationId: string, body: MigrationNotificationCancelRequest, token?: string | null) {
    return this.postObject<MigrationNotificationResponse>(`${connectionId}/notifications/${notificationId}/cancel`, body, token);
  }

  // ─── Promotion environments & runs ────────────────────────────────────

  listEnvironments(token?: string | null) {
    return this.getObject<MigrationEnvironmentListResponse>("environments", token);
  }
  createEnvironment(body: MigrationEnvironmentRequest, token?: string | null) {
    return this.postObject<MigrationEnvironmentResponse>("environments", body, token, [201]);
  }
  updateEnvironment(environmentId: string, body: MigrationEnvironmentPatchRequest, token?: string | null) {
    return this.patchObject<MigrationEnvironmentResponse>(`environments/${environmentId}`, body, token);
  }
  deleteEnvironment(environmentId: string, token?: string | null, signal?: AbortSignal) {
    return this.client.request<void>(`${MIGRATIONS_BASE}/environments/${environmentId}`, { method: "DELETE", token, auth: true, expectedStatuses: [204], signal });
  }
  createPromotionRun(sourceConnectionId: string, seriesId: string, body: MigrationPromotionRunRequest, token?: string | null) {
    return this.postObject<MigrationPromotionRunResponse>(`${sourceConnectionId}/series/${seriesId}/promotion-runs`, body, token, [201]);
  }
  runDriftCheck(promotionRunId: string, body: MigrationPromotionDriftCheckRequest = {}, token?: string | null) {
    return this.postObject<MigrationPromotionRunResponse>(`promotion-runs/${promotionRunId}/drift-check`, body, token);
  }
  getPromotionRun(promotionRunId: string, token?: string | null) {
    return this.getObject<MigrationPromotionRunResponse>(`promotion-runs/${promotionRunId}`, token);
  }
  importPromotionRun(promotionRunId: string, body: MigrationPromotionImportRequest = {}, token?: string | null) {
    return this.postObject<MigrationPromotionRunResponse>(`promotion-runs/${promotionRunId}/import`, body, token);
  }
  applyPromotionRun(promotionRunId: string, body: MigrationPromotionApplyRequest = {}, token?: string | null) {
    return this.postObject<MigrationPromotionRunResponse>(`promotion-runs/${promotionRunId}/apply`, body, token);
  }
  cancelPromotionRun(promotionRunId: string, token?: string | null) {
    return this.getPostPath<MigrationPromotionRunResponse>(`promotion-runs/${promotionRunId}/cancel`, token);
  }
  getPromotionBundle(promotionRunId: string, token?: string | null) {
    return this.getObject<MigrationPromotionBundleResponse>(`promotion-runs/${promotionRunId}/bundle`, token);
  }

  // ─── Series (branches) ─────────────────────────────────────────────────

  listSeries(connectionId: string, params: ListMigrationSeriesParams = {}, token?: string | null) {
    return this.getPaginatedList<MigrationSeriesResponse>(`${connectionId}/series${query(params)}`, token);
  }
  getSeriesTree(connectionId: string, params: ListMigrationSeriesParams = {}, token?: string | null) {
    return this.getObject<MigrationSeriesTreeResponse>(`${connectionId}/series/tree${query(params)}`, token);
  }
  createSeries(connectionId: string, body: MigrationSeriesRequest, token?: string | null) {
    return this.postObject<MigrationSeriesResponse>(`${connectionId}/series`, body, token, [201]);
  }
  getSeries(connectionId: string, seriesId: string, token?: string | null) {
    return this.getObject<MigrationSeriesResponse>(`${connectionId}/series/${seriesId}`, token);
  }
  updateSeries(connectionId: string, seriesId: string, body: MigrationSeriesPatchRequest, token?: string | null) {
    return this.patchObject<MigrationSeriesResponse>(`${connectionId}/series/${seriesId}`, body, token);
  }
  activateSeries(connectionId: string, seriesId: string, idempotencyKey?: string, token?: string | null) {
    return this.getPostPath<MigrationSeriesActivateResponse>(`${connectionId}/series/${seriesId}/activate${query({ idempotency_key: idempotencyKey })}`, token);
  }
  archiveSeries(connectionId: string, seriesId: string, body: { idempotency_key?: string } = {}, token?: string | null) {
    return this.postObject<MigrationSeriesResponse>(`${connectionId}/series/${seriesId}/archive`, body, token);
  }
  restoreSeries(connectionId: string, seriesId: string, body: { idempotency_key?: string } = {}, token?: string | null) {
    return this.postObject<MigrationSeriesResponse>(`${connectionId}/series/${seriesId}/restore`, body, token);
  }
  compareSeries(connectionId: string, sourceSeriesId: string, targetSeriesId: string, token?: string | null) {
    return this.getObject<MigrationSeriesCompareResponse>(`${connectionId}/series/${sourceSeriesId}/compare/${targetSeriesId}`, token);
  }
  rebaseSeries(connectionId: string, sourceSeriesId: string, body: MigrationSeriesOperationRequest, token?: string | null) {
    return this.postObject<MigrationSeriesOperationResponse>(`${connectionId}/series/${sourceSeriesId}/rebase`, body, token);
  }
  mergeSeries(connectionId: string, sourceSeriesId: string, body: MigrationSeriesMergeRequest, token?: string | null) {
    return this.postObject<MigrationSeriesOperationResponse>(`${connectionId}/series/${sourceSeriesId}/merge`, body, token);
  }
  simulateSeries(connectionId: string, seriesId: string, body: MigrationSimulationRequest = {}, token?: string | null) {
    return this.postObject<MigrationSeriesSimulationResponse>(`${connectionId}/series/${seriesId}/simulate`, body, token);
  }

  // ─── Diagnostics & advanced conflict tooling ──────────────────────────

  diagnostics(connectionId: string, token?: string | null) {
    return this.getObject<MigrationDiagnosticsResponse>(`${connectionId}/admin/diagnostics`, token);
  }
  conflictDiff(connectionId: string, migrationId: string, params: { schema_name?: string } = {}, token?: string | null) {
    return this.getObject<MigrationConflictDiffResponse>(`${connectionId}/${migrationId}/conflict-diff${query(params)}`, token);
  }
  explainConflicts(connectionId: string, migrationId: string, body: MigrationExplainConflictsRequest = {}, token?: string | null) {
    return this.postObject<MigrationExplainConflictsResponse>(`${connectionId}/${migrationId}/explain-conflicts`, body, token);
  }
  split(connectionId: string, migrationId: string, body: MigrationSplitRequest, token?: string | null) {
    return this.postObject<MigrationSplitResponse>(`${connectionId}/${migrationId}/split`, body, token);
  }
  suggestRenameResolution(connectionId: string, migrationId: string, token?: string | null) {
    return this.getPostPath<MigrationSuggestRenameResolutionResponse>(`${connectionId}/${migrationId}/suggest-rename-resolution`, token);
  }

  classifyFailure(failure: ApiFailure, expectedNotFound?: MigrationNotFoundDomain): MigrationFailureType {
    const code = domainCode(failure)?.toLowerCase();
    if (failure.meta.status === 422) return "validation";
    if (code && MIGRATION_ERROR_CODES.has(code as MigrationFailureType)) return code as MigrationFailureType;
    if (failure.meta.status === 404) {
      if (code === "connection_not_found") return "connection_not_found";
      if (expectedNotFound) return `${expectedNotFound}_not_found` as MigrationFailureType;
      return "not_found";
    }
    return "unknown";
  }

  private getObject<T>(path: string, token?: string | null): Promise<ApiResult<T>> {
    return this.client.request<T>(`${MIGRATIONS_BASE}/${path}`, { token, auth: true });
  }
  private getPaginatedList<T>(path: string, token?: string | null): Promise<ApiResult<MigrationPaginatedList<T>>> {
    return this.getObject<MigrationPaginatedList<T>>(path, token);
  }
  private postObject<T>(path: string, body: unknown, token?: string | null, expectedStatuses?: number[]): Promise<ApiResult<T>> {
    return this.client.request<T>(`${MIGRATIONS_BASE}/${path}`, { method: "POST", body, token, auth: true, expectedStatuses });
  }
  private patchObject<T>(path: string, body: unknown, token?: string | null): Promise<ApiResult<T>> {
    return this.client.request<T>(`${MIGRATIONS_BASE}/${path}`, { method: "PATCH", body, token, auth: true });
  }
  private putObject<T>(path: string, body: unknown, token?: string | null): Promise<ApiResult<T>> {
    return this.client.request<T>(`${MIGRATIONS_BASE}/${path}`, { method: "PUT", body, token, auth: true });
  }
  private getPostPath<T>(path: string, token?: string | null): Promise<ApiResult<T>> {
    return this.client.request<T>(`${MIGRATIONS_BASE}/${path}`, { method: "POST", token, auth: true });
  }
}

function query(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

function domainCode(failure: ApiFailure): string | null {
  const detail = failure.error.detail;
  if (detail && typeof detail === "object" && !Array.isArray(detail) && "code" in detail) {
    return typeof detail.code === "string" ? detail.code : null;
  }
  return null;
}

const MIGRATION_ERROR_CODES = new Set<MigrationFailureType>([
  "insufficient_role", "insufficient_privileges", "connection_not_found", "apply_lock_contention",
  "series_operation_lock_contention", "stale_idempotency_key", "concurrent_state_transition_conflict",
  "unresolved_conflicts", "pending_predecessors", "parent_not_applied", "syntax_validation_failed",
  "outside_apply_window", "confirmation_required", "backup_required", "projected_chain_validation_failed",
  "batch_governance_input_required", "baseline_rollback_forbidden", "unsupported_generated_by",
  "migration_safety_checks_required", "migration_not_found", "approval_not_required",
  "approval_already_resolved", "approval_request_not_found", "self_approval_forbidden",
  "duplicate_reviewer_decision", "expired_approval_request", "reviewer_required",
  "rejection_comment_required", "apply_window_not_found", "governance_policy_malformed",
  "force_audit_not_found", "migration_event_not_found", "optimistic_concurrency_version_mismatch",
  "notification_not_found", "notification_dispatch_permanently_failed", "promotion_environment_conflict",
  "promotion_environment_not_found", "promotion_bundle_invalid", "promotion_bundle_not_found",
  "promotion_import_invalid", "promotion_drift_stale", "invalid_migration_series_request",
  "series_limit_reached",
]);

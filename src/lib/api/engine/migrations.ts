import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  ApplyAllMigrationsRequest,
  ApplyMigrationRequest,
  CreateMigrationRequest,
  ExportMigrationResponse,
  ListMigrationsParams,
  MigrationApiList,
  MigrationApiObject,
  MigrationApprovalRequest,
  MigrationApprovalReviewRequest,
  MigrationApprovalCancelRequest,
  MigrationApprovalCommentRequest,
  MigrationApplyWindowRequest,
  MigrationApplyWindowPatchRequest,
  MigrationRetentionRequest,
  MigrationGovernancePolicyRequest,
  MigrationNotificationDispatchRequest,
  MigrationNotificationClaimRequest,
  MigrationNotificationFailedRequest,
  MigrationEnvironmentRequest,
  MigrationEnvironmentPatchRequest,
  MigrationPromotionRunRequest,
  MigrationPromotionActionRequest,
  MigrationSeriesRequest,
  MigrationSeriesPatchRequest,
  MigrationSeriesOperationRequest,
  MigrationSimulationRequest,
  MigrationExplainConflictsRequest,
  MigrationSplitRequest,
  MigrationSuggestRenameResolutionRequest,
  MigrationApplyStatusResponse,
  MigrationConflictsResponse,
  MigrationFailureType,
  MigrationResponse,
  ResolveMigrationRequest,
  ResolveMigrationResponse,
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

  validate(connectionId: string, body: ValidateMigrationRequest, token?: string | null) {
    return this.client.request<ValidateMigrationResponse>(`${MIGRATIONS_BASE}/${connectionId}/validate`, { method: "POST", body, token, auth: true });
  }

  conflicts(connectionId: string, token?: string | null) {
    return this.client.request<MigrationConflictsResponse>(`${MIGRATIONS_BASE}/${connectionId}/conflicts`, { token, auth: true });
  }

  create(connectionId: string, body: CreateMigrationRequest, token?: string | null) {
    return this.client.request<MigrationResponse>(`${MIGRATIONS_BASE}/${connectionId}`, { method: "POST", body, token, auth: true, expectedStatuses: [201] });
  }

  get(connectionId: string, migrationId: string, token?: string | null) {
    return this.client.request<MigrationResponse>(`${MIGRATIONS_BASE}/${connectionId}/${migrationId}`, { token, auth: true });
  }

  delete(connectionId: string, migrationId: string, token?: string | null) {
    return this.client.request<void>(`${MIGRATIONS_BASE}/${connectionId}/${migrationId}`, { method: "DELETE", token, auth: true, expectedStatuses: [204] });
  }

  apply(connectionId: string, migrationId: string, body: ApplyMigrationRequest = {}, token?: string | null) {
    return this.client.request<MigrationResponse>(`${MIGRATIONS_BASE}/${connectionId}/${migrationId}/apply`, { method: "POST", body, token, auth: true });
  }

  rollback(connectionId: string, migrationId: string, token?: string | null) {
    return this.client.request<MigrationResponse>(`${MIGRATIONS_BASE}/${connectionId}/${migrationId}/rollback`, { method: "POST", token, auth: true });
  }

  resolve(connectionId: string, migrationId: string, body: ResolveMigrationRequest, token?: string | null) {
    return this.client.request<ResolveMigrationResponse>(`${MIGRATIONS_BASE}/${connectionId}/${migrationId}/resolve`, { method: "POST", body, token, auth: true });
  }

  applyAll(connectionId: string, body: ApplyAllMigrationsRequest = {}, token?: string | null) {
    return this.client.request<MigrationResponse[]>(`${MIGRATIONS_BASE}/${connectionId}/apply-all`, { method: "POST", body, token, auth: true });
  }

  export(connectionId: string, migrationId: string, token?: string | null) {
    return this.client.request<ExportMigrationResponse>(`${MIGRATIONS_BASE}/${connectionId}/${migrationId}/export`, { token, auth: true });
  }

  approvalStatus(connectionId: string, migrationId: string, token?: string | null) { return this.getObject(`${connectionId}/${migrationId}/approval-status`, token); }
  createApprovalRequest(connectionId: string, migrationId: string, body: MigrationApprovalRequest, token?: string | null) { return this.postObject(`${connectionId}/${migrationId}/approval-requests`, body, token); }
  reviewApproval(connectionId: string, migrationId: string, body: MigrationApprovalReviewRequest, token?: string | null) { return this.postObject(`${connectionId}/${migrationId}/approval-reviews`, body, token); }
  cancelApproval(connectionId: string, migrationId: string, body: MigrationApprovalCancelRequest = {}, token?: string | null) { return this.postObject(`${connectionId}/${migrationId}/approval-cancel`, body, token); }
  addApprovalComment(connectionId: string, migrationId: string, body: MigrationApprovalCommentRequest, token?: string | null) { return this.postObject(`${connectionId}/${migrationId}/approval-comments`, body, token); }
  listApprovalComments(connectionId: string, migrationId: string, params: MigrationApiObject = {}, token?: string | null) { return this.getList(`${connectionId}/${migrationId}/approval-comments${query(params)}`, token); }
  listConnectionApprovalRequests(connectionId: string, params: MigrationApiObject = {}, token?: string | null) { return this.getList(`${connectionId}/approval-requests${query(params)}`, token); }

  listApplyWindows(connectionId: string, params: MigrationApiObject = {}, token?: string | null) { return this.getList(`${connectionId}/apply-windows${query(params)}`, token); }
  createApplyWindow(connectionId: string, body: MigrationApplyWindowRequest, token?: string | null) { return this.postObject(`${connectionId}/apply-windows`, body, token); }
  updateApplyWindow(connectionId: string, windowId: string, body: MigrationApplyWindowPatchRequest, token?: string | null) { return this.patchObject(`${connectionId}/apply-windows/${windowId}`, body, token); }
  deleteApplyWindow(connectionId: string, windowId: string, token?: string | null) { return this.client.request<void>(`${MIGRATIONS_BASE}/${connectionId}/apply-windows/${windowId}`, { method: "DELETE", token, auth: true, expectedStatuses: [204] }); }

  listForceAudits(connectionId: string, params: MigrationApiObject = {}, token?: string | null) { return this.getList(`${connectionId}/force-audits${query(params)}`, token); }
  updateForceAuditRetention(connectionId: string, auditId: string, body: MigrationRetentionRequest, token?: string | null) { return this.patchObject(`${connectionId}/force-audits/${auditId}/retention`, body, token); }
  listEvents(connectionId: string, params: MigrationApiObject = {}, token?: string | null) { return this.getList(`${connectionId}/events${query(params)}`, token); }
  updateEventRetention(connectionId: string, eventId: string, body: MigrationRetentionRequest, token?: string | null) { return this.patchObject(`${connectionId}/events/${eventId}/retention`, body, token); }
  getGovernancePolicy(connectionId: string, token?: string | null) { return this.getObject(`${connectionId}/governance-policy`, token); }
  updateGovernancePolicy(connectionId: string, body: MigrationGovernancePolicyRequest, token?: string | null) { return this.putObject(`${connectionId}/governance-policy`, body, token); }

  listNotifications(connectionId: string, params: MigrationApiObject = {}, token?: string | null) { return this.getList(`${connectionId}/notifications${query(params)}`, token); }
  dispatchNotifications(connectionId: string, body: MigrationNotificationDispatchRequest, token?: string | null) { return this.postObject(`${connectionId}/notifications/dispatch`, body, token); }
  claimNotification(connectionId: string, body: MigrationNotificationClaimRequest, token?: string | null) { return this.postObject(`${connectionId}/notifications/claim`, body, token); }
  markNotificationSent(connectionId: string, notificationId: string, body: MigrationApiObject = {}, token?: string | null) { return this.postObject(`${connectionId}/notifications/${notificationId}/sent`, body, token); }
  markNotificationFailed(connectionId: string, notificationId: string, body: MigrationNotificationFailedRequest, token?: string | null) { return this.postObject(`${connectionId}/notifications/${notificationId}/failed`, body, token); }
  retryNotification(connectionId: string, notificationId: string, body: MigrationApiObject = {}, token?: string | null) { return this.postObject(`${connectionId}/notifications/${notificationId}/retry`, body, token); }
  deadLetterNotification(connectionId: string, notificationId: string, body: MigrationApiObject = {}, token?: string | null) { return this.postObject(`${connectionId}/notifications/${notificationId}/dead-letter`, body, token); }
  cancelNotification(connectionId: string, notificationId: string, body: MigrationApiObject = {}, token?: string | null) { return this.postObject(`${connectionId}/notifications/${notificationId}/cancel`, body, token); }

  listEnvironments(token?: string | null) { return this.getList("environments", token); }
  createEnvironment(body: MigrationEnvironmentRequest, token?: string | null) { return this.postObject("environments", body, token); }
  updateEnvironment(environmentId: string, body: MigrationEnvironmentPatchRequest, token?: string | null) { return this.patchObject(`environments/${environmentId}`, body, token); }
  createPromotionRun(sourceConnectionId: string, seriesId: string, body: MigrationPromotionRunRequest, token?: string | null) { return this.postObject(`${sourceConnectionId}/series/${seriesId}/promotion-runs`, body, token); }
  runDriftCheck(promotionRunId: string, body: MigrationPromotionActionRequest, token?: string | null) { return this.postObject(`promotion-runs/${promotionRunId}/drift-check`, body, token); }
  getPromotionRun(promotionRunId: string, token?: string | null) { return this.getObject(`promotion-runs/${promotionRunId}`, token); }
  importPromotionRun(promotionRunId: string, body: MigrationPromotionActionRequest, token?: string | null) { return this.postObject(`promotion-runs/${promotionRunId}/import`, body, token); }
  applyPromotionRun(promotionRunId: string, body: MigrationPromotionActionRequest, token?: string | null) { return this.postObject(`promotion-runs/${promotionRunId}/apply`, body, token); }
  cancelPromotionRun(promotionRunId: string, body: MigrationPromotionActionRequest = {}, token?: string | null) { return this.postObject(`promotion-runs/${promotionRunId}/cancel`, body, token); }
  getPromotionBundle(promotionRunId: string, token?: string | null) { return this.getObject(`promotion-runs/${promotionRunId}/bundle`, token); }

  listSeries(connectionId: string, token?: string | null) { return this.getList(`${connectionId}/series`, token); }
  getSeriesTree(connectionId: string, token?: string | null) { return this.getObject(`${connectionId}/series/tree`, token); }
  createSeries(connectionId: string, body: MigrationSeriesRequest, token?: string | null) { return this.postObject(`${connectionId}/series`, body, token); }
  getSeries(connectionId: string, seriesId: string, token?: string | null) { return this.getObject(`${connectionId}/series/${seriesId}`, token); }
  updateSeries(connectionId: string, seriesId: string, body: MigrationSeriesPatchRequest, token?: string | null) { return this.patchObject(`${connectionId}/series/${seriesId}`, body, token); }
  activateSeries(connectionId: string, seriesId: string, body: MigrationSeriesOperationRequest, token?: string | null) { return this.postObject(`${connectionId}/series/${seriesId}/activate`, body, token); }
  archiveSeries(connectionId: string, seriesId: string, body: MigrationSeriesOperationRequest, token?: string | null) { return this.postObject(`${connectionId}/series/${seriesId}/archive`, body, token); }
  restoreSeries(connectionId: string, seriesId: string, body: MigrationSeriesOperationRequest, token?: string | null) { return this.postObject(`${connectionId}/series/${seriesId}/restore`, body, token); }
  compareSeries(connectionId: string, sourceSeriesId: string, targetSeriesId: string, token?: string | null) { return this.getObject(`${connectionId}/series/${sourceSeriesId}/compare/${targetSeriesId}`, token); }
  rebaseSeries(connectionId: string, sourceSeriesId: string, body: MigrationSeriesOperationRequest, token?: string | null) { return this.postObject(`${connectionId}/series/${sourceSeriesId}/rebase`, body, token); }
  mergeSeries(connectionId: string, sourceSeriesId: string, body: MigrationSeriesOperationRequest, token?: string | null) { return this.postObject(`${connectionId}/series/${sourceSeriesId}/merge`, body, token); }
  simulateSeries(connectionId: string, seriesId: string, body: MigrationSimulationRequest, token?: string | null) { return this.postObject(`${connectionId}/series/${seriesId}/simulate`, body, token); }

  diagnostics(connectionId: string, token?: string | null) { return this.getObject(`${connectionId}/admin/diagnostics`, token); }
  conflictDiff(connectionId: string, migrationId: string, token?: string | null) { return this.getObject(`${connectionId}/${migrationId}/conflict-diff`, token); }
  explainConflicts(connectionId: string, migrationId: string, body: MigrationExplainConflictsRequest, token?: string | null) { return this.postObject(`${connectionId}/${migrationId}/explain-conflicts`, body, token); }
  split(connectionId: string, migrationId: string, body: MigrationSplitRequest, token?: string | null) { return this.postObject(`${connectionId}/${migrationId}/split`, body, token); }
  suggestRenameResolution(connectionId: string, migrationId: string, body: MigrationSuggestRenameResolutionRequest, token?: string | null) { return this.postObject(`${connectionId}/${migrationId}/suggest-rename-resolution`, body, token); }

  classifyFailure(failure: ApiFailure): MigrationFailureType {
    const code = domainCode(failure)?.toLowerCase();
    if (failure.meta.status === 422) return "validation";
    if (code && MIGRATION_ERROR_CODES.has(code)) return code as MigrationFailureType;
    if (failure.meta.status === 404) return code === "connection_not_found" ? "connection_not_found" : "not_found";
    return "unknown";
  }

  private getObject(path: string, token?: string | null): Promise<ApiResult<MigrationApiObject>> { return this.client.request<MigrationApiObject>(`${MIGRATIONS_BASE}/${path}`, { token, auth: true }); }
  private getList(path: string, token?: string | null): Promise<ApiResult<MigrationApiList>> { return this.client.request<MigrationApiList>(`${MIGRATIONS_BASE}/${path}`, { token, auth: true }); }
  private postObject(path: string, body: MigrationApiObject, token?: string | null) { return this.client.request<MigrationApiObject>(`${MIGRATIONS_BASE}/${path}`, { method: "POST", body, token, auth: true }); }
  private patchObject(path: string, body: MigrationApiObject, token?: string | null) { return this.client.request<MigrationApiObject>(`${MIGRATIONS_BASE}/${path}`, { method: "PATCH", body, token, auth: true }); }
  private putObject(path: string, body: MigrationApiObject, token?: string | null) { return this.client.request<MigrationApiObject>(`${MIGRATIONS_BASE}/${path}`, { method: "PUT", body, token, auth: true }); }
}

function query(params: Record<string, unknown>): string {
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
  "migration_safety_checks_required",
]);

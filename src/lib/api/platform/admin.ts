import type { ApiClient } from "../client";
import type {
  AdminAiCreditBalance,
  AdminAiCreditDeductRequest,
  AdminAiCreditDeductResponse,
  AdminAiCreditGrantRequest,
  AdminAiCreditGrantResponse,
  AdminApiKeysResponse,
  AdminAuditParams,
  AdminAuditResponse,
  AdminBulkBanRequest,
  AdminBulkBanResponse,
  AdminBulkTierRequest,
  AdminBulkTierResponse,
  AdminConnection,
  AdminDeleteConnectionRequest,
  AdminDeleteConnectionResponse,
  AdminDeleteUserRequest,
  AdminDeleteUserResponse,
  AdminDeleteWorkspaceRequest,
  AdminDeleteWorkspaceResponse,
  AdminDiagnosticsCheck,
  AdminDiagnosticsOverview,
  AdminExportUserResponse,
  AdminExportWorkspaceResponse,
  AdminFeatureFlagRequest,
  AdminFeatureFlagResponse,
  AdminForceApplyMigrationResponse,
  AdminImpersonateUserResponse,
  AdminInvoice,
  AdminInvoicesResponse,
  AdminListSystemFlagsRequest,
  AdminMigration,
  AdminMigrationForceApplyRequest,
  AdminMigrationRollbackRequest,
  AdminMigrationRollbackResponse,
  AdminPayment,
  AdminPaymentRefundRequest,
  AdminPaymentRefundResponse,
  AdminPaymentsResponse,
  AdminRateLimitOverrideRequest,
  AdminRateLimitOverrideResponse,
  AdminRecalculateExtensionsRequest,
  AdminRecalculateExtensionsResponse,
  AdminRemoveFeatureFlagResponse,
  AdminRemoveRateLimitOverrideResponse,
  AdminSetSystemFlagRequest,
  AdminSetSystemFlagResponse,
  AdminStatsResponse,
  AdminSubscription,
  AdminSubscriptionCancelRequest,
  AdminSystemFlag,
  AdminSystemFlagValue,
  AdminSystemSetting,
  AdminSystemSettingSetRequest,
  AdminSystemSettingSetResponse,
  AdminTempUserCreateRequest,
  AdminTempUserCreateResponse,
  AdminTempUsersResponse,
  AdminTierUpdateRequest,
  AdminTierUpdateResponse,
  AdminToggleBanRequest,
  AdminToggleBanResponse,
  AdminTransferWorkspaceRequest,
  AdminTransferWorkspaceResponse,
  AdminUnlockConnectionResponse,
  AdminUser,
  AdminUserListParams,
  AdminUsersResponse,
  AdminVerifyUserResponse,
  AdminWorkspace,
} from "../types";

const ADMIN_BASE = "/admin";

export interface AdminPaginationParams {
  limit?: number;
  offset?: number;
}

export class AdminApi {
  constructor(private readonly client: ApiClient) {}

  listUsers(params: AdminUserListParams = {}, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminUsersResponse>(`/users${query(params)}`, "GET", token, signal);
  }

  getUser(targetUserId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminUser>(
      `/users/${encodeURIComponent(targetUserId)}`,
      "GET",
      token,
      signal
    );
  }

  updateUserTier(
    targetUserId: string,
    body: AdminTierUpdateRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<AdminTierUpdateResponse>(
      `/users/${encodeURIComponent(targetUserId)}/tier`,
      "PATCH",
      token,
      signal,
      body
    );
  }

  toggleUserBan(
    targetUserId: string,
    body: AdminToggleBanRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<AdminToggleBanResponse>(
      `/users/${encodeURIComponent(targetUserId)}/ban`,
      "PATCH",
      token,
      signal,
      body
    );
  }

  verifyUser(targetUserId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminVerifyUserResponse>(
      `/users/${encodeURIComponent(targetUserId)}/verify`,
      "PATCH",
      token,
      signal
    );
  }

  deleteUser(
    targetUserId: string,
    body: AdminDeleteUserRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<AdminDeleteUserResponse>(
      `/users/${encodeURIComponent(targetUserId)}`,
      "DELETE",
      token,
      signal,
      body
    );
  }

  listUserApiKeys(targetUserId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminApiKeysResponse>(
      `/users/${encodeURIComponent(targetUserId)}/api-keys`,
      "GET",
      token,
      signal
    );
  }

  revokeUserApiKey(
    targetUserId: string,
    keyId: string,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<{ revoked: true }>(
      `/users/${encodeURIComponent(targetUserId)}/api-keys/${encodeURIComponent(keyId)}`,
      "DELETE",
      token,
      signal
    );
  }

  impersonateUser(targetUserId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminImpersonateUserResponse>(
      `/users/${encodeURIComponent(targetUserId)}/impersonate`,
      "POST",
      token,
      signal
    );
  }

  exportUser(userId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminExportUserResponse>(
      `/users/${encodeURIComponent(userId)}/export`,
      "GET",
      token,
      signal
    );
  }

  listTempUsers(params: AdminPaginationParams = {}, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminTempUsersResponse>(`/temp-users${query(params)}`, "GET", token, signal);
  }

  createTempUser(body: AdminTempUserCreateRequest, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminTempUserCreateResponse>(
      "/temp-users",
      "POST",
      token,
      signal,
      body,
      [201]
    );
  }

  deleteTempUser(tempUserId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminDeleteUserResponse>(
      `/temp-users/${encodeURIComponent(tempUserId)}`,
      "DELETE",
      token,
      signal
    );
  }

  getWorkspace(workspaceId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminWorkspace>(
      `/workspaces/${encodeURIComponent(workspaceId)}`,
      "GET",
      token,
      signal
    );
  }

  deleteWorkspace(
    workspaceId: string,
    body: AdminDeleteWorkspaceRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<AdminDeleteWorkspaceResponse>(
      `/workspaces/${encodeURIComponent(workspaceId)}`,
      "DELETE",
      token,
      signal,
      body
    );
  }

  transferWorkspace(
    workspaceId: string,
    body: AdminTransferWorkspaceRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<AdminTransferWorkspaceResponse>(
      `/workspaces/${encodeURIComponent(workspaceId)}/transfer`,
      "POST",
      token,
      signal,
      body
    );
  }

  exportWorkspace(workspaceId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminExportWorkspaceResponse>(
      `/workspaces/${encodeURIComponent(workspaceId)}/export`,
      "GET",
      token,
      signal
    );
  }

  getWorkspaceAiCredits(workspaceId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminAiCreditBalance>(
      `/workspaces/${encodeURIComponent(workspaceId)}/ai-credits`,
      "GET",
      token,
      signal
    );
  }

  grantWorkspaceAiCredits(
    workspaceId: string,
    body: AdminAiCreditGrantRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<AdminAiCreditGrantResponse>(
      `/workspaces/${encodeURIComponent(workspaceId)}/ai-credits/grant`,
      "POST",
      token,
      signal,
      body,
      [201]
    );
  }

  deductWorkspaceAiCredits(
    workspaceId: string,
    body: AdminAiCreditDeductRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<AdminAiCreditDeductResponse>(
      `/workspaces/${encodeURIComponent(workspaceId)}/ai-credits/deduct`,
      "POST",
      token,
      signal,
      body,
      [201]
    );
  }

  getWorkspaceSubscription(workspaceId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminSubscription>(
      `/workspaces/${encodeURIComponent(workspaceId)}/subscription`,
      "GET",
      token,
      signal
    );
  }

  cancelWorkspaceSubscription(
    workspaceId: string,
    body: AdminSubscriptionCancelRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<void>(
      `/workspaces/${encodeURIComponent(workspaceId)}/subscription`,
      "DELETE",
      token,
      signal,
      body,
      [204]
    );
  }

  getConnection(connectionId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminConnection>(
      `/connections/${encodeURIComponent(connectionId)}`,
      "GET",
      token,
      signal
    );
  }

  deleteConnection(
    connectionId: string,
    body: AdminDeleteConnectionRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<AdminDeleteConnectionResponse>(
      `/connections/${encodeURIComponent(connectionId)}`,
      "DELETE",
      token,
      signal,
      body
    );
  }

  unlockConnection(connectionId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminUnlockConnectionResponse>(
      `/connections/${encodeURIComponent(connectionId)}/unlock`,
      "POST",
      token,
      signal
    );
  }

  getMigration(migrationId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminMigration>(
      `/migrations/${encodeURIComponent(migrationId)}`,
      "GET",
      token,
      signal
    );
  }

  rollbackMigration(
    migrationId: string,
    body: AdminMigrationRollbackRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<AdminMigrationRollbackResponse>(
      `/migrations/${encodeURIComponent(migrationId)}/rollback`,
      "POST",
      token,
      signal,
      body
    );
  }

  forceApplyMigration(
    migrationId: string,
    body: AdminMigrationForceApplyRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<AdminForceApplyMigrationResponse>(
      `/migrations/${encodeURIComponent(migrationId)}/force-apply`,
      "POST",
      token,
      signal,
      body
    );
  }

  listInvoices(params: AdminPaginationParams = {}, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminInvoicesResponse>(`/invoices${query(params)}`, "GET", token, signal);
  }

  getInvoice(invoiceId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminInvoice>(
      `/invoices/${encodeURIComponent(invoiceId)}`,
      "GET",
      token,
      signal
    );
  }

  listPayments(params: AdminPaginationParams = {}, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminPaymentsResponse>(`/payments${query(params)}`, "GET", token, signal);
  }

  getPayment(paymentId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminPayment>(
      `/payments/${encodeURIComponent(paymentId)}`,
      "GET",
      token,
      signal
    );
  }

  refundPayment(
    paymentId: string,
    body: AdminPaymentRefundRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<AdminPaymentRefundResponse>(
      `/payments/${encodeURIComponent(paymentId)}/refund`,
      "POST",
      token,
      signal,
      body
    );
  }

  listAuditLogs(params: AdminAuditParams = {}, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminAuditResponse>(`/audit${query(params)}`, "GET", token, signal);
  }

  getStats(token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminStatsResponse>("/stats", "GET", token, signal);
  }

  runDiagnostics(token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminDiagnosticsOverview>("/diagnostics", "GET", token, signal);
  }

  runDiagnosticCheck(checkId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminDiagnosticsCheck>(
      `/diagnostics/${encodeURIComponent(checkId)}`,
      "GET",
      token,
      signal
    );
  }

  setFeatureFlag(body: AdminFeatureFlagRequest, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminFeatureFlagResponse>("/flags", "POST", token, signal, body);
  }

  removeFeatureFlag(
    flagName: string,
    targetUserId: string,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<AdminRemoveFeatureFlagResponse>(
      `/flags/${encodeURIComponent(flagName)}/${encodeURIComponent(targetUserId)}`,
      "DELETE",
      token,
      signal
    );
  }

  getSystemFlag(flagName: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminSystemFlag>(
      `/system-flags/${encodeURIComponent(flagName)}`,
      "GET",
      token,
      signal
    );
  }

  setSystemFlag(body: AdminSetSystemFlagRequest, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminSetSystemFlagResponse>(
      "/system-flags",
      "POST",
      token,
      signal,
      body,
      [201]
    );
  }

  listSystemFlags(body: AdminListSystemFlagsRequest, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminSystemFlagValue[]>("/system-flags/list", "POST", token, signal, body);
  }

  setUserRateLimit(
    userId: string,
    body: AdminRateLimitOverrideRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<AdminRateLimitOverrideResponse>(
      `/users/${encodeURIComponent(userId)}/rate-limits`,
      "POST",
      token,
      signal,
      body,
      [201]
    );
  }

  removeUserRateLimit(
    userId: string,
    endpointPattern: string,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<AdminRemoveRateLimitOverrideResponse>(
      `/users/${encodeURIComponent(userId)}/rate-limits/${encodeURIComponent(endpointPattern)}`,
      "DELETE",
      token,
      signal
    );
  }

  bulkBanUsers(body: AdminBulkBanRequest, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminBulkBanResponse>("/users/bulk/ban", "POST", token, signal, body);
  }

  bulkUpdateUserTier(body: AdminBulkTierRequest, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminBulkTierResponse>("/users/bulk/tier", "POST", token, signal, body);
  }

  getSystemSetting(key: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<AdminSystemSetting>(
      `/system-settings/${encodeURIComponent(key)}`,
      "GET",
      token,
      signal
    );
  }

  setSystemSetting(
    key: string,
    body: AdminSystemSettingSetRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<AdminSystemSettingSetResponse>(
      `/system-settings/${encodeURIComponent(key)}`,
      "POST",
      token,
      signal,
      body,
      [201]
    );
  }

  recalculateExtensions(
    body: AdminRecalculateExtensionsRequest = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<AdminRecalculateExtensionsResponse>(
      "/extensions/recalculate",
      "POST",
      token,
      signal,
      body
    );
  }

  private authed<T>(
    path: string,
    method: "GET" | "POST" | "PATCH" | "DELETE",
    token?: string | null,
    signal?: AbortSignal,
    body?: unknown,
    expectedStatuses: readonly number[] = [200]
  ) {
    return this.client.request<T>(`${ADMIN_BASE}${path}`, {
      method,
      body,
      token,
      auth: token === undefined,
      signal,
      expectedStatuses,
    });
  }
}

function query(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params) as Array<
    [string, string | number | boolean | null | undefined]
  >) {
    if (value !== undefined && value !== null) search.set(key, String(value));
  }
  const value = search.toString();
  return value ? `?${value}` : "";
}

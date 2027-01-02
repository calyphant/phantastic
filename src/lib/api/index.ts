// The only public surface of the API layer. Generated code is imported nowhere else (lint enforces it).
export {
  ApiError,
  errorEnvelope,
  fieldErrorsOf,
  isApiError,
  nextActionsOf,
  roleRefusalOf,
  toApiError,
  type FieldError,
  type NextAction,
} from "./errors";
// Request-body schemas for forms (decision D4), added as each form is built.
export {
  zAccessRequestBody,
  zCreateShareLinkRequest,
  zInviteRequest,
  zRenameWorkspaceRequest,
  zUpdateSubdomainRequest,
  zUpdateWorkspaceDefaultSchemaRequest,
  zCreateApiKeyRequest,
  zDiffAgainstSqlRequest,
  zDiffMigrationRequest,
  zDiffRequestPayload,
  zChangePasswordRequest,
  zCreateWorkspaceRequest,
  zEmailChangeConfirmRequest,
  zEmailChangeRequest,
  zLoginRequest,
  zPasswordResetConfirm,
  zPasswordResetRequest,
  zRegisterRequest,
  zResendVerificationRequest,
  zUpdateProfileRequest,
  zVerifyEmailRequest,
} from "./generated/zod.gen";
export { apiBase } from "./config";
export { publicClient } from "./public";
export { createApiClient, type Client } from "./client";
export {
  ACCOUNT,
  WORKSPACE_HEADER,
  expiryCookie,
  isWorkspaceId,
  scopeKey,
  workspace,
  type Scope,
} from "./scope";
export {
  GUEST_SESSION_ENDED,
  IMPERSONATION_ENDED,
  IMPERSONATION_NO_WORKSPACE,
  REFRESH_REQUIRED,
  SESSION_ENDED,
  SUPPORT_SESSION_ENDED,
} from "./proxy-fetch";
export { newIdempotencyKey } from "./idempotency";
export { redeemShareLink, type ShareRedemption } from "./share";
export {
  browserClient,
  closeSupportSession,
  enterWorkspace,
  keepSessionFresh,
  leaveWorkspace,
  onImpersonationEnded,
  onNetworkFailure,
  onRoleRefused,
  onSessionEnded,
  onWorkspaceLeft,
  openShareLink,
  setOfflineGate,
  signIn,
  signOut,
  stopImpersonation,
  type OfflineGate,
  type ShareAccess,
} from "./browser";
export * from "./auth";
export * from "./staff";
export * from "./connections";
export * from "./teams";
export * from "./billing";
export * from "./backups";
export * from "./backups-refusal";
export * from "./audit";
export * from "./support-access";
export * from "./users";
export * from "./notifications";
export * from "./migrations";
export * from "./migrations-series";
export * from "./migrations-promotion";
export * from "./schema";
export * from "./schema-writes";
export * from "./schema-refusal";
export * from "./migration-refusal";
export * from "./schema-intelligence";
export * from "./extensions";
export * from "./tables";
export * from "./import";
export * from "./query";
export * from "./query-refusal";
export * from "./ai";
export * from "./ai-refusal";
export * from "./monitoring";
export * from "./monitoring-refusal";
export type {
  InsufficientRoleDetail,
  AdoptDriftRequest,
  AdoptDriftResponse,
  ApplyMode,
  ApplyWindowCreateRequest,
  ApplyWindowDeleteResponse,
  ApprovalSnapshotView,
  ApplyWindowListResponse,
  ApplyWindowResponse,
  ApplyWindowUpdateRequest,
  BackupStatus,
  DisableRequest,
  EnableRequest,
  DropEnumBody,
  RenameEnumValueBody,
  AddEnumValueBody,
  CreateEnumBody,
  DropSequenceBody,
  AlterSequenceBody,
  CreateSequenceBody,
  RoleInfo,
  RevokePrivilegeBody,
  GrantPrivilegeBody,
  CreatePolicyBody,
  AlterPolicyBody,
  DropPolicyBody,
  PolicyMode,
  CreateTableBody,
  CreateTableRlsDefinition,
  ForeignKeyDefinition,
  UniqueConstraintDefinition,
  TableCheckConstraintDefinition,
  DropTriggerBody,
  AlterTriggerBody,
  CreateTriggerBody,
  DropTableBody,
  RenameTableBody,
  RlsBody,
  RenameForeignKeyBody,
  AlterForeignKeyBody,
  AddForeignKeyBody,
  ColumnCheckConstraint,
  CheckOperator,
  DropConstraintBody,
  AddCheckConstraintBody,
  AddUniqueConstraintBody,
  AddPrimaryKeyBody,
  IndexDefinition,
  DropIndexBody,
  RenameIndexBody,
  CreateIndexBody,
  SetCommentBody,
  DropColumnBody,
  AlterColumnBody,
  AddColumnBody,
  ColumnDefinition,
  ColumnTypeEntry,
  ConfirmationChallengeWarning,
  ConfirmationDetail,
  ConnectionLifecycleState,
  ConnectionResponse,
  ConnectionStatus,
  ConflictEdgeResponse,
  ConflictReportView,
  DiffJobStatus,
  DriftStatusResponse,
  ForceApplyAuditListResponse,
  ForceApplyAuditResponse,
  GovernancePolicyReadResponse,
  GovernanceRetentionUpdateRequest,
  GovernanceRetentionUpdateResponse,
  GovernancePolicyResponse,
  GovernancePolicyUpdateRequest,
  MessageWarning,
  MigrationResponse,
  MigrationRiskLevel,
  MigrationRolloutDiagnosticsResponse,
  MigrationSeriesActivateResponse,
  MigrationSeriesMigrationResponse,
  PlanCode,
  PolicyCommand,
  PolicyDefinition,
  PolicyExpressionInput,
  PolicyExpressionOperator,
  PolicyOperand,
  JsonValue,
  PlanLimits,
  RestoreJobResponse,
  RestoreReconcileSeverity,
  RestoreSessionState,
  RewindApprovalRoleMinimum,
  RiskLevel,
  SchemaChangeApplyResponse,
  SchemaChangeResponseStatus,
  SchemaChangeResult,
  SeriesSimulationResponse,
  SqlRedactionPolicyInput,
  SqlPreviewResponse,
  WorkspaceRole,
} from "./generated/types.gen";
export {
  readSse,
  STREAM_ERROR,
  STREAM_MALFORMED,
  STREAM_TORN,
  type SseEvent,
  type SseMessage,
  type SseStream,
} from "./sse";
export {
  parseServerMessage,
  PONG,
  type ParsedServerMessage,
  type UiToastMeta,
  type WorkspaceClientFrame,
  type WorkspaceEvent,
  type WorkspaceEventName,
} from "./realtime";
export { refreshSession } from "./session-refresh";

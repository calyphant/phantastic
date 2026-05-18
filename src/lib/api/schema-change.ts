import type {
  ApiFailure,
  ApplyLeaseState,
  CanonicalSchemaChangeResult,
  ImportSchemaChangeOffer,
  ObjectSchemaEpoch,
  SchemaChangeAffectedObject,
  SchemaChangeConflict,
  SchemaChangeControllerState,
  SchemaChangeDisposition,
  SchemaChangeNextAction,
  SchemaChangeRiskLevel,
  SchemaChangeStatus,
  SchemaChangeWarning,
  VisualMigrationContractResponse,
  VisualMigrationEpochMetadata,
  VisualMigrationEpochState,
  VisualMigrationViewModel,
} from "./types";

const schemaChangeStatuses = new Set<SchemaChangeStatus>([
  "applied",
  "pending",
  "queued",
  "blocked",
  "dependency-missing",
  "needs-review",
  "failed",
  "applying",
  "refresh-needed",
]);

const notAppliedStatuses = new Set<SchemaChangeStatus>([
  "pending",
  "queued",
  "blocked",
  "dependency-missing",
  "needs-review",
  "failed",
  "applying",
  "refresh-needed",
]);

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asStatus(value: unknown): SchemaChangeStatus | null {
  return typeof value === "string" && schemaChangeStatuses.has(value as SchemaChangeStatus)
    ? (value as SchemaChangeStatus)
    : null;
}

function compactStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}

function compactRecords<T>(value: unknown): T[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is T => asRecord(item) !== null);
}

function asSqlArray(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return compactStrings(value);
}

function normalizeWarning(item: unknown): SchemaChangeWarning | null {
  if (typeof item === "string") return { code: item, message: item };

  const record = asRecord(item);
  if (!record) return null;

  const code = asString(record.code) ?? asString(record.type) ?? asString(record.warning);
  if (!code) return null;

  return { ...record, code } as SchemaChangeWarning;
}

function normalizeNextAction(item: unknown): SchemaChangeNextAction | null {
  const record = asRecord(item);
  if (!record) return null;

  const code = asString(record.code) ?? asString(record.action);
  if (!code) return null;

  return { ...record, code } as SchemaChangeNextAction;
}

function normalizeEpochMetadata(value: unknown): VisualMigrationEpochMetadata | null {
  const record = asRecord(value);
  if (!record) return null;

  return {
    schema_epoch: asNumber(record.schema_epoch),
    object_schema_epochs: compactRecords<ObjectSchemaEpoch>(record.object_schema_epochs),
    pending_schema_changes: compactRecords<Record<string, unknown>>(record.pending_schema_changes),
  };
}

function isReviewCode(value: unknown): boolean {
  const code = asString(value)?.toLowerCase();
  return code != null && (code.includes("review") || code.includes("approval"));
}

export function extractCanonicalWarnings(
  response: VisualMigrationContractResponse | null | undefined
): SchemaChangeWarning[] {
  if (!response) return [];
  const warningValues = Array.isArray(response.warnings) ? response.warnings : [];
  const healthChecks = Array.isArray(response.health_checks) ? response.health_checks : [];
  return [...warningValues, ...healthChecks]
    .map(normalizeWarning)
    .filter((warning): warning is SchemaChangeWarning => warning !== null);
}

export function extractNextActions(
  response: VisualMigrationContractResponse | null | undefined
): SchemaChangeNextAction[] {
  if (!response) return [];
  return (Array.isArray(response.next_actions) ? response.next_actions : [])
    .map(normalizeNextAction)
    .filter((action): action is SchemaChangeNextAction => action !== null);
}

export function extractConfirmationToken(
  response: VisualMigrationContractResponse | null | undefined
): string | null {
  if (!response) return null;

  const topLevelToken = asString(response.confirm_token);
  if (topLevelToken) return topLevelToken;

  for (const warning of extractCanonicalWarnings(response)) {
    if (warning.code !== "CONFIRMATION_CHALLENGE") continue;
    const token = asString((warning as Record<string, unknown>).confirm_token);
    if (token) return token;
  }

  return null;
}

export function isConfirmationRequiredSchemaChange(
  response: VisualMigrationContractResponse | null | undefined
): boolean {
  if (!response) return false;
  return (
    response.requires_confirmation === true ||
    response.code === "CONFIRMATION_REQUIRED" ||
    extractCanonicalWarnings(response).some((warning) => warning.code === "CONFIRMATION_CHALLENGE")
  );
}

export function isReviewRequiredSchemaChange(
  response: VisualMigrationContractResponse | null | undefined
): boolean {
  if (!response) return false;
  return (
    response.status === "needs-review" ||
    response.apply_mode === "review_required" ||
    isReviewCode(response.code) ||
    extractCanonicalWarnings(response).some((warning) => isReviewCode(warning.code)) ||
    extractNextActions(response).some((action) => isReviewCode(action.code))
  );
}

export function extractEpochState(
  response: VisualMigrationContractResponse | null | undefined
): VisualMigrationEpochState {
  const record = response ?? {};
  return {
    schema_epoch: asNumber(record.schema_epoch),
    object_schema_epochs: compactRecords<ObjectSchemaEpoch>(record.object_schema_epochs),
    current_schema_epoch: asNumber(record.current_schema_epoch),
    client_schema_epoch: asNumber(record.client_schema_epoch),
    current_table_epoch: asNumber(record.current_table_epoch),
    client_table_epoch: asNumber(record.client_table_epoch),
    changed_columns: compactStrings(record.changed_columns),
    affected_columns: compactStrings(record.affected_columns),
    changed_objects: compactRecords<SchemaChangeAffectedObject>(record.changed_objects),
    stale_scope: asString(record.stale_scope),
    schema_epoch_metadata: normalizeEpochMetadata(record.schema_epoch_metadata),
  };
}

export function isStaleSchemaResponse(
  response: VisualMigrationContractResponse | null | undefined
): boolean {
  if (!response) return false;
  return response.code === "STALE_SCHEMA" || response.status === "refresh-needed";
}

export function staleSchemaResponseFromFailure(
  failure: ApiFailure
): VisualMigrationContractResponse | null {
  const detail = asRecord(failure.error.detail);
  const fallback: VisualMigrationContractResponse = {
    code: failure.error.code,
    status: asStatus(detail?.status) ?? undefined,
    message: failure.error.error,
    ...(detail ?? {}),
  };
  return isStaleSchemaResponse(fallback) ? fallback : null;
}

export function mustNotTreatAsAppliedSchemaChange(
  response: VisualMigrationContractResponse | null | undefined
): boolean {
  if (!response) return false;
  const status = asStatus(response.status);
  return status != null && notAppliedStatuses.has(status);
}

export function isAppliedSchemaChange(
  response: VisualMigrationContractResponse | null | undefined
): boolean {
  if (!response || mustNotTreatAsAppliedSchemaChange(response)) return false;
  return response.status === "applied" || response.applied === true;
}

export function isBlockedSchemaChange(
  response: VisualMigrationContractResponse | null | undefined
): boolean {
  if (!response) return false;
  return (
    response.status === "blocked" ||
    response.status === "dependency-missing" ||
    response.status === "failed" ||
    response.status === "refresh-needed" ||
    response.error != null
  );
}

export function isQueuedOrApplying(
  response: VisualMigrationContractResponse | null | undefined
): boolean {
  if (!response) return false;
  if (response.status === "queued" || response.status === "applying") return true;
  const lease = asRecord(response.apply_lease_state);
  return asBoolean(lease?.applying) === true;
}

export function normalizeSchemaChangeResponse(
  response: VisualMigrationContractResponse | null | undefined
): CanonicalSchemaChangeResult {
  const record = response ?? {};
  const warnings = extractCanonicalWarnings(record);
  const confirmToken = extractConfirmationToken(record);
  const epochs = extractEpochState(record);

  return {
    status: asStatus(record.status),
    code: asString(record.code),
    message: asString(record.message),
    sql: asSqlArray(record.sql),
    dry_run: asBoolean(record.dry_run),
    error: asString(record.error),
    migration_id: asString(record.migration_id),
    migration_version: asString(record.migration_version) ?? asString(record.version),
    migration_label: asString(record.migration_label) ?? asString(record.label),
    parent_id: asString(record.parent_id),
    series_id: asString(record.series_id),
    pending_predecessor_count: asNumber(record.pending_predecessor_count),
    affected_objects: compactRecords<SchemaChangeAffectedObject>(record.affected_objects),
    risk_level: asString(record.risk_level) as SchemaChangeRiskLevel | null,
    risk_reasons: compactStrings(record.risk_reasons),
    conflicts: compactRecords<SchemaChangeConflict>(record.conflicts),
    warnings,
    next_actions: extractNextActions(record),
    apply_lease_state: asRecord(record.apply_lease_state) as ApplyLeaseState | null,
    requires_confirmation: isConfirmationRequiredSchemaChange(record),
    confirm_token: confirmToken,
    extensions_required: compactStrings(record.extensions_required),
    applied: asBoolean(record.applied),
    epochs,
    required_schema_changes: compactRecords<ImportSchemaChangeOffer>(
      record.required_schema_changes
    ),
    optional_schema_changes: compactRecords<ImportSchemaChangeOffer>(
      record.optional_schema_changes
    ),
    advisory_conflict_explanation: asString(record.advisory_conflict_explanation),
    advisory_only: asBoolean(record.advisory_only),
    parser_fallback_objects: compactRecords<SchemaChangeAffectedObject>(
      record.parser_fallback_objects
    ),
  };
}

function schemaChangeDisposition(normalized: CanonicalSchemaChangeResult): SchemaChangeDisposition {
  if (
    normalized.status === "applied" ||
    (normalized.status === null && normalized.applied === true)
  )
    return "applied";
  if (normalized.status === "pending") return "pending";
  if (normalized.status === "queued") return "queued";
  if (normalized.status === "needs-review") return "needs-review";
  if (normalized.status === "blocked" || normalized.status === "dependency-missing")
    return "blocked";
  if (normalized.status === "applying") return "applying";
  if (normalized.status === "failed") return "failed";
  if (normalized.status === "refresh-needed") return "refresh-needed";
  if (normalized.dry_run === true) return "preview";
  if (normalized.migration_id) return "registered";
  return "empty";
}

export function toVisualMigrationViewModel(
  response: VisualMigrationContractResponse | null | undefined
): VisualMigrationViewModel {
  const normalized = normalizeSchemaChangeResponse(response);
  const record = response ?? {};
  const epochs = normalized.epochs;
  const mustNotTreatAsApplied = mustNotTreatAsAppliedSchemaChange(record);
  const applied = isAppliedSchemaChange(record);
  const queuedOrApplying = isQueuedOrApplying(record);
  const blocked = isBlockedSchemaChange(record);
  const reviewRequired = isReviewRequiredSchemaChange(record);
  const shouldRender = hasRenderableSchemaChangeState(record);

  return {
    status: normalized.status,
    code: normalized.code,
    message: normalized.message,
    identity: {
      migration_id: normalized.migration_id,
      migration_version: normalized.migration_version,
      migration_label: normalized.migration_label,
      parent_id: normalized.parent_id,
      series_id: normalized.series_id,
      pending_predecessor_count: normalized.pending_predecessor_count,
    },
    sql: normalized.sql,
    dry_run: normalized.dry_run,
    error: normalized.error,
    risk: {
      risk_level: normalized.risk_level,
      risk_reasons: normalized.risk_reasons,
    },
    affected_objects: normalized.affected_objects,
    conflicts: normalized.conflicts,
    warnings: normalized.warnings,
    next_actions: normalized.next_actions,
    lease_state: normalized.apply_lease_state,
    requires_confirmation: normalized.requires_confirmation,
    confirm_token: normalized.confirm_token,
    extensions_required: normalized.extensions_required,
    applied: normalized.applied,
    epochs,
    stale_schema: {
      current_schema_epoch: epochs.current_schema_epoch,
      client_schema_epoch: epochs.client_schema_epoch,
      current_table_epoch: epochs.current_table_epoch,
      client_table_epoch: epochs.client_table_epoch,
      changed_columns: epochs.changed_columns,
      affected_columns: epochs.affected_columns,
      changed_objects: epochs.changed_objects,
      stale_scope: epochs.stale_scope,
    },
    import_offers: {
      required_schema_changes: normalized.required_schema_changes,
      optional_schema_changes: normalized.optional_schema_changes,
    },
    ai_advisory: {
      advisory_conflict_explanation: normalized.advisory_conflict_explanation,
      advisory_only: normalized.advisory_only,
      parser_fallback_objects: normalized.parser_fallback_objects,
    },
    state: {
      is_applied: applied,
      is_blocked: blocked,
      is_queued_or_applying: queuedOrApplying,
      must_not_treat_as_applied: mustNotTreatAsApplied,
      schema_may_have_changed: applied,
      should_render_state: shouldRender,
      requires_review: reviewRequired,
      requires_schema_refresh: isStaleSchemaResponse(record),
    },
  };
}

export function isIdempotentReplaySchemaChange(
  response: VisualMigrationContractResponse | null | undefined
): boolean {
  return response?.code === "IDEMPOTENT_REPLAY";
}

export function hasMigrationIdentity(response: VisualMigrationContractResponse | null | undefined) {
  return normalizeSchemaChangeResponse(response).migration_id !== null;
}

export function hasRenderableSchemaChangeState(
  response: VisualMigrationContractResponse | null | undefined
) {
  if (!response) return false;
  const normalized = normalizeSchemaChangeResponse(response);

  return (
    normalized.status !== null ||
    normalized.code !== null ||
    normalized.message !== null ||
    normalized.error !== null ||
    normalized.migration_id !== null ||
    normalized.warnings.length > 0 ||
    normalized.conflicts.length > 0 ||
    normalized.next_actions.length > 0 ||
    normalized.apply_lease_state !== null ||
    normalized.extensions_required.length > 0 ||
    normalized.required_schema_changes.length > 0 ||
    normalized.optional_schema_changes.length > 0 ||
    normalized.risk_level !== null ||
    normalized.epochs.schema_epoch !== null ||
    normalized.epochs.current_schema_epoch !== null ||
    hasOwn(response, "advisory_conflict_explanation") ||
    hasOwn(response, "parser_fallback_objects")
  );
}

export function createSchemaChangeController(
  response: VisualMigrationContractResponse | null | undefined
): SchemaChangeControllerState {
  const raw = response ?? {};
  const canonical = normalizeSchemaChangeResponse(raw);
  const view = toVisualMigrationViewModel(raw);
  const status = canonical.status;
  const mustNotTreatAsApplied = mustNotTreatAsAppliedSchemaChange(raw);
  const isApplied = isAppliedSchemaChange(raw);
  const isQueuedOrApplyingState = isQueuedOrApplying(raw);
  const isBlocked = isBlockedSchemaChange(raw);
  const requiresReview = isReviewRequiredSchemaChange(raw);
  const requiresSchemaRefresh = isStaleSchemaResponse(raw);
  const isIdempotentReplay = isIdempotentReplaySchemaChange(raw);
  const shouldRender = hasRenderableSchemaChangeState(raw);

  return {
    raw,
    canonical,
    view,
    renderer: "SchemaChangeStatePanel",
    should_render: shouldRender,
    disposition: schemaChangeDisposition(canonical),
    status,
    code: canonical.code,
    migration_id: canonical.migration_id,
    risk_level: canonical.risk_level,
    conflicts: canonical.conflicts,
    warnings: canonical.warnings,
    next_actions: canonical.next_actions,
    requires_confirmation: canonical.requires_confirmation,
    apply_lease_state: canonical.apply_lease_state,
    epochs: canonical.epochs,
    flags: {
      is_applied: isApplied,
      must_not_treat_as_applied: mustNotTreatAsApplied,
      is_registered: canonical.migration_id !== null || isIdempotentReplay,
      is_idempotent_replay: isIdempotentReplay,
      is_blocked: isBlocked,
      is_queued_or_applying: isQueuedOrApplyingState,
      requires_review: requiresReview,
      requires_schema_refresh: requiresSchemaRefresh,
      schema_may_have_changed: isApplied,
    },
  };
}

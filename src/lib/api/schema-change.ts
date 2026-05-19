/**
 * Schema-change decoder contract (canonical source for API-layer normalization).
 *
 * Canonical status vocabulary: applied | pending | queued | blocked | dependency-missing |
 * needs-review | failed | applying | refresh-needed.
 *
 * Alias boundary rule: rollout-era aliases (for example snake_case status names) are accepted
 * only at this wire decoder boundary and must be normalized before reaching callers.
 *
 * Decoder-first requirement: engine APIs must decode/normalize wire payloads in this module
 * before UI/store logic reads status, epoch, conflict, warning, or confirmation state.
 *
 * Failure-classification precedence: shape/contract decode runs before domain failure
 * classification so classifiers operate on canonical statuses and fields.
 *
 * Migration-plan invariants carried through decoded payloads:
 * - Status consistency: `applied` is authoritative; queued/pending/review/blocked/applying
 *   statuses are never treated as applied.
 * - Epoch handling: `schema_epoch` and `object_schema_epochs` are durable apply outputs;
 *   `current_schema_epoch` + `client_schema_epoch` are stale-schema diagnostics.
 * - Confirmation token handling: confirm tokens are opaque challenge values passed through
 *   unchanged and never reinterpreted by frontend policy.
 * - Apply ordering signals: `parent_id`, `series_id`, `pending_predecessor_count`, and
 *   `apply_lease_state` remain backend-authoritative ordering/lease indicators.
 */
import type {
  ApiFailure,
  ApplyLeaseState,
  CanonicalSchemaChangeResult,
  ImportInitResponse,
  ImportReadinessViewModel,
  ImportInitStatus,
  ImportSchemaChangeOffer,
  ObjectSchemaEpoch,
  SchemaChangeAffectedObject,
  SchemaChangeConflict,
  SchemaChangeConflictOption,
  SchemaChangeConfirmationChallenge,
  SchemaChangeControllerState,
  SchemaChangeDisposition,
  SchemaChangeNextAction,
  SchemaChangeResult,
  SchemaChangeRiskLevel,
  SchemaChangeStatus,
  SchemaChangeWarning,
  MigrationApplyAllResult,
  MigrationApplyResult,
  MigrationConflictReport,
  VisualMigrationContractResponse,
  VisualMigrationEpochMetadata,
  VisualMigrationEpochState,
  VisualMigrationViewModel,
} from "./types";

declare const decoderValidatedBrand: unique symbol;
export type DecoderValidated<T> = T & { readonly [decoderValidatedBrand]: "decoder-validated" };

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

// Accept rollout-era snake_case spellings only at the wire boundary so the rest of
// the frontend keeps a single hyphenated schema-change status vocabulary.
const schemaChangeStatusAliases: Readonly<Record<string, SchemaChangeStatus>> = {
  dependency_missing: "dependency-missing",
  needs_review: "needs-review",
  refresh_needed: "refresh-needed",
};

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
  if (typeof value !== "string") return null;
  const aliased = schemaChangeStatusAliases[value];
  if (aliased) return aliased;
  return schemaChangeStatuses.has(value as SchemaChangeStatus)
    ? (value as SchemaChangeStatus)
    : null;
}

function compactStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}

function compactMap<T>(value: unknown, normalize: (item: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  return value.map(normalize).filter((item): item is T => item !== null);
}

function asSqlArray(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return compactStrings(value);
}

function normalizeAffectedObject(item: unknown): SchemaChangeAffectedObject | null {
  const record = asRecord(item);
  if (!record) return null;

  const type = asString(record.type) ?? asString(record.object_type);
  if (!type) return null;

  return {
    ...record,
    type,
    schema_name: asString(record.schema_name),
    table_name: asString(record.table_name),
    name: asString(record.name) ?? asString(record.object_name),
    operation: asString(record.operation),
  };
}

function normalizeWarning(item: unknown): SchemaChangeWarning | null {
  if (typeof item === "string") return { code: item, message: item };

  const record = asRecord(item);
  if (!record) return null;

  const code = asString(record.code) ?? asString(record.type) ?? asString(record.warning);
  if (!code) return null;

  return {
    ...record,
    code,
    message: asString(record.message) ?? undefined,
    extensions: compactStrings(record.extensions),
  };
}

function normalizeConflict(item: unknown): SchemaChangeConflict | null {
  const record = asRecord(item);
  if (!record) return null;

  return {
    ...record,
    code: asString(record.code) ?? undefined,
    severity: asString(record.severity) ?? undefined,
    message: asString(record.message) ?? undefined,
    affected_objects: compactMap(record.affected_objects, normalizeAffectedObject),
    options: compactMap(record.options, normalizeConflictOption),
  };
}

function normalizeConflictOption(item: unknown): SchemaChangeConflictOption | null {
  const record = asRecord(item);
  if (!record) return null;

  const strategy = asString(record.strategy);
  const label = asString(record.label);
  if (!strategy || !label) return null;

  return {
    ...record,
    strategy,
    label,
    message: asString(record.message),
    requires_target_migration: asBoolean(record.requires_target_migration) ?? undefined,
    requires_confirmation: asBoolean(record.requires_confirmation) ?? undefined,
    requires_reason: asBoolean(record.requires_reason) ?? undefined,
    permission_required: asString(record.permission_required),
    disabled_reason: asString(record.disabled_reason),
  };
}

function normalizeNextAction(item: unknown): SchemaChangeNextAction | null {
  const record = asRecord(item);
  if (!record) return null;

  const code = asString(record.code) ?? asString(record.action);
  if (!code) return null;

  return {
    ...record,
    code,
    label: asString(record.label) ?? undefined,
    message: asString(record.message) ?? undefined,
    target: asString(record.target) ?? undefined,
  };
}

function normalizeObjectSchemaEpoch(item: unknown): ObjectSchemaEpoch | null {
  const record = asRecord(item);
  if (!record) return null;

  const schemaName = asString(record.schema_name);
  const objectType = asString(record.object_type);
  const objectName = asString(record.object_name);
  const epoch = asNumber(record.epoch);

  if (!schemaName || !objectType || !objectName || epoch === null) return null;

  return {
    schema_name: schemaName,
    table_name: asString(record.table_name),
    object_type: objectType,
    object_name: objectName,
    epoch,
  };
}

function normalizeApplyLeaseState(value: unknown): ApplyLeaseState | null {
  const record = asRecord(value);
  if (!record) return null;

  const applying = asBoolean(record.applying);
  if (applying === null) return null;

  return {
    ...record,
    applying,
    migration_id: asString(record.migration_id),
    migration_version: asString(record.migration_version),
    migration_label: asString(record.migration_label),
    started_at: asString(record.started_at),
    user_id: asString(record.user_id),
    is_current_migration: asBoolean(record.is_current_migration) ?? undefined,
  };
}

function normalizeSchemaChangeResult(value: unknown): SchemaChangeResult | null {
  const record = asRecord(value);
  if (!record) return null;

  const status = asStatus(record.status);
  if (!status) return null;

  return {
    ...record,
    status,
    code: asString(record.code),
    message: asString(record.message),
    migration_id: asString(record.migration_id),
    migration_version: asString(record.migration_version),
    migration_label: asString(record.migration_label),
    parent_id: asString(record.parent_id),
    series_id: asString(record.series_id),
    sql: asSqlArray(record.sql),
    affected_objects: compactMap(record.affected_objects, normalizeAffectedObject),
    risk_level: asRiskLevel(record.risk_level) ?? undefined,
    risk_reasons: compactStrings(record.risk_reasons),
    conflicts: compactMap(record.conflicts, normalizeConflict),
    warnings: compactMap(record.warnings, normalizeWarning),
    next_actions: compactMap(record.next_actions, normalizeNextAction),
    requires_confirmation: asBoolean(record.requires_confirmation) ?? undefined,
    confirm_token: asString(record.confirm_token),
    confirmation: normalizeConfirmationChallenge(record),
    extensions_required: compactStrings(record.extensions_required),
    applied: asBoolean(record.applied) ?? undefined,
    schema_epoch: asNumber(record.schema_epoch),
    object_schema_epochs: compactMap(record.object_schema_epochs, normalizeObjectSchemaEpoch),
    pending_predecessor_count: asNumber(record.pending_predecessor_count) ?? undefined,
    apply_lease_state: normalizeApplyLeaseState(record.apply_lease_state),
    current_schema_epoch: asNumber(record.current_schema_epoch),
    client_schema_epoch: asNumber(record.client_schema_epoch),
  };
}

export function decodeSchemaMutationContract(
  payload: unknown
): DecoderValidated<SchemaChangeResult> | null {
  const normalized = normalizeSchemaChangeResult(payload);
  return normalized as DecoderValidated<SchemaChangeResult> | null;
}

export function decodeMigrationActionContract(
  payload: unknown
): DecoderValidated<MigrationApplyResult | MigrationApplyAllResult> | null {
  const normalized = normalizeSchemaChangeResult(payload);
  if (!normalized) return null;
  const record = asRecord(payload) ?? {};
  return { ...record, ...normalized } as DecoderValidated<
    MigrationApplyResult | MigrationApplyAllResult
  >;
}

export function decodeConflictReportContract(
  payload: unknown
): DecoderValidated<MigrationConflictReport> | null {
  const record = asRecord(payload);
  if (!record) return null;
  const pending_count = asNumber(record.pending_count);
  const conflicted_count = asNumber(record.conflicted_count);
  const has_divergent_heads = asBoolean(record.has_divergent_heads);
  if (pending_count === null || conflicted_count === null || has_divergent_heads === null) return null;

  return {
    pending_count,
    conflicted_count,
    active_pending_count: asNumber(record.active_pending_count) ?? undefined,
    archived_pending_count: asNumber(record.archived_pending_count) ?? undefined,
    has_divergent_heads,
    divergent_head_versions: compactStrings(record.divergent_head_versions),
    conflicts: compactMap(record.conflicts, (item) => {
      const conflict = asRecord(item);
      if (!conflict) return null;
      const migration_id = asString(conflict.migration_id);
      const migration_version = asString(conflict.migration_version);
      const migration_label = asString(conflict.migration_label);
      const blocker_id = asString(conflict.blocker_id);
      const blocker_version = asString(conflict.blocker_version);
      const blocker_label = asString(conflict.blocker_label);
      const conflict_type = asString(conflict.conflict_type);
      const description = asString(conflict.description);
      if (!migration_id || !migration_version || !migration_label || !blocker_id || !blocker_version || !blocker_label || !conflict_type || !description) return null;
      return {
        migration_id,
        migration_version,
        migration_label,
        blocker_id,
        blocker_version,
        blocker_label,
        conflict_type,
        affected_objects: compactStrings(conflict.affected_objects),
        affected_object_details: compactMap(conflict.affected_object_details, normalizeAffectedObject),
        description,
      };
    }),
    resolution_options: compactStrings(record.resolution_options).filter(
      (option): option is "accept" | "rebase" | "skip" | "squash" =>
        option === "accept" || option === "rebase" || option === "skip" || option === "squash"
    ),
    summary: asString(record.summary) ?? "",
  } as DecoderValidated<MigrationConflictReport>;
}

function normalizeConfirmationChallenge(
  source: Record<string, unknown>
): SchemaChangeConfirmationChallenge | null {
  const candidate = asRecord(source.confirmation) ?? source;
  const required = asBoolean(candidate.required) ?? asBoolean(source.requires_confirmation) ?? false;
  const token = asString(candidate.token) ?? asString(source.confirm_token);
  const reason = asString(candidate.reason);
  const risk_level = asRiskLevel(candidate.risk_level);
  const expires_at = asString(candidate.expires_at);
  const preview_checksum = asString(candidate.preview_checksum);
  const required_phrase = asString(candidate.required_phrase);
  const affected_objects = compactMap(candidate.affected_objects, normalizeAffectedObject);
  const message = asString(candidate.message);
  const action_identity = asString(candidate.action_identity);

  if (
    !required &&
    !token &&
    !reason &&
    !risk_level &&
    !expires_at &&
    !preview_checksum &&
    !required_phrase &&
    affected_objects.length === 0 &&
    !message &&
    !action_identity
  ) {
    return null;
  }

  return {
    ...candidate,
    required,
    token,
    reason,
    risk_level,
    expires_at,
    preview_checksum,
    required_phrase,
    affected_objects,
    message,
    action_identity,
  };
}

export function extractConfirmationChallenge(
  response: VisualMigrationContractResponse | null | undefined
): SchemaChangeConfirmationChallenge | null {
  if (!response) return null;
  return normalizeConfirmationChallenge(response);
}

function normalizeImportSchemaChangeOffer(item: unknown): ImportSchemaChangeOffer | null {
  const record = asRecord(item);
  if (!record) return null;

  const kind = asString(record.kind);
  const blocking = asBoolean(record.blocking);
  if (!kind || blocking === null) return null;

  return {
    ...record,
    kind,
    label: asString(record.label) ?? undefined,
    blocking,
    registration: normalizeSchemaChangeResult(record.registration),
    missing_column_definitions: compactStrings(record.missing_column_definitions),
  };
}

function normalizeImportInitStatus(value: unknown): ImportInitStatus | null {
  return value === "ready_for_chunks" || value === "schema_changes_required" ? value : null;
}

export function toImportReadinessViewModel(
  response: ImportInitResponse | null | undefined
): ImportReadinessViewModel {
  const requiredSchemaChanges = compactMap(
    response?.required_schema_changes,
    normalizeImportSchemaChangeOffer
  );
  const optionalSchemaChanges = compactMap(
    response?.optional_schema_changes,
    normalizeImportSchemaChangeOffer
  );
  const status = normalizeImportInitStatus(response?.status);
  const hasBlockingRequiredSchemaChanges = requiredSchemaChanges.some((offer) => offer.blocking);
  return {
    status,
    schemaChangesRequired:
      status === "schema_changes_required" || hasBlockingRequiredSchemaChanges,
    requiredSchemaChanges,
    optionalSchemaChanges,
    hasBlockingRequiredSchemaChanges,
    schemaEpochMetadata: response?.schema_epoch_metadata ?? null,
  };
}

export function canSendImportChunks(response: ImportInitResponse | null | undefined): boolean {
  const readiness = toImportReadinessViewModel(response);
  return (
    readiness.status === "ready_for_chunks" &&
    readiness.hasBlockingRequiredSchemaChanges === false
  );
}

function normalizeEpochMetadata(value: unknown): VisualMigrationEpochMetadata | null {
  const record = asRecord(value);
  if (!record) return null;

  return {
    schema_epoch: asNumber(record.schema_epoch),
    object_schema_epochs: compactMap(record.object_schema_epochs, normalizeObjectSchemaEpoch),
    pending_schema_changes: compactMap(record.pending_schema_changes, asRecord),
  };
}

function asRiskLevel(value: unknown): SchemaChangeRiskLevel | null {
  const riskLevel = asString(value);
  if (!riskLevel) return null;
  if (riskLevel === "security_sensitive") return "security-sensitive";
  return riskLevel as SchemaChangeRiskLevel;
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
  const confirmation = normalizeConfirmationChallenge(response);
  if (confirmation?.token) return confirmation.token;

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
  const confirmation = normalizeConfirmationChallenge(response);
  return (
    confirmation?.required === true ||
    response.requires_confirmation === true ||
    response.code === "CONFIRMATION_REQUIRED" ||
    extractCanonicalWarnings(response).some((warning) => warning.code === "CONFIRMATION_CHALLENGE")
  );
}

export function isReviewRequiredSchemaChange(
  response: VisualMigrationContractResponse | null | undefined
): boolean {
  if (!response) return false;
  const status = asStatus(response.status);
  return (
    status === "needs-review" ||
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
    object_schema_epochs: compactMap(record.object_schema_epochs, normalizeObjectSchemaEpoch),
    current_schema_epoch: asNumber(record.current_schema_epoch),
    client_schema_epoch: asNumber(record.client_schema_epoch),
    current_table_epoch: asNumber(record.current_table_epoch),
    client_table_epoch: asNumber(record.client_table_epoch),
    changed_columns: compactStrings(record.changed_columns),
    affected_columns: compactStrings(record.affected_columns),
    changed_objects: compactMap(record.changed_objects, normalizeAffectedObject),
    stale_scope: asString(record.stale_scope),
    schema_epoch_metadata: normalizeEpochMetadata(record.schema_epoch_metadata),
  };
}

export function isStaleSchemaResponse(
  response: VisualMigrationContractResponse | null | undefined
): boolean {
  if (!response) return false;
  return response.code === "STALE_SCHEMA" || asStatus(response.status) === "refresh-needed";
}

export function staleSchemaResponseFromFailure(
  failure: ApiFailure
): VisualMigrationContractResponse | null {
  const detail = asRecord(failure.error.detail);
  const fallback: VisualMigrationContractResponse = {
    ...(detail ?? {}),
    code: failure.error.code,
    status: asStatus(detail?.status) ?? undefined,
    message: failure.error.error,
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
  if (!response) return false;
  const status = asStatus(response.status);
  if (mustNotTreatAsAppliedSchemaChange(response)) return false;
  return status === "applied" || response.applied === true;
}

export function isBlockedSchemaChange(
  response: VisualMigrationContractResponse | null | undefined
): boolean {
  if (!response) return false;
  const status = asStatus(response.status);
  return (
    status === "blocked" ||
    status === "dependency-missing" ||
    status === "failed" ||
    status === "refresh-needed" ||
    response.error != null
  );
}

export function isQueuedOrApplying(
  response: VisualMigrationContractResponse | null | undefined
): boolean {
  if (!response) return false;
  const status = asStatus(response.status);
  if (status === "queued" || status === "applying") return true;
  const lease = normalizeApplyLeaseState(response.apply_lease_state);
  return lease?.applying === true;
}

export function normalizeSchemaChangeResponse(
  response: VisualMigrationContractResponse | null | undefined
): CanonicalSchemaChangeResult {
  const record = response ?? {};
  const warnings = extractCanonicalWarnings(record);
  const confirmToken = extractConfirmationToken(record);
  const confirmation = normalizeConfirmationChallenge(record);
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
    affected_objects: compactMap(record.affected_objects, normalizeAffectedObject),
    risk_level: asRiskLevel(record.risk_level),
    risk_reasons: compactStrings(record.risk_reasons),
    conflicts: compactMap(record.conflicts, normalizeConflict),
    warnings,
    next_actions: extractNextActions(record),
    apply_lease_state: normalizeApplyLeaseState(record.apply_lease_state),
    requires_confirmation: isConfirmationRequiredSchemaChange(record),
    confirm_token: confirmToken,
    confirmation,
    extensions_required: compactStrings(record.extensions_required),
    applied: asBoolean(record.applied),
    epochs,
    required_schema_changes: compactMap(
      record.required_schema_changes,
      normalizeImportSchemaChangeOffer
    ),
    optional_schema_changes: compactMap(
      record.optional_schema_changes,
      normalizeImportSchemaChangeOffer
    ),
    advisory_conflict_explanation: asString(record.advisory_conflict_explanation),
    advisory_only: asBoolean(record.advisory_only),
    parser_fallback_objects: compactMap(record.parser_fallback_objects, normalizeAffectedObject),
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
    confirmation: normalized.confirmation,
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

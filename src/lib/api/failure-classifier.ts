import type { ApiFailure } from './types';

export interface FailureClassifierTelemetryEvent {
  scope: string;
  status: number;
  code: string;
  detail: unknown;
  message: string;
}

export type UnknownFailureTelemetryHook = (event: FailureClassifierTelemetryEvent) => void;

let unknownFailureTelemetryHook: UnknownFailureTelemetryHook | null = null;

export function setUnknownFailureTelemetryHook(hook: UnknownFailureTelemetryHook | null): void {
  unknownFailureTelemetryHook = hook;
}

function emitUnknownFailureTelemetry(scope: string, failure: ApiFailure): void {
  unknownFailureTelemetryHook?.({
    scope,
    status: failure.meta.status,
    code: String(failure.error.code ?? ''),
    detail: failure.error.detail,
    message: String(failure.error.error ?? ''),
  });
}

function normalizeErrorCode(code: unknown): string {
  return typeof code === 'string' ? code.toUpperCase() : '';
}

function detailSignals(detail: unknown): string {
  try {
    return JSON.stringify(detail ?? '').toLowerCase();
  } catch {
    return String(detail ?? '').toLowerCase();
  }
}

export function messageTextFallback(detail: unknown, errorMessage: string): string {
  return `${errorMessage} ${detailSignals(detail)}`.toLowerCase();
}

export function classifyMigrationFailure(
  failure: ApiFailure,
  onUnknownScope = 'migrations'
): import('./types').MigrationFailureKind {
  const status = failure.meta.status;
  if (status === 404) return 'not_found';
  if (status === 403) return 'insufficient_privileges';
  if (status === 429) return 'rate_limited';
  if (status === 500) return 'execution_failed';

  const code = normalizeErrorCode(failure.error.code);
  if (code === 'STALE_SCHEMA' || code === 'SCHEMA_EPOCH_STALE') return 'stale_schema';
  if (code === 'REQUIRES_CONFIRMATION' || code === 'CONFIRMATION_REQUIRED') return 'requires_confirmation';
  if (code === 'MIGRATION_CONFLICT' || code === 'CONFLICT') return 'conflict_blocking';
  if (code === 'MIGRATION_ALREADY_APPLIED') return 'already_applied';

  if (status === 400 || status === 409 || status === 422) {
    const structured = detailSignals(failure.error.detail);
    if (structured.includes('apply lease') || structured.includes('currently applying')) return 'apply_lease_active';
    if (structured.includes('parent') || structured.includes('out of order') || structured.includes('predecessor')) return 'apply_order_blocked';
    if (structured.includes('confirm_token') || structured.includes('requires confirmation')) return 'requires_confirmation';
    if (structured.includes('stale_schema') || structured.includes('schema epoch')) return 'stale_schema';
    if (structured.includes('conflict')) return 'conflict_blocking';
    if (structured.includes('syntax')) return 'syntax_invalid';
    if (structured.includes('already applied')) return 'already_applied';
    if (structured.includes('rollback') || structured.includes('down sql') || structured.includes('not applied')) return 'rollback_not_allowed';

    const fallback = messageTextFallback(failure.error.detail, failure.error.error);
    if (fallback.includes('apply lease') || fallback.includes('currently applying')) return 'apply_lease_active';
    if (fallback.includes('parent') || fallback.includes('out of order') || fallback.includes('predecessor')) return 'apply_order_blocked';
    if (fallback.includes('confirm_token') || fallback.includes('requires confirmation')) return 'requires_confirmation';
    if (fallback.includes('stale_schema') || fallback.includes('schema epoch')) return 'stale_schema';
    if (fallback.includes('conflict')) return 'conflict_blocking';
    if (fallback.includes('syntax')) return 'syntax_invalid';
    if (fallback.includes('already applied')) return 'already_applied';
    if (fallback.includes('rollback') || fallback.includes('down sql') || fallback.includes('not applied')) return 'rollback_not_allowed';
    return 'invalid_request';
  }

  emitUnknownFailureTelemetry(onUnknownScope, failure);
  return 'unknown';
}

export function classifySchemaFailure(
  failure: ApiFailure,
  onUnknownScope = 'schema'
): import('./types').SchemaFailureKind {
  const status = failure.meta.status;
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limited';
  if (status === 400 || status === 422) return 'validation_error';

  const code = normalizeErrorCode(failure.error.code);
  if (code === 'READ_ONLY_CONNECTION') return 'read_only';
  if (code === 'TIER_LIMIT_EXCEEDED') return 'tier_limit';
  if (code === 'REQUIRES_CONFIRMATION' || code === 'CONFIRMATION_REQUIRED') return 'requires_confirmation';

  const structured = detailSignals(failure.error.detail);
  if (structured.includes('confirm_token') || structured.includes('requires confirmation')) {
    return 'requires_confirmation';
  }

  const fallback = messageTextFallback(failure.error.detail, failure.error.error);
  if (fallback.includes('confirm_token') || fallback.includes('requires confirmation')) {
    return 'requires_confirmation';
  }

  emitUnknownFailureTelemetry(onUnknownScope, failure);
  return 'unknown';
}

import type { ApplyLeaseState, SignalEvent } from "$lib/api";

const APPLY_LEASE_ACTIVE_STATES = new Set([
  "queued",
  "applying",
  "background",
  "background_apply",
  "background_applied",
  "in_progress",
  "running",
  "active",
]);

export function isApplyLeaseActive(state: ApplyLeaseState | null | undefined): boolean {
  if (!state) return false;
  if (state.applying === true) return true;
  const record = state as Record<string, unknown>;
  const status = typeof record.status === "string" ? record.status.toLowerCase() : null;
  const phase = typeof record.phase === "string" ? record.phase.toLowerCase() : null;
  const mode = typeof record.mode === "string" ? record.mode.toLowerCase() : null;
  return [status, phase, mode].some(
    (value) => value !== null && APPLY_LEASE_ACTIVE_STATES.has(value)
  );
}

export function lifecycleEventDetail(event: Event): SignalEvent | null {
  if (!(event instanceof CustomEvent)) return null;
  const detail = event.detail as SignalEvent | undefined;
  return detail && typeof detail.event === "string" ? detail : null;
}

export function lifecycleMatchesConnection(event: Event, connectionId: string): boolean {
  const detail = lifecycleEventDetail(event);
  if (!detail || !("connection_id" in detail)) return true;
  return detail.connection_id === connectionId;
}

export function shouldRefreshSchemaFromLifecycle(event: Event): boolean {
  const detail = lifecycleEventDetail(event);
  if (!detail) return true;
  if (detail.event === "schema_changed" || detail.event === "table_schema_epoch_changed")
    return true;
  if (detail.event === "migration_applied") return true;
  return "status" in detail && detail.status === "applied";
}

export function shouldPollApplyStatusFromLifecycle(event: Event): boolean {
  const detail = lifecycleEventDetail(event);
  if (!detail) return false;
  if (
    "apply_lease_state" in detail &&
    isApplyLeaseActive(detail.apply_lease_state as ApplyLeaseState | null | undefined)
  )
    return true;
  if (!("event" in detail)) return false;
  if (detail.event === "migration_apply_started") return true;
  if (!("status" in detail) || typeof detail.status !== "string") return false;
  return APPLY_LEASE_ACTIVE_STATES.has(detail.status.toLowerCase());
}

export function isApplyLeaseLifecycle(event: Event): boolean {
  const detail = lifecycleEventDetail(event);
  if (!detail) return false;
  if ("apply_lease_state" in detail && detail.apply_lease_state !== undefined) return true;
  if (!("event" in detail)) return false;
  return (
    detail.event === "migration_apply_started" ||
    detail.event === "migration_applied" ||
    detail.event === "migration_failed" ||
    detail.event === "migration_rolled_back"
  );
}

export function applyLeaseFromLifecycle(event: Event): ApplyLeaseState | null | undefined {
  const detail = lifecycleEventDetail(event);
  if (detail && "apply_lease_state" in detail)
    return detail.apply_lease_state as ApplyLeaseState | null | undefined;
  return undefined;
}

export const schemaLifecycleEventNames = [
  "calyphant:migration_lifecycle",
  "calyphant:schema_changed",
  "calyphant:table_schema_epoch_changed",
] as const;

export function addSchemaLifecycleListeners(listener: EventListener) {
  for (const eventName of schemaLifecycleEventNames) window.addEventListener(eventName, listener);
}

export function removeSchemaLifecycleListeners(listener: EventListener) {
  for (const eventName of schemaLifecycleEventNames)
    window.removeEventListener(eventName, listener);
}

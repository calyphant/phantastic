import type { AiContextPayload, AiSafetyPolicy } from "#lib/api/index.ts";

// Governed context construction and immutable read-only safety policy for AI requests (Phase 7 D19).

/** The assistant never executes SQL or suggests destructive automatic execution. */
export const READ_ONLY_AI_SAFETY = Object.freeze({
  mode: "read_only_assistant",
  allow_execution: false,
  allow_destructive_sql: false,
}) as AiSafetyPolicy;

export const MAX_SAMPLE_ROWS = 20;
export const CONTEXT_SOFT_WARN_BYTES = 50 * 1024;

export const ALLOWED_CONTEXT_KEYS = [
  "sql",
  "schema_snapshot",
  "execution_plan",
  "runtime_metrics",
  "sample_rows",
  "error_payload",
  "table_profile",
  "user_constraints",
] as const satisfies readonly (keyof AiContextPayload)[];

export interface BuiltAiContext {
  payload: AiContextPayload;
  byteEstimate: number;
  truncatedSampleRows: number;
  nearLimit: boolean;
  serializationFailed: boolean;
}

const encoder = new TextEncoder();

function estimateBytes(payload: AiContextPayload): { bytes: number; failed: boolean } {
  try {
    const json = JSON.stringify(payload, (_key, value: unknown) =>
      typeof value === "bigint" ? value.toString() : value
    );
    return { bytes: encoder.encode(json).byteLength, failed: false };
  } catch {
    return { bytes: 0, failed: true };
  }
}

/**
 * Strip keys outside the 8 allowed context fields, cap `sample_rows` at 20, and estimate UTF-8
 * payload size before sending so callers can warn before hitting `413 AI_CONTEXT_TOO_LARGE`.
 */
export function buildAiContext(input: Record<string, unknown>): BuiltAiContext {
  const payload: AiContextPayload = {};
  let truncatedSampleRows = 0;

  if (typeof input.sql === "string" && input.sql.length > 0) payload.sql = input.sql;
  if (isPlainObject(input.schema_snapshot))
    payload.schema_snapshot = input.schema_snapshot as AiContextPayload["schema_snapshot"];
  if (isPlainObject(input.execution_plan))
    payload.execution_plan = input.execution_plan as AiContextPayload["execution_plan"];
  if (isPlainObject(input.runtime_metrics))
    payload.runtime_metrics = input.runtime_metrics as AiContextPayload["runtime_metrics"];
  if (isPlainObject(input.error_payload))
    payload.error_payload = input.error_payload as AiContextPayload["error_payload"];
  if (isPlainObject(input.table_profile))
    payload.table_profile = input.table_profile as AiContextPayload["table_profile"];
  if (isPlainObject(input.user_constraints))
    payload.user_constraints = input.user_constraints as AiContextPayload["user_constraints"];

  if (Array.isArray(input.sample_rows)) {
    const valid = input.sample_rows.filter(isPlainObject) as NonNullable<
      AiContextPayload["sample_rows"]
    >;
    if (valid.length > MAX_SAMPLE_ROWS) {
      truncatedSampleRows = valid.length - MAX_SAMPLE_ROWS;
      payload.sample_rows = valid.slice(0, MAX_SAMPLE_ROWS);
    } else if (valid.length > 0) {
      payload.sample_rows = valid;
    }
  }

  const estimate = estimateBytes(payload);
  return {
    payload,
    byteEstimate: estimate.bytes,
    truncatedSampleRows,
    nearLimit: !estimate.failed && estimate.bytes >= CONTEXT_SOFT_WARN_BYTES,
    serializationFailed: estimate.failed,
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

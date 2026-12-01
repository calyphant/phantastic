import { codeGroup, type CodeGroup } from "#lib/domain/schema-change/codes.ts";
import { m } from "#paraglide/messages.js";

// What to do about a registry refusal (Phase 5 task 6, D13), one message per group of
// schema-editor.md's "Registry refusals" table. Shown under the server's own `message`, which
// says what happened; this says what to do next.

const ACTIONS = {
  stale: m.schema_code_stale,
  confirmation: m.schema_code_confirmation,
  confirmation_unavailable: m.schema_code_confirmation_unavailable,
  review: m.schema_code_review,
  conflict: m.schema_code_conflict,
  ordering: m.schema_code_ordering,
  busy: m.schema_code_busy,
  extension: m.schema_code_extension,
  request: m.schema_code_request,
  rows: m.schema_code_rows,
  access: m.schema_code_access,
  plan: m.schema_code_plan,
  not_found: m.schema_code_not_found,
  failed: m.schema_code_failed,
  enum_value_drop: m.schema_code_enum_value_drop,
  apply_window: m.schema_code_apply_window,
  backup: m.schema_code_backup,
  baseline: m.schema_code_baseline,
  drift: m.schema_code_drift,
  series: m.schema_code_series,
  promotion: m.schema_code_promotion,
  idempotency: m.schema_code_idempotency,
  registration: m.schema_code_registration,
  policy: m.schema_code_policy,
} satisfies Record<CodeGroup, () => string>;

/** The next step for a registry code, or `null` for no code or one this build does not know. */
export function schemaChangeMessage(code: string | null | undefined): string | null {
  const group = codeGroup(code);
  return group ? ACTIONS[group]() : null;
}

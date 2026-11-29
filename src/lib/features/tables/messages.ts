import type { TableRefusal } from "#lib/api/index.ts";
import type { GridBlocker } from "#lib/domain/tables/grid.ts";
import { m } from "#paraglide/messages.js";

// The words for every refusal and blocker of the table editor (Phase 4 task 13). Each switch is
// exhaustive, so a new kind fails `pnpm check` until it is worded. No message carries a row value:
// only column and constraint names, which are structure, and the holder's email (C9).

type ConstraintDetail = Extract<TableRefusal, { kind: "constraint" }>["detail"];

function constraintMessage(detail: ConstraintDetail): string {
  const constraint = detail.constraint ?? null;
  switch (detail.code) {
    case "CHECK_VIOLATION":
      if (detail.domain) return m.tables_refusal_check_domain({ domain: detail.domain });
      return constraint ? m.tables_refusal_check({ constraint }) : m.tables_refusal_check_unnamed();
    case "NOT_NULL_VIOLATION":
      return m.tables_refusal_not_null();
    case "VALUE_TOO_LONG":
      return m.tables_refusal_too_long();
    case "UNIQUE_VIOLATION":
      return constraint
        ? m.tables_refusal_unique({ constraint })
        : m.tables_refusal_unique_unnamed();
    case "EXCLUSION_VIOLATION":
      return constraint
        ? m.tables_refusal_exclusion({ constraint })
        : m.tables_refusal_unique_unnamed();
    case "VALUE_OUT_OF_RANGE":
      return m.tables_refusal_out_of_range();
    case "INVALID_INPUT_SYNTAX":
      return m.tables_refusal_input_syntax();
  }
}

/** What a refused table call says to the person. */
export function refusalMessage(refusal: TableRefusal): string {
  switch (refusal.kind) {
    case "constraint":
      return constraintMessage(refusal.detail);
    case "invalid_value":
      return refusal.expected
        ? m.tables_refusal_invalid_value({ column: refusal.column, expected: refusal.expected })
        : m.tables_refusal_invalid_value_plain({ column: refusal.column });
    case "unknown_column":
      return m.tables_refusal_unknown_column({ column: refusal.column });
    case "not_writable":
      return m.tables_refusal_not_writable();
    case "masked_write":
      return m.tables_refusal_masked_write();
    case "sensitive_query":
      return m.tables_refusal_sensitive_query();
    case "invalid_default":
      return m.tables_refusal_invalid_default();
    case "pk_mismatch":
      return m.tables_refusal_pk_mismatch();
    case "no_primary_key":
      return m.tables_refusal_no_primary_key();
    case "stale_schema":
      return m.tables_refusal_stale_schema();
    case "confirmation_required":
      return m.tables_refusal_confirmation_required();
    case "row_locked":
      return rowLockedMessage(refusal.holder?.user_email ?? null, refusal.ttl);
    case "stale_row":
      return m.tables_refusal_stale_row();
    case "foreign_key":
      switch (refusal.code) {
        case "INSERT_FK_VIOLATION":
        case "UPDATE_FK_VIOLATION":
          return m.tables_refusal_fk_missing_parent({ constraint: refusal.constraint });
        case "FK_VIOLATION":
          return m.tables_refusal_fk_referenced({ constraint: refusal.constraint });
        case "FK_DELETE_BLOCKED":
          return m.tables_refusal_fk_delete_blocked({ constraint: refusal.constraint });
      }
      break;
    case "insufficient_role":
      return m.error_insufficient_role();
    case "read_only_connection":
      return m.error_read_only_connection();
    case "access_unverified":
      return m.error_access_unverified();
    case "missing_grant":
      return m.error_missing_grant();
    case "rls_violation":
      return m.error_rls_violation();
    case "too_large":
      return m.tables_refusal_too_large();
    case "rate_limited":
      return refusal.retryAfter
        ? m.error_rate_limited_seconds({ seconds: refusal.retryAfter })
        : m.error_rate_limited();
    case "unavailable":
      return m.tables_refusal_unavailable();
    case "not_found":
      return m.tables_refusal_not_found();
    case "unknown":
      return m.tables_refusal_unknown();
  }
}

/** Who holds a row, and for how long, from a `409 ROW_LOCKED` (D11). */
export function rowLockedMessage(email: string | null, ttl: number | null): string {
  if (!email) return m.tables_refusal_row_locked_anonymous();
  return ttl !== null && ttl > 0
    ? m.tables_refusal_row_locked({ email, ttl })
    : m.tables_refusal_row_locked_no_ttl({ email });
}

/** Why the grid is read-only, shown once in its header (D25). */
export function blockerMessage(blocker: GridBlocker): string {
  switch (blocker.reason) {
    case "structure_unknown":
      return m.tables_blocker_structure_unknown();
    case "no_primary_key":
      return m.tables_blocker_no_primary_key();
    case "masked_key":
      return m.tables_blocker_masked_key();
    case "not_updatable":
      return m.tables_blocker_not_updatable();
    case "access":
      return blocker.blocker.message ?? blocker.blocker.label;
  }
}

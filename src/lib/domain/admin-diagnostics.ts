/** The diagnostic checks the API recognises (`GET /admin/diagnostics/{check_id}`, admin.md). */
export const DIAGNOSTIC_CHECK_IDS = [
  "database_connectivity",
  "redis_connectivity",
  "pg_dump_runtime",
] as const;

export type DiagnosticCheckId = (typeof DIAGNOSTIC_CHECK_IDS)[number];

export interface CheckIdValidation {
  valid: boolean;
  errors: string[];
}

/**
 * Catches an id the API would answer with 404 before the request is sent (A17). The list is the
 * documented one, so a new backend check needs a one-line addition here and a doc update.
 */
export function validateDiagnosticsCheckId(checkId: string): CheckIdValidation {
  const id = checkId.trim();
  if (!id) return { valid: false, errors: ["Enter a check id."] };
  if (!(DIAGNOSTIC_CHECK_IDS as readonly string[]).includes(id)) {
    return {
      valid: false,
      errors: [`Unknown check "${id}". Known checks: ${DIAGNOSTIC_CHECK_IDS.join(", ")}.`],
    };
  }
  return { valid: true, errors: [] };
}

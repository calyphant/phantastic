import type { ExecuteResponse, SchemaChangeResult, StatementResult } from "#lib/api/index.ts";

// Pure classifier for `POST /query/{id}/execute` 200 responses (Phase 7 D4, D5). Precedence is
// strictly `migration` -> `results` (batch) -> `error` -> `rows`.

export type QueryErrorCodeHint = "RLS_VIOLATION" | "MISSING_GRANT" | "READ_ONLY_SESSION";

export type ClassifiedExecute =
  | { kind: "migration"; migration: SchemaChangeResult; durationMs: number }
  | {
      kind: "batch";
      results: StatementResult[];
      transaction: "committed" | "rolled_back" | null;
      durationMs: number;
      firstErrorIndex: number | null;
    }
  | {
      kind: "error";
      error: string;
      errorCode: QueryErrorCodeHint | null;
      isTimeout: boolean;
      durationMs: number;
    }
  | {
      kind: "rows";
      columns: string[];
      rows: Record<string, unknown>[];
      rowCount: number;
      truncated: boolean;
      durationMs: number;
    };

const TIMEOUT_RE = /\bstatement timeout\b|\bquery canceled due to statement timeout\b/i;

export function isStatementTimeout(message: string | null | undefined): boolean {
  return typeof message === "string" && TIMEOUT_RE.test(message);
}

/** Classify a 200 `ExecuteResponse` into the exact UI branch to render. */
export function classifyExecuteResponse(res: ExecuteResponse): ClassifiedExecute {
  if (res.migration != null) {
    return { kind: "migration", migration: res.migration, durationMs: res.duration_ms };
  }
  if (Array.isArray(res.results) && res.results.length > 0) {
    const errIdx = res.results.findIndex((item) => item.status === "error");
    return {
      kind: "batch",
      results: res.results,
      transaction: res.transaction ?? null,
      durationMs: res.duration_ms,
      firstErrorIndex: errIdx === -1 ? null : errIdx,
    };
  }
  if (res.error != null && res.error !== "") {
    return {
      kind: "error",
      error: res.error,
      errorCode: res.error_code ?? null,
      isTimeout: isStatementTimeout(res.error),
      durationMs: res.duration_ms,
    };
  }
  return {
    kind: "rows",
    columns: res.columns,
    rows: res.rows,
    rowCount: res.row_count,
    truncated: res.truncated,
    durationMs: res.duration_ms,
  };
}

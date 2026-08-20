import type {
  MigrationSaveChangePayload,
  MigrationSaveRefreshTarget,
} from "./save-change-state.svelte";

/**
 * Adapter that turns an AI-generated SQL result (todo task 29, surface map
 * § 4.5 "AI SQL") into a `MigrationSaveChangePayload` the shared save-change
 * modal understands.
 *
 * The AI streamed the SQL into the caller's editor state; the caller passes
 * that SQL here alongside the AI task metadata that produced it. § 5 rules:
 *   - `generated_by` is fixed at `"ai"` — the SQL was assembled by a model,
 *     not typed by the user.
 *   - `source` is fixed at `"ai_sql"`.
 *   - `allowSeriesSelection` is `false`. No create route accepts `series_id`
 *     today; the modal displays the active series read-only.
 *   - `requiresSimulation` is `false`. AI SQL is a fresh single-migration
 *     create — no upstream projection to run against.
 *   - `callerRefresh` defaults to `["timeline", "ai_task"]` per § 4.5.
 *     `ai_task` marks the AI turn's SQL as registered so the AI surface can
 *     dim its own "Accept as migration" affordance.
 *
 * `affectedObjects` is omitted here because the AI stream does not parse
 * DDL into typed objects — the backend's `MigrationsApi.create` derives its
 * own affected-objects during validation. Callers who happen to have a
 * structured list (from the AI's `parser_fallback_objects` return, say) can
 * pass one in via `context.affectedObjects`.
 */
export interface AiSqlSaveChangeContext {
  workspaceSlug: string;
  connectionId: string;
  /** Optional table hint if the caller knows the AI targeted one table. */
  tableName?: string | null;
  /** Modal title; defaults to "Save AI-generated SQL as migration". */
  title?: string;
  /** Modal subtitle; defaults to the first non-empty line of the SQL. */
  changeSummary?: string;
  /** Pre-filled label; a shortened version of the AI prompt is a good seed. */
  suggestedLabel?: string | null;
  /** Optional down-SQL if the AI produced one alongside the up-SQL. */
  generatedDownSql?: string | null;
  /** Optional pre-parsed affected objects (e.g. from `parser_fallback_objects`). */
  affectedObjects?: MigrationSaveChangePayload["affectedObjects"];
  /** Active migration series id for the modal's read-only display. */
  activeSeriesId?: string | null;
  /** Refresh targets — defaults to `["timeline","ai_task"]`. */
  callerRefresh?: readonly MigrationSaveRefreshTarget[];
  /**
   * Free-form metadata forwarded to the caller's `onSuccess` handler. The
   * AI panel packs the natural-language prompt + deep-reasoning flag here so
   * a later `ai_task`-refresh consumer can tie the created migration back to
   * the AI turn that produced it. Callers layer their own keys on top.
   */
  callerMetadata?: Record<string, unknown>;
}

const DEFAULT_AI_SQL_REFRESH: readonly MigrationSaveRefreshTarget[] = [
  "timeline",
  "ai_task",
];

/**
 * Trim `sql` down to a one-line preview for the modal header. Picks the first
 * non-blank statement's first line; falls back to a fixed hint when the SQL
 * is empty (the modal will still refuse to submit on empty via `canSubmit`,
 * so the header only has to stay legible).
 */
export function aiSqlChangeSummary(sql: string): string {
  const firstLine = sql
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.startsWith("--"));
  if (!firstLine) return "AI-generated SQL";
  const trimmed = firstLine.replace(/;$/, "");
  return trimmed.length > 120 ? `${trimmed.slice(0, 117)}…` : trimmed;
}

/**
 * Suggest a label from the AI prompt. Keeps punctuation out and caps the
 * length so it fits a migration filename; returns null for an empty prompt
 * so the modal falls back to the user typing their own.
 */
export function suggestLabelFromPrompt(prompt: string | null | undefined): string | null {
  if (!prompt) return null;
  const trimmed = prompt.trim();
  if (!trimmed) return null;
  const slug = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!slug) return null;
  return slug.length > 60 ? slug.slice(0, 60).replace(/_+$/, "") : slug;
}

export function buildAiSqlSaveChangePayload(
  sql: string,
  context: AiSqlSaveChangeContext,
): MigrationSaveChangePayload {
  return {
    source: "ai_sql",
    workspaceSlug: context.workspaceSlug,
    connectionId: context.connectionId,
    tableName: context.tableName ?? null,
    title: context.title ?? "Save AI-generated SQL as migration",
    changeSummary: context.changeSummary ?? aiSqlChangeSummary(sql),
    generatedSql: sql,
    generatedDownSql: context.generatedDownSql ?? null,
    suggestedLabel: context.suggestedLabel ?? null,
    generatedBy: "ai",
    affectedObjects: context.affectedObjects ?? [],
    schemaEpoch: null,
    schemaChecksum: null,
    activeSeriesId: context.activeSeriesId ?? null,
    requestedSeriesId: null,
    allowSeriesSelection: false,
    requiresSimulation: false,
    callerRefresh: [...(context.callerRefresh ?? DEFAULT_AI_SQL_REFRESH)],
    callerMetadata: context.callerMetadata ?? {},
  };
}

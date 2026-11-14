# src/lib/stores/migrations/history-diff-save-change-payload.ts

- HistoryDiffSaveChangeContext · interface · L28-L38 — interface HistoryDiffSaveChangeContext
- formatDiffObjectName · function · L49-L54 — function formatDiffObjectName(change: SchemaDiffChange): string
- mapHistoryDiffAffectedObjects · function · L62-L70 — function mapHistoryDiffAffectedObjects( changes: readonly SchemaDiffChange[] ): MigrationAffectedObject[]
- historyDiffChangeSummary · function · L76-L82 — function historyDiffChangeSummary(diff: SchemaHistoryDiffResponse): string
- buildHistoryDiffSaveChangePayload · function · L89-L114 — function buildHistoryDiffSaveChangePayload( diff: SchemaHistoryDiffResponse, context: HistoryDiffSaveChangeContext ): MigrationSaveChangePayload

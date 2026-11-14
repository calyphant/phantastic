# src/lib/domain/migrations/series-lanes-view-model.ts

- LaneMigrationVM · interface · L31-L41 — interface LaneMigrationVM
- ForkSourceRef · interface · L43-L48 — interface ForkSourceRef
- LaneVM · interface · L50-L72 — interface LaneVM
- ForkMarker · interface · L74-L82 — interface ForkMarker
- MergeMarker · interface · L84-L91 — interface MergeMarker
- ConflictMarker · interface · L93-L102 — interface ConflictMarker
- SeriesLanesViewModel · interface · L104-L115 — interface SeriesLanesViewModel
- laneMigrationStatus · function · L122-L128 — function laneMigrationStatus(migration: MigrationResponse): MigrationExecutionStatus
- pendingApprovalCount · function · L135-L152 — function pendingApprovalCount( approvalSummary: MigrationSeriesResponse["approval_summary"] ): number | null
- toSeriesLanesViewModel · function · L154-L241 — function toSeriesLanesViewModel(tree: MigrationSeriesTreeResponse): SeriesLanesViewModel
- orderLanes · function · L248-L261 — function orderLanes(tree: MigrationSeriesTreeResponse): readonly MigrationSeriesResponse[]
- byName · function · L251-L252 — byName = (a: MigrationSeriesResponse, b: MigrationSeriesResponse): number
- toLane · function · L263-L315 — function toLane( row: MigrationSeriesResponse, activeSeriesId: string | null, owner: Map<string, { seriesId: string; version: string; seriesName: string }> ): LaneVM
- deriveConflictMarkers · function · L317-L350 — function deriveConflictMarkers( raw: MigrationSeriesTreeResponse["conflict_edges"], migrationSeries: Map<string, string> ): readonly ConflictMarker[]

# src/lib/components/migrations/series-tree/series-actions.ts

- SeriesActionId · type · L10-L19 — type SeriesActionId = | "activate" | "archive" | "restore" | "rebase" | "merge" | "edit" | "compare" | "copy_id" | "open_timeline";
- SeriesActionDescriptor · interface · L21-L29 — interface SeriesActionDescriptor
- SeriesViewerRole · type · L36-L36 — type SeriesViewerRole = "viewer" | "editor" | "admin" | "owner";
- hasSeriesActionRole · function · L64-L66 — function hasSeriesActionRole(action: SeriesActionId, role: SeriesViewerRole): boolean

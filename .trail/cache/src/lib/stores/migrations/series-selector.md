# src/lib/stores/migrations/series-selector.ts

- SeriesSelectorMode · type · L15-L15 — type SeriesSelectorMode = "read-only" | "selectable";
- isSeriesSelectable · function · L22-L24 — function isSeriesSelectable(status: MigrationSeriesStatus): boolean
- resolveSelectorMode · function · L31-L38 — function resolveSelectorMode( allowSeriesSelection: boolean, series: readonly MigrationSeriesResponse[] ): SeriesSelectorMode
- orderSeriesForSelector · function · L45-L60 — function orderSeriesForSelector( series: readonly MigrationSeriesResponse[], activeSeriesId: string | null ): MigrationSeriesResponse[]
- SeriesSelectorDisplayRow · interface · L62-L70 — interface SeriesSelectorDisplayRow
- toDisplayRows · function · L76-L90 — function toDisplayRows( series: readonly MigrationSeriesResponse[], activeSeriesId: string | null, selectedSeriesId: string | null ): SeriesSelectorDisplayRow[]
- resolveEffectiveSeriesId · function · L98-L109 — function resolveEffectiveSeriesId(input: { mode: SeriesSelectorMode; activeSeriesId: string | null; requestedSeriesId: string | null; series: readonly MigrationSeriesResponse[]; }): string | null

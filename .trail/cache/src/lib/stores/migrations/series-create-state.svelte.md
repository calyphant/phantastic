# src/lib/stores/migrations/series-create-state.svelte.ts

- SeriesCreateInput · interface · L23-L29 — interface SeriesCreateInput
- SeriesCreatePhase · type · L39-L43 — type SeriesCreatePhase = | { kind: "idle" } | { kind: "submitting" } | { kind: "success"; series: MigrationSeriesResponse } | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };
- SeriesCreateSnapshot · interface · L45-L51 — interface SeriesCreateSnapshot
- SeriesCreateFetcher · type · L53-L57 — type SeriesCreateFetcher = ( connectionId: string, body: MigrationSeriesRequest, signal: AbortSignal ) => Promise<ApiResult<MigrationSeriesResponse>>;
- ClassifyFailure · type · L59-L59 — type ClassifyFailure = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";
- SeriesCreateOptions · interface · L61-L69 — interface SeriesCreateOptions
- SeriesCreateState · interface · L71-L78 — interface SeriesCreateState
- validateName · function · L87-L92 — function validateName(name: string): string | null
- validateDescription · function · L94-L100 — function validateDescription(description: string): string | null
- transportFailure · function · L102-L112 — function transportFailure(err: unknown): ApiFailure
- createSeriesCreateState · function · L114-L228 — function createSeriesCreateState(options: SeriesCreateOptions): SeriesCreateState
- setInput · function · L129-L141 — function setInput(patch: Partial<SeriesCreateInput>): void
- submit · function · L143-L195 — async function submit(): Promise<void>
- cancel · function · L197-L205 — function cancel(): void
- dispose · function · L207-L212 — function dispose(): void
- snapshot · method · L215-L217 — get snapshot()
- canSubmit · method · L218-L222 — get canSubmit()

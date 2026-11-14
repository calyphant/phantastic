# src/lib/stores/migrations/series-op-state.svelte.ts

- SeriesOpKind · type · L26-L26 — type SeriesOpKind = "activate" | "archive" | "restore";
- SeriesOpResponse · type · L28-L30 — type SeriesOpResponse<K extends SeriesOpKind> = K extends "activate" ? MigrationSeriesActivateResponse : MigrationSeriesResponse;
- SeriesOpPhase · type · L32-L36 — type SeriesOpPhase<K extends SeriesOpKind> = | { kind: "idle" } | { kind: "submitting" } | { kind: "success"; data: SeriesOpResponse<K> } | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };
- SeriesOpSnapshot · interface · L38-L40 — interface SeriesOpSnapshot<K extends SeriesOpKind>
- SeriesOpFetcher · type · L42-L47 — type SeriesOpFetcher<K extends SeriesOpKind> = ( connectionId: string, seriesId: string, idempotencyKey: string, signal: AbortSignal ) => Promise<ApiResult<SeriesOpResponse<K>>>;
- ClassifyFailure · type · L49-L49 — type ClassifyFailure = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";
- SeriesOpOptions · interface · L51-L67 — interface SeriesOpOptions<K extends SeriesOpKind>
- SeriesOpState · interface · L69-L75 — interface SeriesOpState<K extends SeriesOpKind>
- transportFailure · function · L77-L87 — function transportFailure(err: unknown): ApiFailure
- createSeriesOpState · function · L94-L193 — function createSeriesOpState<K extends SeriesOpKind>( options: SeriesOpOptions<K> ): SeriesOpState<K>
- extractLockMessage · function · L104-L112 — function extractLockMessage(failure: ApiFailure): string | null
- submit · function · L114-L162 — async function submit(): Promise<void>
- cancel · function · L164-L172 — function cancel(): void
- dispose · function · L174-L179 — function dispose(): void
- snapshot · method · L182-L184 — get snapshot()
- canSubmit · method · L185-L188 — get canSubmit()

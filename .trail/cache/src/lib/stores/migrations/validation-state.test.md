# src/lib/stores/migrations/validation-state.test.ts

- success · function · L9-L17 — function success( overrides: Partial<ValidateMigrationResponse> = {} ): ApiSuccess<ValidateMigrationResponse>
- failure · function · L19-L25 — function failure(status: number, detail: string): ApiFailure
- createFakeScheduler · function · L27-L63 — function createFakeScheduler()
- Entry · interface · L28-L32 — interface Entry
- setTimeout · method · L38-L42 — setTimeout(fn, ms)
- clearTimeout · method · L43-L45 — clearTimeout(handle)
- advance · function · L48-L60 — function advance(ms: number): void
- flush · function · L66-L66 — flush = ()
- FetchProbe · interface · L68-L73 — interface FetchProbe
- createFetchProbe · function · L75-L106 — function createFetchProbe(): FetchProbe
- fetch · function · L80-L90 — fetch: ValidationFetcher = (_connectionId, sql, signal)
- resolve · method · L95-L99 — resolve(result)
- reject · method · L100-L104 — reject(err)

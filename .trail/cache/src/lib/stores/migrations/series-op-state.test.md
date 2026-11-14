# src/lib/stores/migrations/series-op-state.test.ts

- ok · function · L12-L18 — function ok<T>(data: T): ApiSuccess<T>
- domainFailure · function · L20-L26 — function domainFailure(status: number, code: string, message = `mock ${code}`): ApiFailure
- makeSeries · function · L28-L59 — function makeSeries(overrides: Partial<MigrationSeriesResponse> = {}): MigrationSeriesResponse
- makeClassifier · function · L61-L76 — function makeClassifier(): ClassifyFailure

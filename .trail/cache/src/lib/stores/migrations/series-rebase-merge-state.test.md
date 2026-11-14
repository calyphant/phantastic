# src/lib/stores/migrations/series-rebase-merge-state.test.ts

- ok · function · L16-L22 — function ok<T>(data: T): ApiSuccess<T>
- domainFailure · function · L24-L30 — function domainFailure(status: number, code: string, message = `mock ${code}`): ApiFailure
- makeMigration · function · L32-L34 — function makeMigration(id: string): MigrationResponse
- makeSeries · function · L36-L38 — function makeSeries(id: string): MigrationSeriesResponse
- makeCompare · function · L40-L59 — function makeCompare( overrides: Partial<MigrationSeriesCompareResponse> = {} ): MigrationSeriesCompareResponse
- makeOpResponse · function · L61-L73 — function makeOpResponse( overrides: Partial<MigrationSeriesOperationResponse> = {} ): MigrationSeriesOperationResponse
- makeClassifier · function · L75-L89 — function makeClassifier(): ClassifyFailure

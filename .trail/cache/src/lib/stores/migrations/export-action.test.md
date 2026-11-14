# src/lib/stores/migrations/export-action.test.ts

- StubBlob · interface · L11-L14 — interface StubBlob
- DownloadCall · interface · L16-L20 — interface DownloadCall
- createStubAdapters · function · L22-L53 — function createStubAdapters()
- okResponse · function · L55-L67 — function okResponse( overrides: Partial<ExportMigrationResponse> = {} ): ApiSuccess<ExportMigrationResponse>
- failureResponse · function · L69-L79 — function failureResponse( status: number, code = "http_error", detail: unknown = { code: "http_error", message: "boom" } ): ApiFailure
- classifyFactory · function · L81-L83 — function classifyFactory(map: Record<number, MigrationRecoveryKey | "not_found">)
- flush · function · L85-L85 — flush = ()
- build · function · L112-L120 — function build(fetch: MigrationExportFetcher)
- resolveFirst · function · L182-L182 — resolveFirst: (v: ApiResult<ExportMigrationResponse>) => void = ()
- resolve · function · L244-L244 — resolve: (v: ApiResult<ExportMigrationResponse>) => void = ()

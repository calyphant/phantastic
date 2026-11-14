# src/lib/stores/migrations/export-action.svelte.ts

- MigrationExportPhase · type · L15-L24 — type MigrationExportPhase = | { kind: "idle" } | { kind: "loading"; migrationId: string } | { kind: "success"; migrationId: string; filename: string } | { kind: "error"; migrationId: string; failureType: MigrationRecoveryKey; failure: ApiFailure; };
- MigrationExportSnapshot · interface · L26-L28 — interface MigrationExportSnapshot
- MigrationExportFetcher · type · L30-L34 — type MigrationExportFetcher = ( connectionId: string, migrationId: string, signal: AbortSignal ) => Promise<ApiResult<ExportMigrationResponse>>;
- MigrationExportClassify · type · L36-L36 — type MigrationExportClassify = (failure: ApiFailure) => MigrationRecoveryKey | "not_found";
- MigrationExportAdapters · interface · L43-L48 — interface MigrationExportAdapters
- MigrationExportOptions · interface · L50-L57 — interface MigrationExportOptions
- MigrationExportAction · interface · L59-L65 — interface MigrationExportAction
- downloadMigrationExport · function · L74-L87 — function downloadMigrationExport( response: ExportMigrationResponse, adapters: MigrationExportAdapters = defaultAdapters() ): void
- createMigrationExportAction · function · L89-L168 — function createMigrationExportAction( options: MigrationExportOptions ): MigrationExportAction
- run · function · L98-L145 — async function run(connectionId: string, migrationId: string): Promise<void>
- reset · function · L147-L151 — function reset(): void
- dispose · function · L153-L158 — function dispose(): void
- snapshot · method · L161-L163 — get snapshot()
- createExportFetcherFromApi · function · L175-L177 — function createExportFetcherFromApi(api: MigrationsApi): MigrationExportFetcher
- defaultAdapters · function · L179-L194 — function defaultAdapters(): MigrationExportAdapters
- transportFailure · function · L196-L206 — function transportFailure(err: unknown): ApiFailure

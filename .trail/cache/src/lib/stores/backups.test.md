# src/lib/stores/backups.test.ts

- ok · function · L12-L18 — function ok<T>(data: T, status = 200): ApiResult<T>
- fail · function · L20-L26 — function fail(status: number): ApiFailure
- row · function · L28-L48 — function row(overrides: Partial<BackupsBackupRecord> = {}): BackupsBackupRecord
- manualScheduler · function · L50-L66 — function manualScheduler()
- tick · method · L61-L64 — tick()
- storeWith · function · L70-L92 — function storeWith(listRows: BackupsBackupRecord[], job?: BackupsRestoreJobStatusResponse)

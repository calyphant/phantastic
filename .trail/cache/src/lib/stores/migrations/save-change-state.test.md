# src/lib/stores/migrations/save-change-state.test.ts

- flush · function · L17-L17 — flush = ()
- ok · function · L19-L25 — function ok<T>(data: T): ApiSuccess<T>
- failure · function · L27-L33 — function failure(status: number, code: string, message = `mock ${code}`): ApiFailure
- makePayload · function · L35-L62 — function makePayload( overrides: Partial<MigrationSaveChangePayload> = {} ): MigrationSaveChangePayload
- makeMigrationResponse · function · L64-L78 — function makeMigrationResponse(overrides: Partial<MigrationResponse> = {}): MigrationResponse
- makeValidationOk · function · L80-L84 — function makeValidationOk( overrides: Partial<ValidateMigrationResponse> = {} ): ValidateMigrationResponse
- makeSimulationResp · function · L86-L106 — function makeSimulationResp(): MigrationSeriesSimulationResponse
- classify · function · L108-L114 — classify = (f: ApiFailure): MigrationRecoveryKey | "not_found"
- makeFetchers · function · L116-L124 — function makeFetchers(overrides: Partial<SaveChangeFetchers> = {}): SaveChangeFetchers

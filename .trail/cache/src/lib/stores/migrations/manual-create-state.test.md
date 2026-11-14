# src/lib/stores/migrations/manual-create-state.test.ts

- flush · function · L11-L11 — flush = ()
- ok · function · L13-L19 — function ok<T>(data: T): ApiSuccess<T>
- failure · function · L21-L27 — function failure(status: number, code: string, message = `mock ${code}`): ApiFailure
- makeValidationOk · function · L29-L36 — function makeValidationOk(): ValidateMigrationResponse
- makeValidationBad · function · L38-L45 — function makeValidationBad(errorMsg: string): ValidateMigrationResponse
- makeMigration · function · L47-L54 — function makeMigration(_overrides: Partial<MigrationResponse> = {}): MigrationResponse
- classifier · function · L56-L61 — function classifier(f: ApiFailure): MigrationRecoveryKey | "not_found"
- makeFetchers · function · L63-L70 — function makeFetchers(overrides: Partial<ManualCreateFetchers> = {}): ManualCreateFetchers

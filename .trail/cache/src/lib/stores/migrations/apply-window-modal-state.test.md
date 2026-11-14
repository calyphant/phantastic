# src/lib/stores/migrations/apply-window-modal-state.test.ts

- ok · function · L22-L28 — function ok<T>(data: T): ApiSuccess<T>
- fail · function · L30-L36 — function fail(code: string, message = "err", status = 409): ApiFailure
- makeWindow · function · L38-L57 — function makeWindow( overrides: Partial<MigrationApplyWindowResponse> = {} ): MigrationApplyWindowResponse
- classifier · function · L59-L70 — classifier: ApplyWindowClassifyFailure = (f: ApiFailure)

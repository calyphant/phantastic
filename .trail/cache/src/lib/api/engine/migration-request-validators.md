# src/lib/api/engine/migration-request-validators.ts

- ValidationOk · type · L22-L22 — type ValidationOk = { ok: true };
- ValidationErr · type · L23-L23 — type ValidationErr = { ok: false; field: string; message: string };
- ValidationResult · type · L24-L24 — type ValidationResult = ValidationOk | ValidationErr;
- err · function · L28-L30 — function err(field: string, message: string): ValidationErr
- isNonBlankString · function · L32-L34 — function isNonBlankString(v: unknown): v is string
- validateApprovalReviewRequest · function · L37-L44 — function validateApprovalReviewRequest( body: MigrationApprovalReviewRequest ): ValidationResult
- validateApplyRequest · function · L48-L53 — function validateApplyRequest(body: ApplyMigrationRequest): ValidationResult
- validateResolveRequest · function · L57-L82 — function validateResolveRequest(body: ResolveMigrationRequest): ValidationResult
- validateRetentionRequest · function · L87-L94 — function validateRetentionRequest(body: MigrationRetentionRequest): ValidationResult
- validateApplyWindowPatchRequest · function · L98-L106 — function validateApplyWindowPatchRequest( body: MigrationApplyWindowPatchRequest ): ValidationResult
- validateGovernancePolicyRequest · function · L110-L118 — function validateGovernancePolicyRequest( body: MigrationGovernancePolicyRequest ): ValidationResult
- validateEnvironmentPatchRequest · function · L122-L129 — function validateEnvironmentPatchRequest( body: MigrationEnvironmentPatchRequest ): ValidationResult
- validateSeriesPatchRequest · function · L134-L141 — function validateSeriesPatchRequest(body: MigrationSeriesPatchRequest): ValidationResult

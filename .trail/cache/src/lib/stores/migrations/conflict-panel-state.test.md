# src/lib/stores/migrations/conflict-panel-state.test.ts

- toReadonlySet · function · L21-L23 — function toReadonlySet<T>(items: T[]): ReadonlySet<T>
- makeDiffResponse · function · L25-L44 — function makeDiffResponse( overrides: Partial<MigrationConflictDiffResponse> = {} ): MigrationConflictDiffResponse
- makeExplainResponse · function · L46-L85 — function makeExplainResponse( overrides: Partial<MigrationExplainConflictsResponse> = {} ): MigrationExplainConflictsResponse
- makeRenameResponse · function · L87-L103 — function makeRenameResponse( overrides: Partial<MigrationSuggestRenameResolutionResponse> = {} ): MigrationSuggestRenameResolutionResponse
- makeMigrationResponse · function · L105-L119 — function makeMigrationResponse(overrides: Partial<MigrationResponse> = {}): MigrationResponse
- success · function · L121-L127 — function success<T>(data: T): ApiSuccess<T>
- failure · function · L129-L135 — function failure(status: number, detail: unknown): ApiFailure
- makeFetchers · function · L137-L157 — function makeFetchers(overrides: Partial<ConflictPanelFetchers> = {}): ConflictPanelFetchers
- flush · function · L159-L159 — flush = ()

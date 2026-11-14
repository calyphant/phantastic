# src/lib/stores/migrations/validation-state.svelte.ts

- ValidationFetcher · type · L8-L12 — type ValidationFetcher = ( connectionId: string, upSql: string, signal: AbortSignal ) => Promise<ApiResult<ValidateMigrationResponse>>;
- ValidationScheduler · interface · L15-L18 — interface ValidationScheduler
- ValidationStatus · type · L25-L26 — type ValidationStatus = "idle" | "pending" | "valid" | "invalid" | "network" | "connection_lost";
- ValidationSnapshot · interface · L28-L41 — interface ValidationSnapshot
- MigrationValidationStateOptions · interface · L43-L51 — interface MigrationValidationStateOptions
- MigrationValidationState · interface · L53-L63 — interface MigrationValidationState
- createMigrationValidationState · function · L89-L215 — function createMigrationValidationState( options: MigrationValidationStateOptions ): MigrationValidationState
- clearTimer · function · L104-L109 — function clearTimer(): void
- abortInFlight · function · L111-L116 — function abortInFlight(): void
- toIdle · function · L118-L120 — function toIdle(): void
- toPending · function · L122-L124 — function toPending(sql: string): void
- tick · function · L126-L181 — async function tick(sql: string, myGeneration: number): Promise<void>
- setSql · function · L183-L198 — function setSql(nextSql: string): void
- dispose · function · L200-L206 — function dispose(): void
- snapshot · method · L209-L211 — get snapshot()
- describeError · function · L217-L221 — function describeError(err: unknown): string | null

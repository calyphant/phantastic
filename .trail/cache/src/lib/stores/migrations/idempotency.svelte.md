# src/lib/stores/migrations/idempotency.svelte.ts

- MigrationIdempotentSubmitGuard · interface · L11-L30 — interface MigrationIdempotentSubmitGuard
- createMigrationIdempotentSubmitGuard · function · L32-L56 — function createMigrationIdempotentSubmitGuard( generateKey: () => string = newIdempotencyKey ): MigrationIdempotentSubmitGuard
- currentKey · method · L38-L40 — get currentKey()
- hasAttempt · method · L41-L43 — get hasAttempt()
- keyForAttempt · method · L44-L47 — keyForAttempt()
- clear · method · L48-L50 — clear()
- rotate · method · L51-L54 — rotate()

# src/lib/stores/migrations/failure-recovery.ts

- MigrationRecoveryKey · type · L12-L12 — type MigrationRecoveryKey = Exclude<MigrationFailureType, "not_found"> | "token_expired";
- MigrationRecoveryDescriptor · interface · L14-L21 — interface MigrationRecoveryDescriptor
- migrationRecoveryFor · function · L276-L280 — function migrationRecoveryFor( failureType: MigrationRecoveryKey ): MigrationRecoveryDescriptor

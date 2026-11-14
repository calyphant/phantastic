# src/lib/stores/migrations/apply-blocker-panel-branches.ts

- ApplyBlockerBranchId · type · L17-L31 — type ApplyBlockerBranchId = | "apply_lock_contention" | "insufficient_privileges" | "unresolved_conflicts" | "pending_predecessors" | "parent_not_applied" | "outside_apply_window" | "confirmation_required" | "backup_required" | "projected_chain_validation_failed" | "migration_safety_checks_required" | "expired_approval_request" | "connection_not_found" | "token_expired" | "generic";
- ApplyBlockerContext · interface · L77-L96 — interface ApplyBlockerContext
- ApplyResubmitField · type · L105-L106 — type ApplyResubmitField = "confirmed" | "confirm_token" | "backup_id" | "force_apply" | "force_reason";
- ApplyBlockerBranch · interface · L108-L122 — interface ApplyBlockerBranch
- ApplyBlockerBranchDetail · interface · L124-L138 — interface ApplyBlockerBranchDetail
- selectApplyBlockerBranch · function · L166-L181 — function selectApplyBlockerBranch(context: ApplyBlockerContext): ApplyBlockerBranch
- classifyBranch · function · L183-L193 — function classifyBranch(context: ApplyBlockerContext): ApplyBlockerBranchId
- isNamed · function · L195-L199 — function isNamed( failureType: MigrationRecoveryKey ): failureType is Exclude<ApplyBlockerBranchId, "generic"> & MigrationRecoveryKey
- isTransportGeneric · function · L201-L205 — function isTransportGeneric(failureType: MigrationRecoveryKey): boolean
- resubmitFieldsFor · function · L207-L220 — function resubmitFieldsFor(branch: ApplyBlockerBranchId): readonly ApplyResubmitField[]
- extractDetail · function · L222-L258 — function extractDetail(failure: ApiFailure | null): ApplyBlockerBranchDetail
- readObject · function · L260-L265 — function readObject(value: unknown): Record<string, unknown>
- readString · function · L267-L269 — function readString(value: unknown): string | null
- readNumber · function · L271-L273 — function readNumber(value: unknown): number | null
- readStringArray · function · L275-L282 — function readStringArray(value: unknown): string[]
- readConflicts · function · L284-L315 — function readConflicts(value: unknown): MigrationConflict[]

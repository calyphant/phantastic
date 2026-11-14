# src/lib/utils/migrations-error-treatment.ts

- detailObject · function · L18-L23 — function detailObject(failure: ApiFailure): Record<string, unknown> | null
- detailMeta · function · L25-L29 — function detailMeta(failure: ApiFailure): Record<string, unknown>
- failureMessage · function · L32-L37 — function failureMessage(failure: ApiFailure): string
- failureHint · function · L40-L43 — function failureHint(failure: ApiFailure): string | null
- extractConfirmToken · function · L46-L55 — function extractConfirmToken(failure: ApiFailure): string | null
- ApplyRecovery · type · L61-L65 — type ApplyRecovery = | { kind: "confirm"; message: string; confirmToken: string | null } | { kind: "backup"; message: string } | { kind: "force_offer"; message: string } | { kind: "blocked"; title: string; message: string };
- classifyApplyFailure · function · L67-L102 — function classifyApplyFailure( kind: MigrationFailureType, failure: ApiFailure, forceAllowed: boolean, ): ApplyRecovery
- ReconcileAction · type · L106-L106 — type ReconcileAction = "refetch" | "refetch_and_diff" | "rerun_drift_check";
- ErrorTreatment · type · L108-L116 — type ErrorTreatment = | { class: "A"; kind: "inline"; message: string; field?: string } | { class: "B"; kind: "handshake"; recovery: ApplyRecovery } | { class: "C"; kind: "reconcile"; action: ReconcileAction; message: string } | { class: "D"; kind: "explain_modal"; title: string; message: string; nextActions?: string[] } | { class: "E"; kind: "cross_domain"; domain: "ai" | "backups" | "connection_role"; status?: number; message: string } | { class: "F"; kind: "role_gate"; message: string } | { class: "G"; kind: "not_found"; entity: string } | { class: "H"; kind: "network" };
- ClassifyAndRouteContext · interface · L118-L123 — interface ClassifyAndRouteContext
- classifyAndRoute · function · L242-L298 — function classifyAndRoute( failure: ApiFailure, classify: (failure: ApiFailure) => MigrationFailureType, ctx: ClassifyAndRouteContext = {}, ): ErrorTreatment

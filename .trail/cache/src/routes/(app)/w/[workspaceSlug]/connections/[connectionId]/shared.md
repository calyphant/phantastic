# src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/shared.ts

- connectionStatusColor · function · L21-L27 — function connectionStatusColor(s: ConnectionStatus | string | undefined): string
- connectionStatusLabel · function · L29-L35 — function connectionStatusLabel(s: ConnectionStatus | string | undefined): string
- canManageBaseline · function · L39-L41 — function canManageBaseline(role: string | undefined | null): boolean
- baselineErrorMessage · function · L67-L72 — function baselineErrorMessage(state: ConnectionBaselineState | null | undefined): string
- detailObject · function · L77-L82 — function detailObject(failure: ApiFailure): Record<string, unknown> | null
- failureMessage · function · L85-L90 — function failureMessage(failure: ApiFailure): string
- BaselineActionOutcome · interface · L92-L95 — interface BaselineActionOutcome
- classifyRetryBaselineOutcome · function · L107-L112 — function classifyRetryBaselineOutcome( kind: ConnectionRetryBaselineFailureType, failure: ApiFailure, ): BaselineActionOutcome
- classifyReonboardBaselineOutcome · function · L125-L130 — function classifyReonboardBaselineOutcome( kind: ConnectionReonboardBaselineFailureType, failure: ApiFailure, ): BaselineActionOutcome
- validateReonboardReason · function · L132-L136 — function validateReonboardReason(reason: string): string | null

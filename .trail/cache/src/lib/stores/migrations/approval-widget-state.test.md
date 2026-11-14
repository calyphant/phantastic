# src/lib/stores/migrations/approval-widget-state.test.ts

- flush · function · L18-L18 — flush = ()
- makeStatus · function · L20-L35 — function makeStatus( overrides: Partial<MigrationApprovalStatusResponse> = {} ): MigrationApprovalStatusResponse
- makeOkResult · function · L37-L39 — function makeOkResult<T>(data: T): ApiResult<T>
- makeErrorResult · function · L41-L47 — function makeErrorResult(code: string, message: string): ApiResult<never>
- makeMember · function · L49-L57 — function makeMember(overrides: Partial<TeamsWorkspaceMember> = {}): TeamsWorkspaceMember
- makeCommentList · function · L59-L63 — function makeCommentList( items: MigrationApprovalCommentResponse[] = [] ): MigrationPaginatedList<MigrationApprovalCommentResponse>
- makeFetchers · function · L65-L79 — function makeFetchers(overrides: Partial<ApprovalWidgetFetchers> = {}): ApprovalWidgetFetchers

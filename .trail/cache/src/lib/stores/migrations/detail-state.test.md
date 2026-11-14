# src/lib/stores/migrations/detail-state.test.ts

- ok · function · L19-L25 — function ok<T>(data: T): ApiSuccess<T>
- domainFailure · function · L27-L33 — function domainFailure(status: number, code: string, message = `mock ${code}`): ApiFailure
- Deferred · interface · L35-L39 — interface Deferred<T>
- defer · function · L41-L49 — function defer<T>(): Deferred<T>
- FetcherStub · interface · L51-L61 — interface FetcherStub<T>
- createStub · function · L63-L89 — function createStub<T>(): FetcherStub<T>
- resolve · method · L78-L82 — resolve(result)
- reject · method · L83-L87 — reject(err)
- Stubs · interface · L91-L100 — interface Stubs
- createStubs · function · L102-L140 — function createStubs(): { stubs: Stubs; fetchers: DetailFetchers }
- migration · function · L142-L156 — function migration(overrides: Partial<MigrationResponse> = {}): MigrationResponse
- approvalStatus · function · L158-L173 — function approvalStatus( overrides: Partial<MigrationApprovalStatusResponse> = {} ): MigrationApprovalStatusResponse
- conflictDiff · function · L175-L194 — function conflictDiff( overrides: Partial<MigrationConflictDiffResponse> = {} ): MigrationConflictDiffResponse
- flush · function · L196-L196 — flush = ()

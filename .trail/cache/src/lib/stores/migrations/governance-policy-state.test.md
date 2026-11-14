# src/lib/stores/migrations/governance-policy-state.test.ts

- ok · function · L21-L27 — function ok<T>(data: T): ApiSuccess<T>
- fail · function · L29-L35 — function fail(code: string, message = "err", status = 409): ApiFailure
- makePolicy · function · L37-L66 — function makePolicy( overrides: Partial<MigrationGovernancePolicyResponse> = {} ): MigrationGovernancePolicyResponse
- makeGetResponse · function · L68-L86 — function makeGetResponse( policy: MigrationGovernancePolicyResponse | null, effective: MigrationGovernancePolicyResponse = makePolicy({ id: "eff-1", scope_kind: "workspace", connection_id: null, }) ): MigrationGovernancePolicyGetResponse
- makeWindowsList · function · L88-L92 — function makeWindowsList( items: MigrationApplyWindowResponse[] = [] ): MigrationPaginatedList<MigrationApplyWindowResponse>
- makeFetchers · function · L94-L122 — function makeFetchers(overrides: Partial<GovernancePolicyFetchers> = {}): GovernancePolicyFetchers
- flush · function · L124-L124 — flush = ()

# src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/columns/alter-payload.ts

- AlterChangeFields · interface · L5-L11 — interface AlterChangeFields
- countAlterChanges · function · L13-L21 — function countAlterChanges(fields: AlterChangeFields): number
- shouldUseAtomicAlter · function · L25-L27 — function shouldUseAtomicAlter(fields: AlterChangeFields): boolean
- highestRisk · function · L37-L44 — function highestRisk( current: SchemaRiskLevel | null, next: SchemaRiskLevel | null ): SchemaRiskLevel | null
- mergePreviews · function · L49-L91 — function mergePreviews( responses: SchemaSqlPreviewResponse[] ): SchemaSqlPreviewResponse | null

# src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/shared.ts

- policyExpressionToText · function · L15-L36 — function policyExpressionToText(expr: SchemaPolicyExpression | null | undefined): string
- policyReferencedColumns · function · L45-L57 — function policyReferencedColumns( expr: SchemaPolicyExpression | null | undefined, into: Set<string> = new Set() ): Set<string>
- policyColumns · function · L59-L66 — function policyColumns( using: SchemaPolicyExpression | null | undefined, withCheck: SchemaPolicyExpression | null | undefined ): Set<string>
- checkExpressionMentionsColumn · function · L69-L72 — function checkExpressionMentionsColumn(expression: string, columnName: string): boolean
- indexCoversColumn · function · L74-L76 — function indexCoversColumn(indexes: SchemaIndexDefinition[], columnName: string): boolean
- missingIndexWarnings · function · L78-L105 — function missingIndexWarnings( indexes: SchemaIndexDefinition[], foreignKeys: SchemaForeignKeyDefinition[], policies: SchemaPolicyDetail[], columns: Array<{ name: string }> ): string[]
- columnDependencies · function · L107-L135 — function columnDependencies( columnName: string, indexes: SchemaIndexDefinition[], foreignKeys: SchemaForeignKeyDefinition[], uniqueConstraints: SchemaUniqueConstraintDefinition[], checkConstraints: SchemaCheckConstraintDefinition[], policies: SchemaPolicyDetail[] ): string[]
- canonicalTableHref · function · L137-L145 — function canonicalTableHref( workspaceSlug: string, connId: string, table: string, schemaName?: string | null ): string
- schemaSectionHref · function · L148-L158 — function schemaSectionHref( workspaceSlug: string, connId: string, table: string, section: string, schemaName?: string | null ): string
- toDomIdPart · function · L160-L168 — function toDomIdPart(value: string | number): string
- fieldId · function · L171-L173 — function fieldId(...parts: Array<string | number>): string
- confirmToken · function · L176-L178 — function confirmToken(token: string | null | undefined): string | undefined

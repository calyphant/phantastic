# src/lib/components/schema/create-table-form.ts

- NewTableColumnForm · interface · L5-L11 — interface NewTableColumnForm
- NewTableIndexForm · interface · L13-L18 — interface NewTableIndexForm
- NewTableUniqueForm · interface · L20-L23 — interface NewTableUniqueForm
- NewTableCheckForm · interface · L25-L28 — interface NewTableCheckForm
- NewTableForeignKeyForm · interface · L30-L37 — interface NewTableForeignKeyForm
- NewTableForm · interface · L39-L49 — interface NewTableForm
- defaultNewTableColumn · function · L51-L53 — function defaultNewTableColumn(): NewTableColumnForm
- defaultNewTableForm · function · L55-L67 — function defaultNewTableForm(): NewTableForm
- splitColumns · function · L69-L74 — function splitColumns(raw: string): string[]
- validateNewTableForm · function · L76-L125 — function validateNewTableForm(form: NewTableForm): string[]
- buildSchemaCreateTableBody · function · L127-L177 — function buildSchemaCreateTableBody( form: NewTableForm, schemaName: string, base: SchemaApplyModeRequest ): SchemaCreateTableRequest

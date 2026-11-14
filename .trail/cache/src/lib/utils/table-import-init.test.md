# src/lib/utils/table-import-init.test.ts

- initResponse · function · L22-L32 — function initResponse(overrides: Partial<TableImportInitResponse> = {}): TableImportInitResponse
- change · function · L34-L36 — function change(overrides: Partial<TableSchemaChangeSummary> = {}): TableSchemaChangeSummary
- fakeApi · function · L190-L248 — function fakeApi(): TableImportSchemaChangeDispatchApi & { calls: { createImportTable: TableSchemaImportCreateTableRequest[]; addImportMissingColumns: TableSchemaImportAddMissingColumnsRequest[]; addPostImportIndexes: TableSchemaImportPostImportIndexesRequest[]; }; }

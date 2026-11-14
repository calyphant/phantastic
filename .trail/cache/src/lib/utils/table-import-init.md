# src/lib/utils/table-import-init.ts

- TableImportSchemaChangeKind · type · L20-L24 — type TableImportSchemaChangeKind = | "create_table" | "add_missing_columns" | "add_post_import_indexes" | "unknown";
- TableImportSchemaChange · interface · L31-L37 — interface TableImportSchemaChange
- TableImportBlockerCode · type · L39-L44 — type TableImportBlockerCode = | "schema_changes_required" | "blocking_required_schema_changes" | "unknown_schema_change_kind" | "session_missing_after_ready" | "unknown_backend_status";
- TableImportBlocker · interface · L52-L56 — interface TableImportBlocker
- TableImportInitStatus · type · L58-L58 — type TableImportInitStatus = TableImportInitResponse["status"] | "unknown";
- TableImportInitViewModel · interface · L60-L72 — interface TableImportInitViewModel
- classifyTableImportSchemaChangeKind · function · L74-L80 — function classifyTableImportSchemaChangeKind( kind: string ): TableImportSchemaChangeKind
- deriveTableImportSchemaChange · function · L82-L92 — function deriveTableImportSchemaChange( raw: TableSchemaChangeSummary ): TableImportSchemaChange
- classifyStatus · function · L94-L103 — function classifyStatus(status: string): TableImportInitStatus
- toTableImportInitViewModel · function · L105-L182 — function toTableImportInitViewModel( response: TableImportInitResponse ): TableImportInitViewModel
- TableImportSchemaTarget · interface · L184-L187 — interface TableImportSchemaTarget
- buildCreateImportTableRequest · function · L196-L209 — function buildCreateImportTableRequest( target: TableImportSchemaTarget, columns: TableColumnDefinition[], options: TableSchemaShortcutBaseRequest = {}, extras: { ifNotExists?: boolean } = {} ): TableSchemaImportCreateTableRequest
- buildAddMissingColumnsRequest · function · L211-L222 — function buildAddMissingColumnsRequest( target: TableImportSchemaTarget, columns: TableColumnDefinition[], options: TableSchemaShortcutBaseRequest = {} ): TableSchemaImportAddMissingColumnsRequest
- buildAddPostImportIndexesRequest · function · L224-L235 — function buildAddPostImportIndexesRequest( target: TableImportSchemaTarget, indexes: TablePostImportIndex[], options: TableSchemaShortcutBaseRequest = {} ): TableSchemaImportPostImportIndexesRequest
- TableImportSchemaChangeDispatchApi · interface · L244-L254 — interface TableImportSchemaChangeDispatchApi
- TableImportSchemaChangeDispatchInput · interface · L256-L264 — interface TableImportSchemaChangeDispatchInput
- TableImportSchemaChangeDispatchResult · type · L272-L274 — type TableImportSchemaChangeDispatchResult = | { ok: true; response: ApiResult<TableSchemaShortcutResponse> } | { ok: false; blocker: TableImportBlocker };
- dispatchTableImportSchemaChange · function · L282-L328 — function dispatchTableImportSchemaChange( input: TableImportSchemaChangeDispatchInput, api: TableImportSchemaChangeDispatchApi ): Promise<TableImportSchemaChangeDispatchResult>

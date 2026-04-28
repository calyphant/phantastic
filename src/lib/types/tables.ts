export interface TableListEntry {
  table_name: string;
  table_type: string;
  size: string;
  row_estimate: number;
  column_count: number;
}

export interface TableListResponse {
  tables: TableListEntry[];
}

export interface TableRowsResponse {
  rows: Record<string, unknown>[];
  total: number;
  columns: string[];
  limit: number;
  offset: number;
}

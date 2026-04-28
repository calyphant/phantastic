export interface TableSummary {
  name: string;
  schema: string;
  kind: "table" | "view" | "materialized_view";
  column_count: number;
  row_count_estimate: number;
}

export interface SchemaTableListResponse {
  tables: TableSummary[];
  total: number;
  version_hash?: string;
}

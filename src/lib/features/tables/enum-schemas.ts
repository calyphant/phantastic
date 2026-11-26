import type { ColumnInfo } from "#lib/api/index.ts";

/**
 * The schemas whose enums a table's columns name (D24): a qualified type's schema, and for an
 * unqualified one the table's own schema and `public`, where the search path usually finds it.
 * The enums are read once per schema.
 */
export function enumSchemas(columns: readonly ColumnInfo[], tableSchema: string): string[] {
  const schemas = new Set<string>();
  for (const column of columns) {
    if (column.type_kind !== "enum") continue;
    const name = (
      (column.is_array ? column.element_type : null) ??
      column.base_type ??
      column.data_type
    ).replace(/\[\]$/, "");
    const dot = name.lastIndexOf(".");
    if (dot > 0) schemas.add(name.slice(0, dot).replace(/^"|"$/g, "").replaceAll('""', '"'));
    else {
      schemas.add(tableSchema);
      schemas.add("public");
    }
  }
  return [...schemas];
}

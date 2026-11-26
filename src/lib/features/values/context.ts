// What a field needs from the page around it, beyond its own column: where its foreign keys point
// and what the viewer may change about them.

export interface FieldContext {
  workspaceId: string;
  connectionId: string;
  /** The schema of the table being edited: an unqualified reference points here. */
  schema: string;
  /** `"schema.table"` to the column a foreign key picker shows. */
  displayColumns: Readonly<Record<string, string>>;
  /** Owners and admins may set a display column (`tables.display_column`). */
  canSetDisplay: boolean;
  /** Where a referenced table's grid is, to set its display column from the column menu. */
  tableHref?: (schema: string, table: string) => string;
  /** The structure looks stale (an enum value that is no longer listed): read it again. */
  onstale?: () => void;
  /** The viewer's IANA zone for `timestamptz`; the browser's when absent. */
  zone?: string;
}

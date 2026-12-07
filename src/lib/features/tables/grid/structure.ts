/** The structural items in the grid's column menu (task 45, D16). */
export type ColumnStructureAction = "rename" | "type" | "index";

/**
 * What the grid's column menu needs to offer them: present when the Columns tab would show its
 * editors (a table, not an extension's, and a role that may change schemas), with `blocked` set
 * to the reason when they show disabled.
 */
export interface ColumnStructure {
  blocked: string | null;
  open: (column: string, action: ColumnStructureAction) => void;
}

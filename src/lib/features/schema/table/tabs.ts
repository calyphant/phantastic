import type { TableDetailResponse } from "#lib/api/index.ts";

// The table page's tabs and kind rules (Phase 5 tasks 28 and 29, D8). Views and materialized views
// show Columns, Triggers and Definition only (their `INSTEAD OF` triggers live there). A table an
// extension owns takes no structural change, which the editors read from `structureLock`.

export const TABS = [
  "columns",
  "triggers",
  "indexes",
  "constraints",
  "relationships",
  "security",
  "definition",
] as const;
export type TableTab = (typeof TABS)[number];

const VIEW_TABS: readonly TableTab[] = ["columns", "triggers", "definition"];

export function tabsFor(kind: TableDetailResponse["kind"]): readonly TableTab[] {
  return kind === "table" ? TABS : VIEW_TABS;
}

/**
 * An editor the grid's column menu asks the Structure panel to open on one column (task 45, D16):
 * Rename and Change type open the column's editor with that field focused, Add index opens the
 * index editor with the column chosen. `id` grows with each ask, so asking again for the same
 * column opens it again; the tab that owns the editor acts on an `id` once.
 */
export type StructureRequest = { id: number; column: string } & (
  { tab: "columns"; focus: "name" | "type" } | { tab: "indexes" }
);

/** The tab in `?tab=`, when this kind has it; else Columns. */
export function chooseTab(requested: string | null, kind: TableDetailResponse["kind"]): TableTab {
  const tabs = tabsFor(kind);
  return tabs.find((tab) => tab === requested) ?? "columns";
}

/**
 * Why structural controls are hidden, or `null` when they are not: the extension that owns the
 * table (D8). Security and comments stay editable either way, as the server allows.
 */
export function structureLock(
  detail: Pick<TableDetailResponse, "owning_extension">
): string | null {
  return detail.owning_extension ?? null;
}

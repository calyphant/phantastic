import type { CreateTriggerBody, TableDetailResponse } from "#lib/api/index.ts";

// A new trigger's rules (Phase 5 task 61, D34): what the server refuses with `400`, checked
// before preview so each problem lands on its field. A `WHEN` condition cannot be sent (it would
// be raw SQL), so the panel says such a trigger needs a SQL migration.

export type TriggerEvent = CreateTriggerBody["events"][number];
export type TriggerTiming = CreateTriggerBody["timing"];
export type TriggerLevel = NonNullable<CreateTriggerBody["level"]>;

export interface TriggerDraft {
  name: string;
  timing: TriggerTiming;
  events: TriggerEvent[];
  level: TriggerLevel;
  updateColumns: string[];
  functionSchema: string;
  functionName: string;
}

export type TriggerProblem =
  | "name_required"
  | "function_required"
  | "event_required"
  | "event_repeated"
  | "instead_of_view_only"
  | "instead_of_row_only"
  | "truncate_statement_only"
  | "update_columns_need_update";

/** Every rule the draft breaks, by field. */
export function checkTrigger(
  draft: TriggerDraft,
  kind: TableDetailResponse["kind"]
): Partial<
  Record<"name" | "function" | "events" | "timing" | "level" | "update_columns", TriggerProblem>
> {
  const out: Partial<
    Record<"name" | "function" | "events" | "timing" | "level" | "update_columns", TriggerProblem>
  > = {};
  if (!draft.name.trim()) out.name = "name_required";
  if (!draft.functionName) out.function = "function_required";
  if (draft.events.length === 0) out.events = "event_required";
  else if (new Set(draft.events).size !== draft.events.length) out.events = "event_repeated";
  if (draft.timing === "INSTEAD OF") {
    if (kind !== "view") out.timing = "instead_of_view_only";
    else if (draft.level !== "ROW") out.level = "instead_of_row_only";
  }
  if (draft.events.includes("TRUNCATE") && draft.level !== "STATEMENT") {
    out.level = "truncate_statement_only";
  }
  if (draft.updateColumns.length > 0 && !draft.events.includes("UPDATE")) {
    out.update_columns = "update_columns_need_update";
  }
  return out;
}

/** The create body's trigger fields; `update_columns` only when `UPDATE` is chosen. */
export function triggerBody(draft: TriggerDraft) {
  return {
    name: draft.name.trim(),
    timing: draft.timing,
    events: draft.events,
    level: draft.level,
    function_schema: draft.functionSchema,
    function_name: draft.functionName,
    ...(draft.events.includes("UPDATE") && draft.updateColumns.length > 0
      ? { update_columns: draft.updateColumns }
      : {}),
  };
}

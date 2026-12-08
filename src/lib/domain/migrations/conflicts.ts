import type { ConflictDiffResponse, MigrationResponse } from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";

// The Conflicts tab's reading of a `conflict-diff` report (Phase 6 task 35, D16). Version 1
// reports leave the object, migration and operation fields `null`; each reads Unknown here rather
// than being guessed from the message (C43).

type Conflict = ConflictDiffResponse["conflicts_by_object"][number]["conflicts"][number];
type ObjectRef = NonNullable<Conflict["pending_object"]>;
type Severity = Conflict["severity"];

/** The schemas the row names in `affected_objects`, first-seen order; `public` when it names none. */
export function schemasOf(row: Pick<MigrationResponse, "affected_objects">): string[] {
  const names: string[] = [];
  for (const object of row.affected_objects ?? []) {
    const name = object.schema_name;
    if (name && !names.includes(name)) names.push(name);
  }
  return names.length > 0 ? names : ["public"];
}

/** "drop column public.orders.note", or `null` when the report did not say (version 1). */
export function objectSummary(ref: ObjectRef | null): string | null {
  if (!ref) return null;
  const path = [ref.schema_name, ref.table_name, ref.name].filter(Boolean).join(".");
  return [ref.operation, ref.type, path].filter(Boolean).join(" ");
}

/** The pending migration a conflict is about, by version and label, or `null` (version 1). */
export function pendingName(conflict: Conflict): string | null {
  const ref = conflict.pending_migration;
  return [ref?.version, ref?.label].filter(Boolean).join(" ") || null;
}

const SEVERITY = {
  info: { label: m.migrations_severity_info, tone: "neutral" },
  ordering: { label: m.migrations_severity_ordering, tone: "warning" },
  review_required: { label: m.migrations_severity_review, tone: "warning" },
  hard_block: { label: m.migrations_severity_hard_block, tone: "danger" },
} as const satisfies Record<Severity, { label: () => string; tone: string }>;

/** A severity's words and tone; one this build does not know shows as a hard block (C48). */
export function severityOf(severity: string): {
  label: string;
  tone: "neutral" | "warning" | "danger";
} {
  const entry = Object.hasOwn(SEVERITY, severity) ? SEVERITY[severity as Severity] : null;
  return entry ? { label: entry.label(), tone: entry.tone } : { label: severity, tone: "danger" };
}

/** Whether the server could not simulate all of the SQL, so the report is partial. */
export function isPartial(
  report: Pick<ConflictDiffResponse, "projection_complete" | "unsupported_sql_fragments">
): boolean {
  return !report.projection_complete || report.unsupported_sql_fragments.length > 0;
}

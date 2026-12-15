import type { MigrationResponse, ResolveConflictRequest } from "#lib/api/index.ts";

// Resolving a conflict (Phase 6 task 36, D16, D17). The server names the options; this module
// only keeps the ones that are resolve strategies, in a stable order, and checks a split's groups
// before they are sent. It decides nothing about which strategy is right.

export type Strategy = ResolveConflictRequest["strategy"];

const STRATEGIES = [
  "accept",
  "rebase",
  "squash",
  "split",
  "skip",
  "convert_to_rename",
] as const satisfies readonly Strategy[];

type Row = Pick<MigrationResponse, "conflicts_summary" | "statements">;

/**
 * The strategies the server offers for this row: its `conflicts_summary.options`, else the
 * report's `options`, limited to the six resolve strategies. `split` needs the parsed
 * `statements`; without them the server refuses it, so it is not offered (D17).
 */
export function resolveStrategies(row: Row, reportOptions: readonly string[] = []): Strategy[] {
  const options = row.conflicts_summary?.options ?? reportOptions;
  return STRATEGIES.filter(
    (strategy) => options.includes(strategy) && (strategy !== "split" || row.statements != null)
  );
}

/** Rebase and squash need a target: a pending migration of the same series. */
export const needsTarget = (strategy: Strategy): boolean =>
  strategy === "rebase" || strategy === "squash";

/** The pending rows a rebase or squash may target: same series, not this row. */
export function targetsFor(
  row: Pick<MigrationResponse, "id" | "series_id">,
  pending: readonly MigrationResponse[]
): MigrationResponse[] {
  return pending.filter(
    (other) =>
      other.id !== row.id &&
      other.series_id === row.series_id &&
      other.execution_status === "pending"
  );
}

export interface SplitDraft {
  /** One label per group, in order. */
  labels: string[];
  /** For each statement index, the group it goes to. */
  assignment: Record<number, number>;
}

export type SplitProblem = "group_count" | "empty_group" | "label" | "unassigned";

export const MIN_GROUPS = 2;
export const MAX_GROUPS = 100;

/** Why the draft cannot be sent, or the groups to send (statement indexes only, D17). */
export function splitGroups(
  statements: readonly { index: number }[],
  draft: SplitDraft
):
  | { ok: true; groups: { label: string; statement_indexes: number[] }[] }
  | { ok: false; problem: SplitProblem } {
  const count = draft.labels.length;
  if (count < MIN_GROUPS || count > MAX_GROUPS) return { ok: false, problem: "group_count" };
  const labels = draft.labels.map((label) => label.trim());
  if (labels.some((label) => label.length < 1 || label.length > 255)) {
    return { ok: false, problem: "label" };
  }
  const groups = labels.map((label) => ({ label, statement_indexes: [] as number[] }));
  for (const statement of statements) {
    const group = draft.assignment[statement.index];
    if (group === undefined || !groups[group]) return { ok: false, problem: "unassigned" };
    groups[group].statement_indexes.push(statement.index);
  }
  if (groups.some((group) => group.statement_indexes.length === 0)) {
    return { ok: false, problem: "empty_group" };
  }
  return { ok: true, groups };
}

/** A starting draft: two groups, the first statement in the first, the rest in the second. */
export function initialSplit(statements: readonly { index: number }[]): SplitDraft {
  const assignment: Record<number, number> = {};
  statements.forEach((statement, i) => (assignment[statement.index] = i === 0 ? 0 : 1));
  return { labels: ["", ""], assignment };
}

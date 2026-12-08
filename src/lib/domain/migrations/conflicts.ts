import type { RecordConflictSummaryView, ResolveConflictRequest } from "#lib/api/index.ts";

// Which of the server's conflict options are resolve strategies and which are links elsewhere
// (Phase 6 D16, D17). The order is the server's.

export type ResolveStrategy = ResolveConflictRequest["strategy"];
export type ConflictOption = RecordConflictSummaryView["options"][number];

const STRATEGIES = new Set<string>([
  "accept",
  "rebase",
  "skip",
  "squash",
  "split",
  "convert_to_rename",
] satisfies ResolveStrategy[]);

/**
 * The resolve strategies among `options`, in order. `split` is dropped when the detail's
 * `statements` is `null`: the server cannot parse the SQL and would answer `400`.
 */
export function resolveStrategies(
  options: readonly string[],
  { canSplit }: { canSplit: boolean }
): ResolveStrategy[] {
  return options.filter(
    (option): option is ResolveStrategy =>
      STRATEGIES.has(option) && (option !== "split" || canSplit)
  );
}

/** The options that are not strategies (`apply_predecessor_first`, `refresh`, ...): links. */
export function conflictLinks(options: readonly string[]): string[] {
  return options.filter((option) => !STRATEGIES.has(option));
}

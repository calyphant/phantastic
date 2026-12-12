// Labels for the compare page (Phase 6 task 61, D25): the severity of a merge conflict and of
// an overlap, and the label for a resolution strategy. Each map `satisfies` the generated enum,
// so a value added to `openapi.json` fails `pnpm check` until it is given a row here (A6).
import type { MergeConflictItem, MigrationSeriesCompareResponse } from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";
import type { Tone } from "#lib/components/badges/status.ts";

export type ConflictSeverity = MergeConflictItem["severity"];
export type OverlapSeverity = NonNullable<
  MigrationSeriesCompareResponse["affected_object_overlap"]
>[number]["severity"];
export type ResolutionStrategy = NonNullable<MergeConflictItem["suggested_strategies"]>[number];

export interface SeverityEntry {
  label: () => string;
  tone: Tone;
}

const CONFLICT_SEVERITY = {
  info: { label: m.branches_compare_conflict_severity_info, tone: "neutral" },
  ordering: { label: m.branches_compare_conflict_severity_ordering, tone: "neutral" },
  review_required: { label: m.branches_compare_conflict_severity_review, tone: "warning" },
  hard_block: { label: m.branches_compare_conflict_severity_hard, tone: "danger" },
} satisfies Record<ConflictSeverity, SeverityEntry>;

const OVERLAP_SEVERITY = {
  review: { label: m.branches_compare_overlap_severity_review, tone: "warning" },
  hard_blocked: { label: m.branches_compare_overlap_severity_hard, tone: "danger" },
} satisfies Record<OverlapSeverity, SeverityEntry>;

const RESOLUTION_STRATEGY = {
  rebase: m.branches_compare_strategy_rebase,
  squash: m.branches_compare_strategy_squash,
  rename: m.branches_compare_strategy_rename,
  accept: m.branches_compare_strategy_accept,
} satisfies Record<ResolutionStrategy, () => string>;

export function conflictSeverityEntry(severity: ConflictSeverity): SeverityEntry {
  return CONFLICT_SEVERITY[severity];
}

export function overlapSeverityEntry(severity: OverlapSeverity): SeverityEntry {
  return OVERLAP_SEVERITY[severity];
}

export function resolutionStrategyLabel(strategy: ResolutionStrategy): () => string {
  return RESOLUTION_STRATEGY[strategy];
}

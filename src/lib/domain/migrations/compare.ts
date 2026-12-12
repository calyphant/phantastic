// Labels for the compare page (Phase 6 task 61, D25) and the history-diff panel (task 63):
// the severity of a merge conflict and of an overlap, the label for a resolution strategy,
// and the verb a schema change kind carries. Each map `satisfies` the generated enum, so a
// value added to `openapi.json` fails `pnpm check` until it is given a row here (A6).
import type {
  ChangeKind,
  MergeConflictItem,
  MigrationSeriesCompareResponse,
} from "#lib/api/index.ts";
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

// A change kind is an object plus a verb; the panel groups by the object and badges the verb,
// so the two together say what happened without rendering the wire value (C27, C29).
const CHANGE_VERB = {
  table_added: m.migrations_compare_verb_added,
  table_dropped: m.migrations_compare_verb_dropped,
  column_added: m.migrations_compare_verb_added,
  column_dropped: m.migrations_compare_verb_dropped,
  column_modified: m.migrations_compare_verb_modified,
  column_type_changed: m.migrations_compare_verb_changed,
  column_renamed: m.migrations_compare_verb_renamed,
  index_added: m.migrations_compare_verb_added,
  index_dropped: m.migrations_compare_verb_dropped,
  constraint_added: m.migrations_compare_verb_added,
  constraint_modified: m.migrations_compare_verb_modified,
  constraint_dropped: m.migrations_compare_verb_dropped,
  extension_added: m.migrations_compare_verb_added,
  extension_dropped: m.migrations_compare_verb_dropped,
  enum_added: m.migrations_compare_verb_added,
  enum_modified: m.migrations_compare_verb_modified,
  enum_dropped: m.migrations_compare_verb_dropped,
  sequence_added: m.migrations_compare_verb_added,
  sequence_dropped: m.migrations_compare_verb_dropped,
  foreign_key_added: m.migrations_compare_verb_added,
  foreign_key_dropped: m.migrations_compare_verb_dropped,
  foreign_key_modified: m.migrations_compare_verb_modified,
  vector_dimension_changed: m.migrations_compare_verb_changed,
  column_not_null_added: m.migrations_compare_verb_added,
  column_not_null_dropped: m.migrations_compare_verb_dropped,
  column_default_changed: m.migrations_compare_verb_changed,
  primary_key_changed: m.migrations_compare_verb_changed,
  index_modified: m.migrations_compare_verb_modified,
  enum_value_added: m.migrations_compare_verb_added,
  enum_value_removed: m.migrations_compare_verb_dropped,
} satisfies Record<ChangeKind, () => string>;

export function conflictSeverityEntry(severity: ConflictSeverity): SeverityEntry {
  return CONFLICT_SEVERITY[severity];
}

export function overlapSeverityEntry(severity: OverlapSeverity): SeverityEntry {
  return OVERLAP_SEVERITY[severity];
}

export function resolutionStrategyLabel(strategy: ResolutionStrategy): () => string {
  return RESOLUTION_STRATEGY[strategy];
}

export function changeKindVerb(kind: ChangeKind): () => string {
  return CHANGE_VERB[kind];
}

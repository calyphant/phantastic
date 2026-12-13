import ArchiveIcon from "@lucide/svelte/icons/archive";
import BanIcon from "@lucide/svelte/icons/ban";
import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
import CircleDashedIcon from "@lucide/svelte/icons/circle-dashed";
import CircleDotIcon from "@lucide/svelte/icons/circle-dot";
import CircleXIcon from "@lucide/svelte/icons/circle-x";
import ClockIcon from "@lucide/svelte/icons/clock";
import DownloadIcon from "@lucide/svelte/icons/download";
import EyeIcon from "@lucide/svelte/icons/eye";
import GitMergeIcon from "@lucide/svelte/icons/git-merge";
import HourglassIcon from "@lucide/svelte/icons/hourglass";
import LayersIcon from "@lucide/svelte/icons/layers";
import LifeBuoyIcon from "@lucide/svelte/icons/life-buoy";
import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
import MoonIcon from "@lucide/svelte/icons/moon";
import ShieldCheckIcon from "@lucide/svelte/icons/shield-check";
import SkipForwardIcon from "@lucide/svelte/icons/skip-forward";
import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
import Undo2Icon from "@lucide/svelte/icons/undo-2";
import UnplugIcon from "@lucide/svelte/icons/unplug";
import type { Component } from "svelte";
import type {
  BackupStatus,
  ConnectionLifecycleState,
  ConnectionStatus,
  DiffJobStatus,
  MigrationResponse,
  MigrationSeriesCompareResponse,
  MigrationSeriesResponse,
  NotificationOutboxStatus,
  PromotionDriftReport,
  PromotionRunResponse,
  RestoreJobResponse,
  RestoreSessionState,
} from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";

// Every state the API names gets an icon and a word, so none relies on colour (C29). Each map
// `satisfies` the generated enum: a value added to `openapi.json` fails `pnpm check` until it is
// given a row here.

export type Tone = "neutral" | "progress" | "success" | "warning" | "danger";

export interface StatusEntry {
  label: () => string;
  icon: Component;
  tone: Tone;
  /** The icon turns, for a state that is still moving. Reduced motion stops it. */
  spin?: boolean;
}

type MigrationStatus = NonNullable<MigrationResponse["status"]>;
type JobStatus = DiffJobStatus | RestoreJobResponse["status"];
type SeriesStatus = MigrationSeriesResponse["status"];
type MergeStatus = NonNullable<MigrationSeriesCompareResponse["merge_status"]>;
type PromotionStatus = PromotionRunResponse["status"];
type DriftStatus = PromotionDriftReport["status"];
type FindingSeverity = "hard_block" | "requires_review" | "warning";

const pending: StatusEntry = { label: m.status_pending, icon: ClockIcon, tone: "neutral" };
const failed: StatusEntry = { label: m.status_failed, icon: CircleXIcon, tone: "danger" };
const applied: StatusEntry = { label: m.status_applied, icon: CircleCheckIcon, tone: "success" };
const applying: StatusEntry = {
  label: m.status_applying,
  icon: LoaderCircleIcon,
  tone: "progress",
  spin: true,
};

const connection = {
  active: { label: m.status_active, icon: CircleCheckIcon, tone: "success" },
  sleeping: { label: m.status_sleeping, icon: MoonIcon, tone: "neutral" },
  unreachable: { label: m.status_unreachable, icon: UnplugIcon, tone: "danger" },
  degraded: { label: m.status_degraded, icon: TriangleAlertIcon, tone: "warning" },
} satisfies Record<ConnectionStatus, StatusEntry>;

const baseline = {
  baseline_required: { label: m.status_baseline_required, icon: HourglassIcon, tone: "warning" },
  ready: { label: m.status_ready, icon: CircleCheckIcon, tone: "success" },
} satisfies Record<ConnectionLifecycleState, StatusEntry>;

const migration = {
  applied,
  failed,
  pending,
  applying,
  blocked_validation: { label: m.status_blocked_validation, icon: BanIcon, tone: "danger" },
  blocked_conflict: { label: m.status_blocked_conflict, icon: GitMergeIcon, tone: "danger" },
  superseded: { label: m.status_superseded, icon: LayersIcon, tone: "neutral" },
  skipped: { label: m.status_skipped, icon: SkipForwardIcon, tone: "neutral" },
  "needs-review": { label: m.status_needs_review, icon: EyeIcon, tone: "warning" },
} satisfies Record<MigrationStatus, StatusEntry>;

const backup = {
  pending,
  failed,
  running: { label: m.status_running, icon: LoaderCircleIcon, tone: "progress", spin: true },
  completed: { label: m.status_completed, icon: CircleCheckIcon, tone: "success" },
  restored: { label: m.status_restored, icon: Undo2Icon, tone: "success" },
} satisfies Record<BackupStatus, StatusEntry>;

const restore = {
  applied,
  applying,
  proposed: { label: m.status_proposed, icon: CircleDashedIcon, tone: "neutral" },
  preflighted: { label: m.status_preflighted, icon: ShieldCheckIcon, tone: "neutral" },
  snapshot_staged: { label: m.status_snapshot_staged, icon: CircleDotIcon, tone: "progress" },
  snapshot_downloaded: {
    label: m.status_snapshot_downloaded,
    icon: DownloadIcon,
    tone: "progress",
  },
  needs_decision: { label: m.status_needs_decision, icon: EyeIcon, tone: "warning" },
  committed: { label: m.status_committed, icon: CircleCheckIcon, tone: "success" },
  aborted: { label: m.status_aborted, icon: BanIcon, tone: "neutral" },
  aborted_snapshot_expired: {
    label: m.status_aborted_snapshot_expired,
    icon: BanIcon,
    tone: "warning",
  },
  recovery_required: { label: m.status_recovery_required, icon: LifeBuoyIcon, tone: "danger" },
} satisfies Record<RestoreSessionState, StatusEntry>;

const job = {
  PENDING: pending,
  FAILED: failed,
  PROCESSING: { label: m.status_processing, icon: LoaderCircleIcon, tone: "progress", spin: true },
  COMPLETED: { label: m.status_completed, icon: CircleCheckIcon, tone: "success" },
  TIMEOUT: { label: m.status_timeout, icon: HourglassIcon, tone: "danger" },
} satisfies Record<JobStatus, StatusEntry>;

const series = {
  active: { label: m.branches_status_active, icon: CircleCheckIcon, tone: "success" },
  archived: { label: m.branches_status_archived, icon: ArchiveIcon, tone: "neutral" },
  merged: { label: m.branches_status_merged, icon: GitMergeIcon, tone: "neutral" },
  abandoned: { label: m.branches_status_abandoned, icon: BanIcon, tone: "neutral" },
} satisfies Record<SeriesStatus, StatusEntry>;

// The merge readiness of a compare read (Phase 6 task 61, D25): the doc's "clean, conflicts,
// blocked" badge text is stale against the enum, so this map is the verdict the page shows.
const merge = {
  safe: { label: m.branches_compare_merge_safe, icon: CircleCheckIcon, tone: "success" },
  requires_review: { label: m.branches_compare_merge_review, icon: EyeIcon, tone: "warning" },
  hard_blocked: { label: m.branches_compare_merge_blocked, icon: BanIcon, tone: "danger" },
  resolved: { label: m.branches_compare_merge_resolved, icon: CircleCheckIcon, tone: "success" },
} satisfies Record<MergeStatus, StatusEntry>;

// A promotion run's status (Phase 6 task 67, D27): draft and drift-checking are still moving,
// blocked stops the wizard, ready waits for import or apply, and the terminal states are the
// outcome.
const promotion = {
  draft: { label: m.status_draft, icon: CircleDashedIcon, tone: "neutral" },
  drift_checking: {
    label: m.status_drift_checking,
    icon: LoaderCircleIcon,
    tone: "progress",
    spin: true,
  },
  blocked: { label: m.status_blocked, icon: BanIcon, tone: "danger" },
  ready: { label: m.status_ready, icon: CircleCheckIcon, tone: "success" },
  applying,
  applied,
  failed,
  failed_partial: {
    label: m.status_failed_partial,
    icon: TriangleAlertIcon,
    tone: "warning",
  },
  cancelled: { label: m.status_cancelled, icon: BanIcon, tone: "neutral" },
  cancelled_after_partial_failure: {
    label: m.status_cancelled_after_partial_failure,
    icon: TriangleAlertIcon,
    tone: "warning",
  },
  abandoned: { label: m.status_abandoned, icon: BanIcon, tone: "neutral" },
} satisfies Record<PromotionStatus, StatusEntry>;

// A drift report's status (Phase 6 task 67, D27): clean means the target matches the expected
// base, warning and requires-review need a person to look, hard-block stops the wizard.
const drift = {
  clean: { label: m.status_drift_clean, icon: CircleCheckIcon, tone: "success" },
  warning: { label: m.status_drift_warning, icon: TriangleAlertIcon, tone: "warning" },
  requires_review: { label: m.status_drift_requires_review, icon: EyeIcon, tone: "warning" },
  hard_block: { label: m.status_drift_hard_block, icon: BanIcon, tone: "danger" },
} satisfies Record<DriftStatus, StatusEntry>;

// One drift finding's severity (Phase 6 task 68, D27): the same words as the report's status,
// one finding at a time.
const finding = {
  hard_block: { label: m.status_finding_hard_block, icon: BanIcon, tone: "danger" },
  requires_review: { label: m.status_finding_requires_review, icon: EyeIcon, tone: "warning" },
  warning: { label: m.status_finding_warning, icon: TriangleAlertIcon, tone: "warning" },
} satisfies Record<FindingSeverity, StatusEntry>;

// A delivery outbox row's status (Phase 6 task 78, D30): failed and dead-lettered need a person.
const delivery = {
  pending,
  sent: { label: m.status_sent, icon: CircleCheckIcon, tone: "success" },
  failed,
  dead_lettered: { label: m.status_dead_lettered, icon: ArchiveIcon, tone: "warning" },
  cancelled: { label: m.status_cancelled, icon: BanIcon, tone: "neutral" },
} satisfies Record<NotificationOutboxStatus, StatusEntry>;

const MAPS = {
  connection,
  baseline,
  migration,
  backup,
  restore,
  job,
  series,
  merge,
  promotion,
  drift,
  finding,
  delivery,
} as const;

export type StatusKind = keyof typeof MAPS;

/**
 * The entry for a state, or `null` for one this build does not know: a newer server can send a
 * value the generated enum does not have yet, and that is shown as unknown, never guessed.
 */
export function statusEntry(kind: StatusKind, value: string): StatusEntry | null {
  const map: Readonly<Record<string, StatusEntry>> = MAPS[kind];
  return Object.hasOwn(map, value) ? map[value] : null;
}

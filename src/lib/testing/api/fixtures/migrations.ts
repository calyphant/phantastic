import type {
  ApprovalCommentResponse,
  ApprovalRequestResponse,
  ApprovalStatusResponse,
  ApplyFailedEvent,
  ApplyStatusResponse,
  ApplyWindowListResponse,
  ApplyWindowResponse,
  DriftFinding,
  DriftStatusResponse,
  ForceApplyAuditListResponse,
  LegacyMigrationEvent,
  MigrationEventListResponse,
  MigrationRolloutDiagnosticsResponse,
  BackupListResponse,
  ConflictDiffResponse,
  GovernancePolicyReadResponse,
  GovernancePolicyResponse,
  MergeConflictsResponse,
  MigrationProjectionItem,
  MigrationResponse,
  MigrationSeriesCompareResponse,
  MigrationSeriesMigrationResponse,
  MigrationSeriesResponse,
  MigrationSeriesTreeResponse,
  PendingConflictsResponse,
  PromotionDriftReport,
  PromotionItemResponse,
  PromotionRunResponse,
  RenameResolutionSuggestionResponse,
  RewindPlanResponse,
  RollbackSimulationResponse,
  SeriesSimulationResponse,
} from "#lib/api/generated/types.gen.ts";
import { readOnlyConnection } from "./connections.ts";
import { governancePolicy } from "./schema.ts";
import { people, workspaces } from "./teams.ts";
import { CONNECTION_ID } from "./tables.ts";

// Phase 6 task 18: migrations fixtures, typed against the generated shapes so a contract change
// fails `pnpm check` here first. The timeline is 230 rows across three series, in the server's
// order (oldest first), with every display status, origin and governance field represented.

export const SERIES = {
  main: { id: "5e000000-0000-4000-8000-000000000001", name: "main" },
  billing: { id: "5e000000-0000-4000-8000-000000000002", name: "billing-v2" },
  archived: { id: "5e000000-0000-4000-8000-000000000003", name: "spike-search" },
  /** A merged branch: forked from main, merged back into it (Phase 6 task 56). */
  feature: { id: "5e000000-0000-4000-8000-000000000004", name: "feature-x" },
} as const;

const USER = "11111111-1111-4111-8111-111111111111";

/** A stable UUID for row `n` (1-based), so specs can address rows by position. */
export const migrationId = (n: number): string =>
  `a0000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

/** A pending, ungoverned row on the active branch; every field the timeline reads is set. */
export function migrationRow(
  n: number,
  overrides: Partial<MigrationResponse> = {}
): MigrationResponse {
  const created = new Date(Date.UTC(2026, 10, 1, 9, 0, 0) + n * 3_600_000).toISOString();
  return {
    id: migrationId(n),
    connection_id: CONNECTION_ID,
    version: `20261101${n.toString().padStart(6, "0")}`,
    label: `Migration ${n}`,
    up_sql: `ALTER TABLE public.orders ADD COLUMN note_${n} text;`,
    down_sql: `ALTER TABLE public.orders DROP COLUMN note_${n};`,
    checksum: `sha256:${n.toString(16).padStart(8, "0")}`,
    order_index: n,
    applied: false,
    applied_at: null,
    applied_by: null,
    rolled_back_at: null,
    error: null,
    syntax_valid: true,
    has_conflict: false,
    generated_by: "manual",
    created_at: created,
    created_by: USER,
    execution_status: "pending",
    status: "pending",
    status_label: "Pending",
    derived_status: "pending",
    series_id: SERIES.main.id,
    series_name: SERIES.main.name,
    series_status: "active",
    is_active_series: true,
    is_archived_series: false,
    is_baseline: false,
    provenance: "manual",
    actor_kind: "user",
    is_external_capture: false,
    risk_level: "safe",
    risk_reasons: [],
    affected_objects: [
      {
        name: `note_${n}`,
        operation: "add",
        schema_name: "public",
        table_name: "orders",
        type: "column",
      },
    ],
    pending_predecessor_count: 0,
    approval_status: null,
    apply_window_status: null,
    backup_requirement: null,
    apply_lease_state: null,
    force_apply_allowed: false,
    force_apply_requirements: null,
    statements: null,
    ...overrides,
  };
}

const applied = (n: number, extra: Partial<MigrationResponse> = {}) =>
  migrationRow(n, {
    applied: true,
    applied_at: new Date(Date.UTC(2026, 10, 1, 10, 0, 0) + n * 3_600_000).toISOString(),
    applied_by: USER,
    execution_status: "applied",
    status: "applied",
    status_label: "Applied",
    derived_status: "applied",
    ...extra,
  });

/**
 * 230 rows: 200 applied on main, then the interesting tail. Rows on `billing-v2` and the archived
 * spike interleave with main's, as the server returns them when the scope is All branches.
 */
export const timeline: MigrationResponse[] = [
  ...Array.from({ length: 200 }, (_, i) => applied(i + 1)),
  // An archived branch's applied row: no Delete (D6).
  applied(201, {
    series_id: SERIES.archived.id,
    series_name: SERIES.archived.name,
    series_status: "archived",
    is_active_series: false,
    is_archived_series: true,
    generated_by: "auto",
  }),
  // A rolled-back row: no Delete (ROLLED_BACK_HISTORY_IMMUTABLE).
  applied(202, {
    rolled_back_at: "2026-11-10T08:00:00.000Z",
    generated_by: "ai",
  }),
  // A baseline: no Rollback.
  applied(203, {
    is_baseline: true,
    migration_kind: "baseline",
    generated_by: "baseline",
    down_sql: null,
  }),
  // An external capture.
  applied(204, {
    provenance: "external",
    actor_kind: "external",
    is_external_capture: true,
    generated_by: "auto",
    label: "Changes made outside Calyphant",
  }),
  // A failed apply, with its error (D6: Retry apply and Delete, no Rollback).
  migrationRow(205, {
    execution_status: "failed",
    status: "failed",
    status_label: "Failed",
    derived_status: "failed",
    error: 'column "note_205" of relation "orders" already exists',
    label: "Add order note",
  }),
  // Pending rows on main with governance blockers, each alone.
  migrationRow(206, {
    label: "Drop legacy carts",
    risk_level: "destructive",
    risk_reasons: ["Drops table public.legacy_carts and its 12,400 rows"],
    up_sql: "DROP TABLE public.legacy_carts;",
    down_sql: null,
    approval_status: "pending",
    required_approvals: 2,
    received_approvals: 1,
    status: "needs-review",
    status_label: "Needs review",
    generated_by: "diff",
  }),
  migrationRow(207, {
    label: "Index orders by customer",
    risk_level: "risky",
    risk_reasons: ["Builds an index on a table of 2.1M rows"],
    apply_window_status: {
      required: true,
      status: "blocked",
      window_id: "f0000000-0000-4000-8000-000000000001",
      next_window: {
        id: "f0000000-0000-4000-8000-000000000001",
        name: "Weeknights",
        connection_id: CONNECTION_ID,
        days_of_week: [0, 1, 2, 3, 4],
        start_time: "22:00",
        end_time: "02:00",
        timezone: "Europe/Berlin",
        applies_to_risk_levels: ["risky", "destructive"],
        next_start_at: "2026-12-08T21:00:00.000Z",
      },
    },
    pending_predecessor_count: 1,
  }),
  migrationRow(208, {
    label: "Backfill invoice totals",
    risk_level: null,
    risk_reasons: [],
    backup_requirement: {
      required: true,
      status: "missing",
      backup_id: null,
      backup_freshness_minutes: 60,
    },
    pending_predecessor_count: 2,
    generated_by: "query_editor",
  }),
  migrationRow(209, {
    label: "Rename customers.email",
    has_conflict: true,
    pending_predecessor_count: 3,
    conflicts_summary: {
      has_conflicts: true,
      count: 1,
      severity: "hard_block",
      summary: "Renames a column another pending migration changes",
      codes: ["SAME_COLUMN_CONFLICT"],
      options: ["rebase", "skip", "convert_to_rename", "apply_predecessor_first"],
    },
    generated_by: "unknown_writer_v9",
  }),
  // A status this build does not know: the generic badge with the server's label, no actions.
  migrationRow(210, {
    status: "quarantined" as MigrationResponse["status"],
    status_label: "Quarantined",
    execution_status: "pending",
    pending_predecessor_count: 4,
  }),
  // Rows on billing-v2 (not the active branch).
  ...Array.from({ length: 10 }, (_, i) =>
    migrationRow(211 + i, {
      label: `Billing change ${i + 1}`,
      series_id: SERIES.billing.id,
      series_name: SERIES.billing.name,
      is_active_series: false,
      generated_by: i % 2 ? "ai" : "manual",
    })
  ),
  // A superseded row and a skipped row on main.
  migrationRow(221, {
    execution_status: "superseded",
    status: "superseded",
    status_label: "Superseded",
    superseded_by_migration_id: migrationId(222),
  }),
  migrationRow(222, {
    label: "Split part 1",
    generated_by: "restore",
    pending_predecessor_count: 5,
  }),
  migrationRow(223, {
    execution_status: "skipped",
    status: "skipped",
    status_label: "Skipped",
  }),
  ...Array.from({ length: 7 }, (_, i) =>
    migrationRow(224 + i, { label: `Queued change ${i + 1}`, pending_predecessor_count: 6 + i })
  ),
];

/** The server's page of the timeline: `limit` rows from `offset`, in order. */
export const timelinePage = (offset: number, limit: number): MigrationResponse[] =>
  timeline.slice(offset, offset + limit);

/** A destructive pending row with every governance field set. */
export const governedRow = (): MigrationResponse =>
  migrationRow(300, {
    label: "Drop audit_log",
    risk_level: "destructive",
    risk_reasons: ["Drops table public.audit_log"],
    up_sql: "DROP TABLE public.audit_log;",
    approval_status: "pending",
    required_approvals: 1,
    received_approvals: 0,
    backup_requirement: {
      required: true,
      status: "stale",
      backup_id: null,
      backup_freshness_minutes: 30,
    },
    apply_window_status: { required: true, status: "allowed", window_id: null, next_window: null },
    force_apply_allowed: true,
    force_apply_requirements: {
      allowed_roles: ["owner", "admin"],
      backup_id_required: true,
      backup_required: true,
      confirmation_required: true,
      emergency_force_apply_allowed: false,
      reason_required: true,
      role_allowed: true,
    },
    requires_confirmation: true,
  });

/** No apply lease. */
export const leaseFree: ApplyStatusResponse = { applying: false };

/** The lease held by another person's apply of row 206. */
export const leaseHeld: ApplyStatusResponse = {
  applying: true,
  migration_id: migrationId(206),
  migration_version: migrationRow(206).version,
  started_at: "2026-12-08T09:12:00.000Z",
  user_id: USER,
};

export const noConflicts: PendingConflictsResponse = {
  conflicted_count: 0,
  conflicts: [],
  divergent_head_versions: [],
  has_divergent_heads: false,
  pending_count: 14,
  resolution_options: [],
  summary: "No pending migrations conflict.",
};

export const conflictReport: PendingConflictsResponse = {
  conflicted_count: 2,
  pending_count: 14,
  has_divergent_heads: true,
  divergent_head_versions: [migrationRow(209).version, migrationRow(220).version],
  resolution_options: ["rebase", "skip", "convert_to_rename"],
  summary: "2 pending migrations change public.customers.email.",
  conflicts: [
    {
      conflict_id: "c0000000-0000-4000-8000-000000000001",
      code: "SAME_COLUMN_CONFLICT",
      severity: "hard_block",
      message: "Both migrations change public.customers.email.",
      migration_id: migrationId(209),
      migration_label: "Rename customers.email",
      migration_version: migrationRow(209).version,
      affected_object_path: "public.customers.email",
      affected_objects: ["public.customers.email"],
      can_auto_resolve: false,
      requires_approval: false,
      dependency_edge: null,
      incoming_migration: null,
      incoming_object: null,
      operation_pair: null,
      pending_migration: null,
      pending_object: null,
      sql_snippets: { incoming: null, pending: null },
      suggested_actions: ["review"],
    },
  ],
};

/** The policy with no governance at all: no review, window, backup or force rules. */
export const ungovernedPolicy: GovernancePolicyResponse = {
  ...governancePolicy,
  review_required_risk_levels: [],
  min_approvals_by_risk: {},
  apply_window_required_risk_levels: [],
  backup_required_risk_levels: [],
  active_series_switch_allowed_roles: ["owner", "admin", "editor"],
};

/** The section's policy read: the workspace default, with editors allowed to switch branches. */
export const policyRead: GovernancePolicyReadResponse = {
  policy: null,
  effective_policy: {
    ...governancePolicy,
    active_series_switch_allowed_roles: ["owner", "admin", "editor"],
  },
  requested_scope: {
    scope_kind: "connection",
    connection_id: CONNECTION_ID,
    workspace_id: governancePolicy.workspace_id,
  },
};

/**
 * The section's policy read with an explicit connection policy: review and backups are set by
 * this connection, the rest is inherited from the workspace default (Phase 6 task 49, D20).
 */
export const policyReadWithExplicit: GovernancePolicyReadResponse = {
  policy: {
    ...governancePolicy,
    connection_id: CONNECTION_ID,
    scope_kind: "connection",
    version: 3,
    review_required_risk_levels: ["destructive"],
    min_approvals_by_risk: { destructive: 2 },
    self_approval_allowed: true,
    backup_required_risk_levels: ["destructive", "security_sensitive"],
    backup_freshness_minutes: 60,
    event_retention_days: null,
  },
  effective_policy: {
    ...governancePolicy,
    connection_id: CONNECTION_ID,
    scope_kind: "connection",
    version: 3,
    review_required_risk_levels: ["destructive"],
    min_approvals_by_risk: { destructive: 2 },
    self_approval_allowed: true,
    backup_required_risk_levels: ["destructive", "security_sensitive"],
    backup_freshness_minutes: 60,
    event_retention_days: 90,
  },
  requested_scope: {
    scope_kind: "connection",
    connection_id: CONNECTION_ID,
    workspace_id: governancePolicy.workspace_id,
  },
};

/**
 * The connection's apply windows (Phase 6 tasks 51 and 52, D21): an overnight window on Monday
 * and Sunday nights, a weekday-morning window, and a workspace-wide weekend window that names no
 * connection and is inactive.
 */
export const applyWindows: ApplyWindowResponse[] = [
  {
    id: "b0000000-0000-4000-8000-000000000001",
    workspace_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    connection_id: CONNECTION_ID,
    name: "Nightly maintenance",
    timezone: "Europe/Berlin",
    days_of_week: [0, 6],
    start_time: "22:00:00",
    end_time: "02:00:00",
    applies_to_risk_levels: ["risky", "destructive"],
    is_active: true,
    created_by: "11111111-1111-4111-8111-111111111111",
    created_at: "2026-12-01T12:00:00.000Z",
    updated_at: "2026-12-01T12:00:00.000Z",
  },
  {
    id: "b0000000-0000-4000-8000-000000000002",
    workspace_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    connection_id: CONNECTION_ID,
    name: "Weekday mornings",
    timezone: "UTC",
    days_of_week: [0, 1, 2, 3, 4],
    start_time: "02:00:00",
    end_time: "06:00:00",
    applies_to_risk_levels: ["destructive"],
    is_active: true,
    created_by: "11111111-1111-4111-8111-111111111111",
    created_at: "2026-12-01T12:00:00.000Z",
    updated_at: "2026-12-01T12:00:00.000Z",
  },
  {
    id: "b0000000-0000-4000-8000-000000000003",
    workspace_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    connection_id: null,
    name: "Weekend freeze",
    timezone: "America/New_York",
    days_of_week: [5, 6],
    start_time: "00:00:00",
    end_time: "23:59:00",
    applies_to_risk_levels: [],
    is_active: false,
    created_by: "11111111-1111-4111-8111-111111111111",
    created_at: "2026-12-01T12:00:00.000Z",
    updated_at: "2026-12-01T12:00:00.000Z",
  },
];

/** The apply windows as the list returns them (Phase 6 task 51, D21). */
export const applyWindowList: ApplyWindowListResponse = {
  items: applyWindows,
  total: 3,
  limit: 100,
  offset: 0,
};

/** Drift that was never scanned: unknown, not clean (Phase 6 task 53, D22). */
export const driftNeverScanned: DriftStatusResponse = {
  consecutive_failures: 0,
  detected_at: null,
  last_attempt_at: null,
  last_error: null,
  last_scan_at: null,
};

/** Drift scans failing three times in a row, the last one on TLS (Phase 6 task 53, D22). */
export const driftFailing: DriftStatusResponse = {
  consecutive_failures: 3,
  detected_at: null,
  last_attempt_at: "2026-12-08T09:00:00.000Z",
  last_error: "TLS_FAILED",
  last_scan_at: "2026-12-07T09:00:00.000Z",
};

/** Drift found outside Calyphant and not yet adopted (Phase 6 tasks 53 and 54, D22). */
export const driftDetected: DriftStatusResponse = {
  consecutive_failures: 0,
  detected_at: "2026-12-08T08:30:00.000Z",
  last_attempt_at: "2026-12-08T08:30:00.000Z",
  last_error: null,
  last_scan_at: "2026-12-08T08:30:00.000Z",
};

/** A clean recent scan: nothing outstanding, nothing failing (Phase 6 task 53, D22). */
export const driftClean: DriftStatusResponse = {
  consecutive_failures: 0,
  detected_at: null,
  last_attempt_at: "2026-12-08T09:00:00.000Z",
  last_error: null,
  last_scan_at: "2026-12-08T09:00:00.000Z",
};

/** The section's policy read with drift detected (Phase 6 tasks 53 and 54, D22). */
export const policyReadWithDrift: GovernancePolicyReadResponse = {
  ...policyRead,
  drift: driftDetected,
};

/**
 * The force-apply log (Phase 6 task 55): one audit with no snapshots recorded, one with both a
 * conflict and an approval snapshot.
 */
export const forceAudits: ForceApplyAuditListResponse = {
  items: [
    {
      id: "f0000000-0000-4000-8000-000000000001",
      workspace_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      connection_id: CONNECTION_ID,
      migration_id: migrationId(205),
      forced_by: "11111111-1111-4111-8111-111111111111",
      reason: "Emergency hotfix for production outage",
      risk_level: "destructive",
      conflict_snapshot: null,
      approval_snapshot: null,
      backup_id: null,
      created_at: "2026-12-08T03:00:00.000Z",
    },
    {
      id: "f0000000-0000-4000-8000-000000000002",
      workspace_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      connection_id: CONNECTION_ID,
      migration_id: migrationId(207),
      forced_by: "11111111-1111-4111-8111-111111111111",
      reason: "Release train could not wait for the window",
      risk_level: "risky",
      conflict_snapshot: {
        schema_version: 2,
        has_conflicts: true,
        severity: "hard_block",
        conflicts: [
          {
            affected_object_path: "public.customers.email",
            affected_objects: ["public.customers.email"],
            can_auto_resolve: false,
            code: "SAME_COLUMN_CONFLICT",
            conflict_id: "c00000000000000000000000000000001",
            dependency_edge: null,
            incoming_migration: null,
            incoming_object: null,
            message: "Both migrations change public.customers.email.",
            operation_pair: null,
            pending_migration: null,
            pending_object: null,
            requires_approval: false,
            severity: "hard_block",
            sql_snippets: { incoming: null, pending: null },
            suggested_actions: ["review"],
          },
        ],
        divergent_heads: null,
        options: ["rebase", "review"],
        projection_details: null,
        summary: "2 pending migrations change public.customers.email.",
      },
      approval_snapshot: {
        migration_id: migrationId(207),
        approval_required: true,
        status: "approved",
        approval_request_id: "d0000000-0000-4000-8000-000000000001",
        required_approvals: 1,
        received_approvals: 1,
        reviewers: [
          {
            reviewer_id: "11111111-1111-4111-8111-111111111111",
            decision: "approved",
            comment: null,
            created_at: "2026-12-08T02:00:00.000Z",
          },
        ],
        rejection_reason: null,
        expires_at: null,
      },
      backup_id: "b0000000-0000-4000-8000-000000000003",
      created_at: "2026-12-08T02:30:00.000Z",
    },
  ],
  total: 2,
  limit: 50,
  offset: 0,
};

/** Rollout diagnostics with two findings (Phase 6 task 55). */
export const diagnosticsReport: MigrationRolloutDiagnosticsResponse = {
  contract: "migration_rollout_diagnostics.v1",
  workspace_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  connection_id: CONNECTION_ID,
  generated_at: "2026-12-08T09:00:00.000Z",
  status: "warning",
  total_findings: 2,
  checks: {
    orphaned_series_ids: {
      count: 1,
      items: [
        {
          id: "g0000000-0000-4000-8000-000000000001",
          workspace_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          connection_id: CONNECTION_ID,
          reason: "migration_series_missing",
          active_series_id: null,
          series_id: "5e000000-0000-4000-8000-000000000099",
        },
      ],
    },
    expired_approvals_not_marked_expired: {
      count: 1,
      items: [
        {
          id: "g0000000-0000-4000-8000-000000000002",
          workspace_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          connection_id: CONNECTION_ID,
          approval_request_id: "d0000000-0000-4000-8000-000000000002",
          expires_at: "2026-12-01T00:00:00.000Z",
        },
      ],
    },
    malformed_schema_change_metadata: { count: 0, items: [] },
    missing_approval_records_for_review_required_migrations: { count: 0, items: [] },
    invalid_parent_chains: { count: 0, items: [] },
    stale_apply_leases: { count: 0, items: [] },
    promotion_runs_stuck_non_terminal: { count: 0, items: [] },
    governance_policies_invalid: { count: 0, items: [] },
    migration_event_backfill_boundaries: { count: 0, items: [] },
    notification_outbox_failures_phase7_events: { count: 0, items: [] },
    projection_cache_stale: { count: 0, items: [] },
    retention_exceeded: { count: 0, items: [] },
  },
  backfill_safety: {
    migration_series_backfill_required: false,
    approval_backfill_required: false,
    event_backfill_required: false,
    deployment_lifecycle_boundary: "Lifecycle events that cannot be reconstructed start here.",
  },
};

/** The connection's backups, newest first as the server lists them: two completed, one failed. */
export const backupList: BackupListResponse = {
  limit: 50,
  offset: 0,
  total: 3,
  backups: [
    {
      id: "b0000000-0000-4000-8000-000000000003",
      label: "Before release 41",
      status: "completed",
      format: "calyph",
      created_at: "2026-12-08T08:40:00.000Z",
      completed_at: "2026-12-08T08:44:00.000Z",
      part_count: 1,
      privilege_warnings: [],
      schema_order_index: 200,
    },
    {
      id: "b0000000-0000-4000-8000-000000000002",
      label: "Nightly",
      status: "failed",
      format: "calyph",
      created_at: "2026-12-08T02:00:00.000Z",
      part_count: 0,
      privilege_warnings: [],
      schema_order_index: 200,
    },
    {
      id: "b0000000-0000-4000-8000-000000000001",
      label: "Nightly",
      status: "completed",
      format: "calyph",
      created_at: "2026-12-07T02:00:00.000Z",
      completed_at: "2026-12-07T02:06:00.000Z",
      part_count: 1,
      privilege_warnings: [],
      schema_order_index: 198,
    },
  ],
};

const WORKSPACE = governancePolicy.workspace_id;

/** Row 205's failed apply, as the governance event log records it. */
export const applyFailedEvent: ApplyFailedEvent = {
  id: "e0000000-0000-4000-8000-000000000002",
  event_type: "migration_apply_failed",
  actor_id: USER,
  connection_id: CONNECTION_ID,
  workspace_id: WORKSPACE,
  migration_id: migrationId(205),
  created_at: "2026-11-10T09:05:00.000Z",
  payload: {
    code: "APPLY_FAILED",
    message: 'column "note_205" of relation "orders" already exists',
    migration_id: migrationId(205),
    migration_version: migrationRow(205).version,
  },
  payload_hash: "sha256:02",
  previous_event_hash: "sha256:01",
  redacted_fields: [],
};

/** An event from before the typed log: its original type is kept, its payload is opaque. */
export const legacyEvent: LegacyMigrationEvent = {
  id: "e0000000-0000-4000-8000-000000000001",
  event_type: "legacy_unclassified",
  recorded_event_type: "migration_created",
  actor_id: USER,
  connection_id: CONNECTION_ID,
  workspace_id: WORKSPACE,
  migration_id: migrationId(205),
  created_at: "2026-11-09T22:00:00.000Z",
  payload: {},
  payload_hash: "sha256:01",
  previous_event_hash: null,
  redacted_fields: [],
};

/** A migration's History, newest first. */
export const eventsOf = (id: string): MigrationEventListResponse => {
  const items = [applyFailedEvent, legacyEvent].filter((event) => event.migration_id === id);
  return { items, total: items.length, limit: 50, offset: 0 };
};

const projection = (
  complete: boolean
): ConflictDiffResponse["incoming_projected_object_summary"] => ({
  projected_schema: {
    database: "app",
    enums: [],
    extensions: [],
    pg_version: "16.4",
    schemas: [],
    tables: [],
  },
  projected_schema_epoch_marker: "epoch-1",
  projection_complete: complete,
  projection_confidence: complete ? "complete" : "partial",
  simulation_errors: [],
  unsupported_sql_fragments: [],
  validation_summary: { checks: [], valid: true },
  warnings: [],
});

/** Row 209's conflict report for `public`: one object, one hard block, fully simulated. */
export const conflictDiff = (schemaName = "public"): ConflictDiffResponse => ({
  contract: "migration_conflict_diff.v1",
  migration_id: migrationId(209),
  connection_id: CONNECTION_ID,
  series_id: SERIES.main.id,
  projection_complete: true,
  unsupported_sql_fragments: [],
  before_live_object_summary: {
    database: "app",
    enums: [],
    extensions: [],
    pg_version: "16.4",
    schemas: [schemaName],
    sequences: [],
    tables: [],
  },
  incoming_projected_object_summary: projection(true),
  pending_projected_object_summary: projection(true),
  final_projected_object_if_applied_in_current_order: projection(true),
  conflicts_by_object:
    schemaName === "public"
      ? [
          {
            object_path: "public.customers.email",
            conflicts: [
              {
                conflict_id: "c0000000-0000-4000-8000-000000000001",
                code: "SAME_COLUMN_CONFLICT",
                severity: "hard_block",
                message: "Both migrations change public.customers.email.",
                affected_object_path: "public.customers.email",
                affected_objects: ["public.customers.email"],
                can_auto_resolve: false,
                requires_approval: true,
                dependency_edge: null,
                incoming_migration: { label: "Rename customers.email" },
                incoming_object: {
                  name: "email",
                  operation: "rename",
                  schema_name: "public",
                  table_name: "customers",
                  type: "column",
                },
                operation_pair: { incoming: "rename", pending: "alter_type" },
                pending_migration: {
                  id: migrationId(220),
                  label: "Billing change 10",
                  order_index: 220,
                  series_id: SERIES.billing.id,
                  version: migrationRow(220).version,
                },
                pending_object: {
                  name: "email",
                  operation: "alter_type",
                  schema_name: "public",
                  table_name: "customers",
                  type: "column",
                },
                sql_snippets: {
                  incoming: "ALTER TABLE public.customers RENAME COLUMN email TO email_address;",
                  pending: "ALTER TABLE public.customers ALTER COLUMN email TYPE citext;",
                },
                suggested_actions: ["review"],
              },
            ],
          },
        ]
      : [],
  sql_preview: {
    incoming: "ALTER TABLE public.customers RENAME COLUMN email TO email_address;",
    pending: [
      {
        migration_id: migrationId(220),
        version: migrationRow(220).version,
        label: "Billing change 10",
        sql: "ALTER TABLE public.customers ALTER COLUMN email TYPE citext;",
      },
    ],
  },
  recommended_actions: [
    { code: "rebase", label: "Rebase onto the pending migration" },
    { code: "convert_to_rename", label: "Convert to a rename" },
  ],
});

/**
 * A version 1 report: the conflict names no object, migration or operation, and one statement
 * could not be simulated, so the report is partial.
 */
export const conflictDiffV1 = (): ConflictDiffResponse => {
  const report = conflictDiff();
  const [object] = report.conflicts_by_object;
  return {
    ...report,
    projection_complete: false,
    unsupported_sql_fragments: [
      {
        migration_id: migrationId(209),
        reason: "DO blocks are not simulated",
        redacted_sql_snippet: "DO $$ ... $$;",
        statement_index: 2,
      },
    ],
    conflicts_by_object: [
      {
        object_path: object!.object_path,
        conflicts: object!.conflicts.map((conflict) => ({
          ...conflict,
          code: "LEGACY_UNCLASSIFIED",
          severity: "review_required",
          conflict_id: null,
          affected_object_path: null,
          incoming_migration: null,
          incoming_object: null,
          operation_pair: null,
          pending_migration: null,
          pending_object: null,
          requires_approval: false,
          sql_snippets: { incoming: null, pending: null },
        })),
      },
    ],
    sql_preview: { incoming: null, pending: [] },
    recommended_actions: [],
  };
};

/** Row 209's rename suggestions: one column rename, high confidence. */
export const renameSuggestions = (): RenameResolutionSuggestionResponse => ({
  contract: "migration_rename_resolution_suggestion.v1",
  migration_id: migrationId(209),
  connection_id: CONNECTION_ID,
  required_approval: true,
  required_confirmation: false,
  auto_applied: false,
  risks: ["Queries that read customers.email will break."],
  suggestions: [
    {
      confidence: "high",
      old_object: {
        type: "column",
        schema_name: "public",
        table_name: "customers",
        name: "email",
        data_type: "text",
        signature: null,
      },
      new_object: {
        type: "column",
        schema_name: "public",
        table_name: "customers",
        name: "email_address",
        data_type: "text",
        signature: null,
      },
      generated_sql_suggestion:
        "ALTER TABLE public.customers RENAME COLUMN email TO email_address;",
      risks: ["Views on customers.email need updating."],
      required_approval: true,
      required_confirmation: true,
      resolution_path: "requires_new_migration",
      auto_apply: false,
      statement_indexes: [0, 1],
    },
  ],
});

/** Row 209 as the detail reads it: parsed into three statements (D17). */
export const conflictedDetail = (): MigrationResponse =>
  migrationRow(209, {
    ...timeline[208],
    up_sql:
      "ALTER TABLE public.customers ADD COLUMN email_address text;\nUPDATE public.customers SET email_address = email;\nALTER TABLE public.customers DROP COLUMN email;",
    statements: [
      { index: 0, sql: "ALTER TABLE public.customers ADD COLUMN email_address text;" },
      { index: 1, sql: "UPDATE public.customers SET email_address = email;" },
      { index: 2, sql: "ALTER TABLE public.customers DROP COLUMN email;" },
    ],
  });

// Phase 6 tasks 42 to 46: the approval of row 206 (Drop legacy carts), requested by Cleo and
// approved once by Bea of the two approvals its risk needs, with one comment in its thread.

const APPROVAL_ID = "a1000000-0000-4000-8000-000000000206";

export const approvalRequest = (
  overrides: Partial<ApprovalRequestResponse> = {}
): ApprovalRequestResponse => ({
  id: APPROVAL_ID,
  workspace_id: governancePolicy.workspace_id,
  connection_id: CONNECTION_ID,
  migration_id: migrationId(206),
  status: "pending",
  risk_level: "destructive",
  reason: "Legacy carts were retired in March; the table only holds stale rows.",
  required_approvals: 2,
  received_approvals: 1,
  created_by: people.cleo.id,
  backup_id: null,
  expires_at: "2026-12-12T17:00:00Z",
  created_at: "2026-12-07T09:30:00Z",
  updated_at: "2026-12-07T11:02:00Z",
  reviewers: [
    {
      id: "a2000000-0000-4000-8000-000000000001",
      reviewer_id: people.bea.id,
      decision: "approved",
      comment: "Checked the row counts; nothing reads this table.",
      created_at: "2026-12-07T11:02:00Z",
    },
  ],
  ...overrides,
});

/** `approval-status` as the server derives it from a request. */
export const approvalStatusOf = (request: ApprovalRequestResponse): ApprovalStatusResponse => ({
  migration_id: request.migration_id,
  approval_required: true,
  status: request.status,
  approval_request_id: request.id,
  required_approvals: request.required_approvals,
  received_approvals: request.received_approvals,
  expires_at: request.expires_at,
  rejection_reason:
    request.status === "rejected"
      ? ((request.reviewers ?? []).find((r) => r.decision === "rejected")?.comment ?? null)
      : null,
  reviewers: request.reviewers ?? [],
});

export const approvalComment = (
  overrides: Partial<ApprovalCommentResponse> = {}
): ApprovalCommentResponse => ({
  id: "a3000000-0000-4000-8000-000000000001",
  workspace_id: governancePolicy.workspace_id,
  connection_id: CONNECTION_ID,
  approval_request_id: APPROVAL_ID,
  migration_id: migrationId(206),
  author_id: people.cleo.id,
  comment: "Backup from this morning is attached to the request.",
  created_at: "2026-12-07T09:35:00Z",
  ...overrides,
});

/**
 * Branches (Phase 6 tasks 56–63, D23–D26): the series tree, one compare, the merge conflicts
 * and one simulation, typed against the generated shapes. The tree's `migrations` arrays are the
 * timeline rows grouped by series, chained by `parent_id` in the server's order, so the canvas
 * can draw chain, fork, merge, conflict and lineage edges from this one read. The merged
 * `feature-x` branch is not in the timeline: its two migrations exist only as tree nodes.
 */

/** A timeline row as a tree node, chained after `parentId` in its series. */
export function seriesMigration(
  row: MigrationResponse,
  parentId: string | null
): MigrationSeriesMigrationResponse {
  return {
    id: row.id,
    label: row.label,
    version: row.version,
    order_index: row.order_index,
    parent_id: parentId,
    applied: row.applied,
    execution_status: row.execution_status,
    superseded_by_migration_id: row.superseded_by_migration_id ?? null,
    series_name: row.series_name,
    series_status: row.series_status,
    approval_status: row.approval_status,
    is_active_series: row.is_active_series,
    is_archived_series: row.is_archived_series,
  };
}

const seriesRows = (seriesId: string): MigrationResponse[] =>
  timeline.filter((row) => row.series_id === seriesId);

const chained = (rows: MigrationResponse[]): MigrationSeriesMigrationResponse[] =>
  rows.map((row, index) =>
    seriesMigration(row, index === 0 ? null : (rows[index - 1]?.id ?? null))
  );

const emptySummaries: Pick<
  MigrationSeriesResponse,
  "approval_summary" | "conflict_summary" | "deletion_policy_state" | "retention_policy_state"
> = {
  approval_summary: {
    approved_count: 0,
    by_status: {},
    expired_count: 0,
    pending_count: 0,
    rejected_count: 0,
    request_count: 0,
    required_approvals: 0,
  },
  conflict_summary: { codes: [], count: 0, has_conflicts: false, severities: [] },
  deletion_policy_state: { blocked_reasons: [], eligible: true },
  retention_policy_state: { reason: null, retained: false, retention_hold: false },
};

function seriesResponse(
  series: (typeof SERIES)[keyof typeof SERIES],
  migrations: MigrationSeriesMigrationResponse[],
  overrides: Partial<MigrationSeriesResponse> = {}
): MigrationSeriesResponse {
  const applied = migrations.filter((m) => m.execution_status === "applied").length;
  const failed = migrations.filter((m) => m.execution_status === "failed").length;
  const pending = migrations.filter((m) => m.execution_status === "pending").length;
  const last = migrations[migrations.length - 1];
  return {
    ...emptySummaries,
    id: series.id,
    name: series.name,
    status: "active",
    is_active: false,
    connection_id: CONNECTION_ID,
    workspace_id: governancePolicy.workspace_id,
    applied_count: applied,
    pending_count: pending,
    failed_count: failed,
    migrations,
    head_migration: last ?? null,
    tail_migration: migrations[0] ?? null,
    last_activity_at: "2026-12-08T09:00:00.000Z",
    retention_hold: false,
    ...overrides,
  };
}

/** The merged branch's two migrations: 231 applied, 232 pending, forked from main row 200. */
const featureMigrations: MigrationSeriesMigrationResponse[] = [
  {
    id: migrationId(231),
    label: "Feature change 1",
    version: "20261101000231",
    order_index: 231,
    parent_id: null,
    applied: true,
    execution_status: "applied",
    superseded_by_migration_id: null,
    series_name: SERIES.feature.name,
    series_status: "merged",
    is_active_series: false,
    is_archived_series: false,
  },
  {
    id: migrationId(232),
    label: "Feature change 2",
    version: "20261101000232",
    order_index: 232,
    parent_id: migrationId(231),
    applied: false,
    execution_status: "pending",
    superseded_by_migration_id: null,
    series_name: SERIES.feature.name,
    series_status: "merged",
    is_active_series: false,
    is_archived_series: false,
  },
];

const mainSeries = seriesResponse(SERIES.main, chained(seriesRows(SERIES.main.id)), {
  is_active: true,
  description: "The main line every new migration joins.",
  conflict_summary: {
    codes: ["SAME_COLUMN_CONFLICT"],
    count: 1,
    has_conflicts: true,
    severities: ["hard_block"],
  },
  approval_summary: {
    approved_count: 0,
    by_status: { pending: 1 },
    expired_count: 0,
    pending_count: 1,
    rejected_count: 0,
    request_count: 1,
    required_approvals: 2,
  },
});
const billingSeries = seriesResponse(SERIES.billing, chained(seriesRows(SERIES.billing.id)), {
  base_migration_id: migrationId(200),
  description: "Billing changes, forked from main.",
});
const archivedSeries = seriesResponse(SERIES.archived, chained(seriesRows(SERIES.archived.id)), {
  status: "archived",
  archived_at: "2026-11-20T08:00:00.000Z",
  description: "Spike: search ranking experiment.",
});
const featureSeries = seriesResponse(SERIES.feature, featureMigrations, {
  status: "merged",
  base_migration_id: migrationId(200),
  merged_into_series_id: SERIES.main.id,
  merged_into_migration_id: migrationId(200),
  merged_at: "2026-11-25T08:00:00.000Z",
  description: "Feature work merged back into main.",
});

/** The one tree read (D23): four series, one conflict edge, main active. */
export const seriesTree: MigrationSeriesTreeResponse = {
  active_series_id: SERIES.main.id,
  conflict_edges: [
    {
      migration_id: migrationId(209),
      blocker_migration_id: migrationId(211),
      severity: "hard_block",
      code: "SAME_COLUMN_CONFLICT",
    },
  ],
  contract: "migration_series_tree.v1",
  items: [mainSeries, billingSeries, archivedSeries, featureSeries],
  limit: 500,
  offset: 0,
  total: 4,
};

/** A tree item by id, as `GET .../series/{series_id}` answers it. */
export const seriesById = (id: string): MigrationSeriesResponse =>
  seriesTree.items.find((item) => item.id === id) ?? mainSeries;

/** A compare migration: the tree node's id, label, version, order and checksum. */
const compareMigration = (row: MigrationResponse) => ({
  applied: row.applied,
  checksum: row.checksum,
  id: row.id,
  label: row.label,
  order_index: row.order_index,
  parent_id: null,
  version: row.version,
});

/** `billing-v2` against `main`: one overlap on `public.customers.email`, review needed. */
export const seriesCompare: MigrationSeriesCompareResponse = {
  source_series_id: SERIES.billing.id,
  target_series_id: SERIES.main.id,
  common_ancestor: compareMigration(timeline[199]!),
  common_ancestor_status: "found",
  migrations_only_in_source: seriesRows(SERIES.billing.id).map(compareMigration),
  migrations_only_in_target: seriesRows(SERIES.main.id)
    .filter((row) => row.order_index >= 206 && row.order_index <= 210)
    .map(compareMigration),
  affected_object_overlap: [
    {
      conflict_id: "c0000000-0000-4000-8000-000000000001",
      is_destructive: false,
      name: "public.customers.email",
      schema_name: "public",
      severity: "review",
      source_migrations: [
        {
          migration_id: migrationId(209),
          operation: "rename",
          source: "sql_parser",
          version: timeline[208]!.version,
        },
      ],
      suggested_strategies: ["rebase", "squash", "rename", "accept"],
      table_name: "customers",
      type: "column",
      target_migrations: [
        {
          migration_id: migrationId(211),
          operation: "add",
          source: "sql_parser",
          version: timeline[210]!.version,
        },
      ],
    },
  ],
  sql_checksum_overlap: [],
  conflict_severity_summary: {
    affected_object_overlap_count: 1,
    destructive_overlap: false,
    severity: "review",
    sql_checksum_overlap_count: 0,
    warning_count: 1,
  },
  projected_validation: {
    base_schema_epoch: 42,
    checks: [],
    codes: [],
    error_codes: [],
    full_projection_ran: true,
    governance_policy_checks: [],
    governance_policy_error_codes: [],
    projected_schema_epoch_marker: "epoch-43",
    projection_complete: false,
    projection_confidence: "partial",
    projection_error_codes: null,
    projection_errors: null,
    projection_lookup_warning: null,
    valid: true,
  },
  projection_uncertainty: {
    codes: [],
    fallback: null,
    uncertain: false,
    unsupported_sql_fragments: null,
  },
  merge_status: "requires_review",
  warnings: ["One overlap needs review before merging."],
};

type MergeConflict = NonNullable<MergeConflictsResponse["conflicts"]>[number];
const mergeConflict = (conflict: MergeConflict): MergeConflict => conflict;

/** Two conflicts on `billing-v2` into `main`, with merging hard-blocked (D25). */
export const mergeConflictsBlocked: MergeConflictsResponse = {
  can_merge: false,
  source_series_id: SERIES.billing.id,
  target_series_id: SERIES.main.id,
  merge_status: "hard_blocked",
  total_conflicts: 2,
  conflicts: [
    mergeConflict({
      conflict_id: "c0000000-0000-4000-8000-000000000001",
      name: "public.customers.email",
      schema_name: "public",
      table_name: "customers",
      type: "column",
      severity: "hard_block",
      is_destructive: false,
      suggested_strategies: ["rebase", "rename", "accept"],
      source_migrations: [
        {
          migration_id: migrationId(209),
          operation: "rename",
          source: "sql_parser",
          version: timeline[208]!.version,
        },
      ],
      target_migrations: [
        {
          migration_id: migrationId(211),
          operation: "add",
          source: "sql_parser",
          version: timeline[210]!.version,
        },
      ],
    }),
    mergeConflict({
      conflict_id: "c0000000-0000-4000-8000-000000000002",
      name: "public.orders.note_206",
      schema_name: "public",
      table_name: "orders",
      type: "column",
      severity: "review_required",
      is_destructive: false,
      suggested_strategies: ["squash", "accept"],
      source_migrations: [
        {
          migration_id: migrationId(212),
          operation: "add",
          source: "sql_parser",
          version: timeline[211]!.version,
        },
      ],
      target_migrations: [
        {
          migration_id: migrationId(206),
          operation: "add",
          source: "sql_parser",
          version: timeline[205]!.version,
        },
      ],
    }),
  ],
};

/** The same two conflicts, but with merging allowed once each has a resolution. */
export const mergeConflictsReady: MergeConflictsResponse = {
  ...mergeConflictsBlocked,
  can_merge: true,
  merge_status: "requires_review",
};

/** A billing projection item, from its timeline row. */
const projectionItem = (row: MigrationResponse): MigrationProjectionItem => ({
  checksum: row.checksum,
  generated_by: row.generated_by,
  has_conflict: false,
  id: row.id,
  label: row.label,
  order_index: row.order_index,
  parent_id: null,
  series_id: SERIES.billing.id,
  source_action: "add_column",
  source_domain: "migrations",
  syntax_valid: true,
  version: row.version,
});

/**
 * Simulating `billing-v2` (D26): partial confidence — one `CREATE EXTENSION` statement cannot be
 * projected, so the result says so instead of claiming a complete projection.
 */
export const seriesSimulation: SeriesSimulationResponse = {
  base_schema_epoch_used: 42,
  contract: "migration_series_simulation.v1",
  dependency_graph: { edges: [], nodes: [] },
  live_state: {},
  ordered_migrations_included: seriesRows(SERIES.billing.id).map(projectionItem),
  pending_head_migration_used: projectionItem(seriesRows(SERIES.billing.id).at(-1)!),
  pending_projected_state: {
    database: null,
    enums: [],
    extensions: [],
    pg_version: null,
    schemas: [],
    tables: [],
  },
  projected_schema_epoch_marker: "epoch-43",
  projection_complete: false,
  projection_completeness: {
    complete: false,
    confidence: "partial",
    reason_codes: ["UNSUPPORTED_SQL"],
    uncertain_state_present: false,
    unsupported_sql_present: true,
  },
  projection_confidence: "partial",
  simulation_errors: [],
  source_mappings: [],
  unsupported_or_uncertain_state: true,
  unsupported_sql_fragments: [
    {
      migration_id: migrationId(215),
      reason: "CREATE EXTENSION is not projected",
      redacted_sql_snippet: "CREATE EXTENSION ...",
      statement_index: 0,
    },
  ],
  validation_summary: {
    checks: [
      {
        code: "SIMULATION_PARTIAL",
        message: "One statement could not be projected; the result is partial.",
        passed: false,
        severity: "warning",
      },
    ],
    valid: false,
  },
  warnings: [
    {
      code: "PARTIAL_PROJECTION",
      message: "One statement could not be projected; the result is partial.",
      migration_id: migrationId(215),
      object_ref: null,
      severity: "warning",
    },
  ],
};

/** A promotion run (Phase 6 tasks 66 to 70, D27): a draft from billing-v2 to Replica. */
export function promotionRun(overrides: Partial<PromotionRunResponse> = {}): PromotionRunResponse {
  return {
    id: "9a000000-0000-4000-8000-000000000001",
    workspace_id: workspaces.owner.id,
    source_connection_id: CONNECTION_ID,
    source_series_id: SERIES.billing.id,
    target_connection_id: readOnlyConnection.id,
    target_environment_id: "e1000000-0000-4000-8000-000000000001",
    status: "draft",
    bundle_checksum: "sha256:00000000",
    bundle_export_id: null,
    drift_report: null,
    items: [],
    created_at: "2026-12-13T00:00:00+00:00",
    updated_at: "2026-12-13T00:00:00+00:00",
    ...overrides,
  };
}

/** One item of a promotion run, pending and not yet imported. */
export function promotionItem(
  overrides: Partial<PromotionItemResponse> = {}
): PromotionItemResponse {
  return {
    id: "8a000000-0000-4000-8000-000000000001",
    order_index: 0,
    source_migration_id: migrationId(201),
    status: "pending",
    target_migration_id: null,
    created_at: "2026-12-13T00:00:00+00:00",
    ...overrides,
  };
}

/** One drift finding: a table that exists only on the target. */
export function driftFinding(overrides: Partial<DriftFinding> = {}): DriftFinding {
  return {
    affected_by_promotion: true,
    code: "TARGET_ONLY_CHANGE",
    drift_category: "target_only_object",
    extension: null,
    hard_block_reason: null,
    message: "Table orders_extra exists on the target.",
    object_key: "public.orders_extra",
    object_kind: "table",
    object_name: "orders_extra",
    review_reason: null,
    schema_name: "public",
    scope: "promoted_affected_object",
    severity: "warning",
    source_migration_id: null,
    table_name: "orders_extra",
    target_migration_id: null,
    ...overrides,
  };
}

/** A drift report with one warning finding, checked Dec 1, 2026. */
export function promotionDriftReport(
  overrides: Partial<PromotionDriftReport> = {}
): PromotionDriftReport {
  return {
    expected_base_source: {
      bundle_checksum: "sha256:11111111",
      captured_at: "2026-12-01T00:00:00.000Z",
      reason: null,
      schema_checksum: "sha256:11111111",
      source: "source_export_snapshot",
    },
    expected_schema_checksum: "sha256:11111111",
    findings: [driftFinding()],
    introspection_timestamp: "2026-12-01T00:00:00.000Z",
    status: "warning",
    target_schema_checksum: "sha256:22222222",
    target_schema_epoch: 7,
    ...overrides,
  };
}

/**
 * A rollback-to simulation (Phase 6 task 73, D29): two hops back from migration 200 to 198,
 * dropping the note column migration 200 added and restoring nothing, with the row-level loss
 * the server cannot estimate (`estimated_rows_at_risk: null`).
 */
export function rollbackSimulation(
  overrides: Partial<RollbackSimulationResponse> = {}
): RollbackSimulationResponse {
  return {
    target_migration_id: migrationId(198),
    live_head_migration_id: migrationId(200),
    hops: 2,
    requires_snapshot: true,
    projection_complete: true,
    data_loss_estimate: {
      risk: "lossy",
      snapshot_required_hops: 1,
      estimated_rows_at_risk: null,
      reason: "Row-level loss cannot be estimated from schema-only simulation.",
    },
    reason_codes: [],
    projected_schema: {
      calyph_schema_version: 2,
      tables: {
        orders: {
          schema: "public",
          kind: "table",
          primary_key: ["id"],
          columns: [],
          indexes: [],
          foreign_keys: [],
          unique_constraints: [],
          check_constraints: [],
          rls: null,
          policies: [],
          grants: null,
          row_count_estimate: null,
        },
      },
    },
    dropped_objects: ["public.orders.note_200"],
    restored_objects: [],
    ...overrides,
  };
}

/** A rewind plan (Phase 6 task 74, D29): two hops back from migration 200 to 198. */
export function rewindPlan(overrides: Partial<RewindPlanResponse> = {}): RewindPlanResponse {
  return {
    target_migration_id: migrationId(198),
    live_head_migration_id: migrationId(200),
    hops: 2,
    requires_snapshot: true,
    reversibility: "snapshot_required",
    migration_ids: [migrationId(200), migrationId(199)],
    versions: ["202611010000200", "202611010000199"],
    sql: [
      "ALTER TABLE public.orders DROP COLUMN note_200;",
      "ALTER TABLE public.orders DROP COLUMN note_199;",
    ],
    combined_sql:
      "ALTER TABLE public.orders DROP COLUMN note_200;\nALTER TABLE public.orders DROP COLUMN note_199;",
    risk_level: "destructive",
    risk_reasons: ["Dropping column note_200 will cause permanent data loss."],
    ...overrides,
  };
}

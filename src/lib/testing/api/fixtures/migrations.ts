import type {
  ApprovalCommentResponse,
  ApprovalRequestResponse,
  ApprovalStatusResponse,
  ApplyFailedEvent,
  ApplyStatusResponse,
  LegacyMigrationEvent,
  MigrationEventListResponse,
  BackupListResponse,
  ConflictDiffResponse,
  GovernancePolicyReadResponse,
  GovernancePolicyResponse,
  MigrationResponse,
  PendingConflictsResponse,
  RenameResolutionSuggestionResponse,
} from "#lib/api/generated/types.gen.ts";
import { governancePolicy } from "./schema.ts";
import { people } from "./teams.ts";
import { CONNECTION_ID } from "./tables.ts";

// Phase 6 task 18: migrations fixtures, typed against the generated shapes so a contract change
// fails `pnpm check` here first. The timeline is 230 rows across three series, in the server's
// order (oldest first), with every display status, origin and governance field represented.

export const SERIES = {
  main: { id: "5e000000-0000-4000-8000-000000000001", name: "main" },
  billing: { id: "5e000000-0000-4000-8000-000000000002", name: "billing-v2" },
  archived: { id: "5e000000-0000-4000-8000-000000000003", name: "spike-search" },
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

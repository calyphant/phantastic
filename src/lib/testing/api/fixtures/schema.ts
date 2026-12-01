import type {
  GovernancePolicyResponse,
  MigrationProjectionItem,
  PendingSchemaChange,
  ProjectedSchemaResponse,
  ProjectedTable,
  ProjectionBanner,
  ProjectionSource,
  SchemaEpochsResponse,
  SchemaSnapshotOutput,
  TableBlueprint,
  TableListResponse,
} from "#lib/api/generated/types.gen.ts";
import { SCHEMA_EPOCH } from "./tables";

// The Schema section's fixtures (Phase 5 task 16, the list's reads), typed by the generated types
// so a contract change breaks them at `pnpm check`. `public` holds every kind the list shows: a
// view, a materialized view, a table named `types`, an extension-owned table, a partitioned table
// with twelve partitions, a table never analysed (`null` estimate) and one with no rows (`0`).

const blueprint = (
  name: string,
  extra: Partial<TableBlueprint> = {},
  schema = "public"
): TableBlueprint => ({
  name,
  schema,
  kind: "table",
  is_partitioned: false,
  partition_of: null,
  row_count_estimate: 1_000,
  comment: null,
  ...extra,
});

const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));

/** `measurements_2026_01` to `_12`, each a partition of `measurements`. */
export const partitionNames = MONTHS.map((month) => `measurements_2026_${month}`);

export const schemaBlueprints: Record<string, TableBlueprint[]> = {
  public: [
    blueprint("users", { row_count_estimate: 1_284, comment: "People who can sign in." }),
    blueprint("orders", { row_count_estimate: 48_210 }),
    blueprint("employees", { row_count_estimate: 312, comment: "Each row names its manager." }),
    blueprint("a", { row_count_estimate: 0 }),
    blueprint("b", { row_count_estimate: null }),
    blueprint("types", { row_count_estimate: 14 }),
    blueprint("active_users", { kind: "view", row_count_estimate: null }),
    blueprint("daily_totals", { kind: "materialized_view", row_count_estimate: 365 }),
    blueprint("spatial_ref_sys", { row_count_estimate: 8_500, comment: "Owned by postgis." }),
    blueprint("measurements", { is_partitioned: true, row_count_estimate: 2_400_000 }),
    ...partitionNames.map((name) =>
      blueprint(name, {
        partition_of: { schema: "public", name: "measurements" },
        row_count_estimate: 200_000,
      })
    ),
    blueprint("audit_log", { row_count_estimate: 91_442 }),
    blueprint("legacy", { row_count_estimate: null }),
  ],
  sales: [
    blueprint("invoices", { row_count_estimate: 5_120 }, "sales"),
    blueprint("customers", { row_count_estimate: 830 }, "sales"),
  ],
  "Weird-Schema": [],
};

const NO_CONTEXT = {
  bundle_export_id: null,
  promotion_item_id: null,
  promotion_run_id: null,
  series_id: null,
  source_connection_id: null,
  source_migration_id: null,
  source_series_id: null,
};

/** The one pending migration in `public`: it adds `users.last_seen_at`. */
export const pendingMigration: MigrationProjectionItem = {
  id: "0b8f6c1e-7a52-4d0e-9a51-3d4f5e6a7b80",
  checksum: "c0ffee",
  generated_by: "schema_editor",
  has_conflict: false,
  label: "Add last_seen_at to users",
  order_index: 0,
  parent_id: null,
  series_id: null,
  source_action: "add_column",
  source_domain: "schema",
  syntax_valid: true,
  version: "20261201120000",
};

const pendingSource: ProjectionSource = {
  affected_object: {
    name: "last_seen_at",
    operation: "add",
    schema_name: "public",
    table_name: "users",
    type: "column",
  },
  context: NO_CONTEXT,
  migration_id: pendingMigration.id,
  migration_label: pendingMigration.label,
  migration_version: pendingMigration.version,
  source_action: "add_column",
  source_domain: "schema",
  source_type: "migration",
  statement_index: 0,
};

export const pendingChange: PendingSchemaChange = {
  affected_objects: [
    {
      name: "last_seen_at",
      operation: "add",
      schema_name: "public",
      table_name: "users",
      type: "column",
    },
  ],
  conflict_codes: [],
  conflict_options: [],
  conflict_severity: null,
  conflicts: null,
  label: pendingMigration.label,
  migration_id: pendingMigration.id,
  risk_level: "normal",
  source_action: "add_column",
  source_domain: "schema",
  status: "pending",
  version: pendingMigration.version,
};

const COMPLETE = {
  complete: true,
  confidence: "complete" as const,
  reason_codes: [],
  uncertain_state_present: false,
  unsupported_sql_present: false,
};

export const pendingBanner: ProjectionBanner = {
  affected_object_count: 1,
  contract: "pending_projection_banner.v1",
  destructive_migration_count: 0,
  fallback: null,
  high_risk_or_destructive: false,
  pending_count: 1,
  pending_head_migration: pendingMigration,
  projected_schema_epoch_marker: `${SCHEMA_EPOCH}:1`,
  projection_complete: true,
  projection_completeness: COMPLETE,
  projection_confidence: "complete",
  risk_levels: ["normal"],
  unsupported_sql_fragments: [],
  validation_codes: [],
};

/** The list read: `public` carries the pending banner, the rest have nothing pending. */
export function tableListOf(schema: string): TableListResponse {
  const tables = schemaBlueprints[schema] ?? [];
  const pending = schema === "public";
  return {
    tables,
    total: tables.length,
    pending_schema_changes: pending ? [pendingChange] : [],
    projection_banner: pending ? pendingBanner : null,
  };
}

export function epochsOf(schema: string): SchemaEpochsResponse {
  return { schema_name: schema, schema_epoch: SCHEMA_EPOCH, object_schema_epochs: [] };
}

const projectedTable = (
  table: TableBlueprint,
  sources: ProjectionSource[] = []
): ProjectedTable => ({
  name: table.name,
  schema_name: table.schema,
  kind: table.kind,
  comment: table.comment ?? null,
  row_count_estimate: table.row_count_estimate ?? null,
  columns: [],
  check_constraints: [],
  foreign_keys: [],
  indexes: [],
  policies: [],
  primary_key: null,
  rls: { enabled: false, forced: false, sources: [] },
  unique_constraints: [],
  view_definition: null,
  sources,
});

const emptySnapshot = (schema: string): SchemaSnapshotOutput => ({
  database: "app",
  enums: [],
  extensions: [],
  pg_version: "16.4",
  schemas: [schema],
  sequences: [],
  tables: [],
});

/** The projected read: `users` is changed by the pending migration; other schemas have nothing pending. */
export function projectedOf(schema: string): ProjectedSchemaResponse {
  const tables = (schemaBlueprints[schema] ?? []).map((t) =>
    projectedTable(t, schema === "public" && t.name === "users" ? [pendingSource] : [])
  );
  const projected = {
    database: "app",
    enums: [],
    extensions: [],
    pg_version: "16.4",
    schemas: [{ name: schema, comment: null, owner: "app_owner", sources: [] }],
    tables,
  };
  const pending = schema === "public";
  return {
    base_schema_epoch: SCHEMA_EPOCH,
    base_schema_epoch_used: SCHEMA_EPOCH,
    contract: "projected_schema.v1",
    dependency_graph: { nodes: [], edges: [] },
    live_state: emptySnapshot(schema),
    ordered_migrations_included: pending ? [pendingMigration] : [],
    pending_head_migration_used: pending ? pendingMigration : null,
    pending_projected_state: pending ? projected : null,
    projected_schema: projected,
    projected_schema_epoch_marker: `${SCHEMA_EPOCH}:${pending ? 1 : 0}`,
    projection_complete: true,
    projection_completeness: COMPLETE,
    projection_confidence: "complete",
    simulation_errors: [],
    source_mappings: [],
    unsupported_or_uncertain_state: false,
    unsupported_sql_fragments: [],
    validation_summary: { checks: [], valid: true },
    warnings: [],
  };
}

/** The workspace's governance policy: `security_sensitive` and `destructive` changes need review. */
export const governancePolicy: GovernancePolicyResponse = {
  active_series_switch_allowed_roles: ["owner", "admin"],
  ai_advisory_retention_days: null,
  apply_window_required_risk_levels: [],
  backup_freshness_minutes: null,
  backup_required_risk_levels: [],
  bundle_retention_days: null,
  connection_id: null,
  created_at: null,
  created_by: null,
  emergency_force_apply_allowed: false,
  environment_id: null,
  event_retention_days: null,
  force_apply_allowed_roles: ["owner"],
  force_apply_bypass_apply_windows: false,
  id: null,
  min_approvals_by_risk: { destructive: 1, security_sensitive: 1 },
  review_required_risk_levels: ["destructive", "security_sensitive"],
  scope_kind: "workspace",
  self_approval_allowed: false,
  sql_preview_redaction_policy: {
    additional_patterns: null,
    literal_replacement: null,
    max_length: null,
    redact_all_sql: null,
    redact_literals: null,
    replacement: null,
    sensitive_keywords: null,
  },
  updated_at: null,
  version: 1,
  workspace_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
};

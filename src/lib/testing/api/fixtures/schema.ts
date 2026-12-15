import type {
  AccessMatrixResponse,
  ColumnInfo,
  ProjectedColumn,
  ProjectedTableResponse,
  ConstraintListResponse,
  ReferencingForeignKeysResponse,
  TableDetailResponse,
  TableExportResponse,
  ExtensionListResponse,
  GovernancePolicyResponse,
  IndexMethodCatalog,
  MigrationProjectionItem,
  PendingSchemaChange,
  PolicyCapabilities,
  ProjectedSchemaResponse,
  ProjectedTable,
  ProjectionBanner,
  ProjectionSource,
  RoleListResponse,
  SchemaEpochsResponse,
  SchemaSnapshotOutput,
  SequenceListResponse,
  TableBlueprint,
  TableListResponse,
  TriggerFunctionListResponse,
  UserTypeListResponse,
} from "#lib/api/generated/types.gen.ts";
import { SCHEMA_EPOCH, tableDetails } from "./tables";

type ConstraintInfo = ConstraintListResponse["constraints"][number];
type ReferencingForeignKey = ReferencingForeignKeysResponse["referencing_foreign_keys"][number];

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

/** A relation of the `commerce` schema: its key, its foreign keys, and how many rows it holds. */
interface CommerceRelation {
  kind?: TableBlueprint["kind"];
  pk?: string[];
  /** Each foreign key: its columns, the table it references, and that table's schema. */
  fks?: [columns: string[], table: string, schema?: string][];
  rows?: number | null;
  partitioned?: boolean;
  partitionOf?: string;
}

/**
 * `commerce`: a realistic multi-tenant shop, for the diagram and its screenshots. It has
 * composite keys, a self reference (`categories.parent_id`), a cycle (`customers` and
 * `addresses`), several foreign keys between one pair (`orders` to `addresses`), keys into
 * another schema (`auth.users`, `billing.accounts`), views, a materialized view and a partitioned
 * table with its partitions.
 */
export const commerceRelations: Record<string, CommerceRelation> = {
  organizations: { pk: ["id"], fks: [[["billing_account_id"], "accounts", "billing"]], rows: 420 },
  users: {
    pk: ["id"],
    fks: [
      [["organization_id"], "organizations"],
      [["auth_user_id"], "users", "auth"],
    ],
    rows: 18_340,
  },
  roles: { pk: ["id"], fks: [[["organization_id"], "organizations"]], rows: 1_260 },
  memberships: {
    pk: ["organization_id", "user_id"],
    fks: [
      [["organization_id"], "organizations"],
      [["user_id"], "users"],
      [["role_id"], "roles"],
    ],
    rows: 19_002,
  },
  customers: {
    pk: ["id"],
    fks: [
      [["organization_id"], "organizations"],
      [["default_address_id"], "addresses"],
      [["user_id"], "users"],
    ],
    rows: 512_880,
  },
  addresses: { pk: ["id"], fks: [[["customer_id"], "customers"]], rows: 731_045 },
  categories: {
    pk: ["id"],
    fks: [
      [["organization_id"], "organizations"],
      [["parent_id"], "categories"],
    ],
    rows: 2_310,
  },
  products: {
    pk: ["id"],
    fks: [
      [["organization_id"], "organizations"],
      [["category_id"], "categories"],
    ],
    rows: 48_900,
  },
  product_variants: { pk: ["id"], fks: [[["product_id"], "products"]], rows: 166_421 },
  warehouses: {
    pk: ["id"],
    fks: [
      [["organization_id"], "organizations"],
      [["address_id"], "addresses"],
    ],
    rows: 38,
  },
  inventory_levels: {
    pk: ["variant_id", "warehouse_id"],
    fks: [
      [["variant_id"], "product_variants"],
      [["warehouse_id"], "warehouses"],
    ],
    rows: 1_204_377,
  },
  price_lists: { pk: ["id"], fks: [[["organization_id"], "organizations"]], rows: 96 },
  prices: {
    pk: ["price_list_id", "variant_id"],
    fks: [
      [["price_list_id"], "price_lists"],
      [["variant_id"], "product_variants"],
    ],
    rows: 410_552,
  },
  carts: { pk: ["id"], fks: [[["customer_id"], "customers"]], rows: 88_310 },
  cart_items: {
    pk: ["cart_id", "variant_id"],
    fks: [
      [["cart_id"], "carts"],
      [["variant_id"], "product_variants"],
    ],
    rows: 201_774,
  },
  coupons: { pk: ["id"], fks: [[["organization_id"], "organizations"]], rows: 3_120 },
  orders: {
    pk: ["id"],
    fks: [
      [["customer_id"], "customers"],
      [["billing_address_id"], "addresses"],
      [["shipping_address_id"], "addresses"],
      [["coupon_id"], "coupons"],
    ],
    rows: 2_940_118,
  },
  order_items: {
    pk: ["id"],
    fks: [
      [["order_id"], "orders"],
      [["variant_id"], "product_variants"],
    ],
    rows: 7_512_604,
  },
  coupon_redemptions: {
    pk: ["coupon_id", "order_id"],
    fks: [
      [["coupon_id"], "coupons"],
      [["order_id"], "orders"],
    ],
    rows: 311_908,
  },
  payments: {
    pk: ["id"],
    fks: [
      [["order_id"], "orders"],
      [["provider_account_id"], "accounts", "billing"],
    ],
    rows: 3_002_441,
  },
  refunds: {
    pk: ["id"],
    fks: [
      [["payment_id"], "payments"],
      [["order_item_id"], "order_items"],
    ],
    rows: 41_270,
  },
  shipments: {
    pk: ["id"],
    fks: [
      [["order_id"], "orders"],
      [["warehouse_id"], "warehouses"],
    ],
    rows: 2_788_031,
  },
  shipment_items: {
    pk: ["shipment_id", "order_item_id"],
    fks: [
      [["shipment_id"], "shipments"],
      [["order_item_id"], "order_items"],
    ],
    rows: 7_301_112,
  },
  invoices: { pk: ["id"], fks: [[["order_id"], "orders"]], rows: 2_901_337 },
  reviews: {
    pk: ["id"],
    fks: [
      [["product_id"], "products"],
      [["customer_id"], "customers"],
    ],
    rows: 640_219,
  },
  events: {
    pk: ["id", "occurred_at"],
    fks: [[["user_id"], "users"]],
    rows: 96_000_000,
    partitioned: true,
  },
  events_2026_11: { pk: ["id", "occurred_at"], rows: 47_500_000, partitionOf: "events" },
  events_2026_12: { pk: ["id", "occurred_at"], rows: 48_500_000, partitionOf: "events" },
  order_totals: { kind: "view", rows: null },
  active_carts: { kind: "view", rows: null },
  daily_revenue: { kind: "materialized_view", rows: 1_461 },
};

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
  commerce: Object.entries(commerceRelations).map(([name, r]) =>
    blueprint(
      name,
      {
        kind: r.kind ?? "table",
        is_partitioned: r.partitioned ?? false,
        partition_of: r.partitionOf ? { schema: "commerce", name: r.partitionOf } : null,
        row_count_estimate: r.rows === undefined ? 1_000 : r.rows,
      },
      "commerce"
    )
  ),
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
  rewind_allowed: true,
  rollback_to_allowed: true,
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

/** `GET /schema/index-methods`, as schema-editor.md shows it. */
export const indexMethods: IndexMethodCatalog = {
  index_methods: [
    {
      method: "btree",
      requires_extension: null,
      with_options: [],
      description: "Default B-tree index. Best for equality and range queries.",
    },
    {
      method: "hash",
      requires_extension: null,
      with_options: [],
      description: "Hash index. Equality comparisons only.",
    },
    {
      method: "gist",
      requires_extension: null,
      with_options: [],
      description: "Generalised Search Tree. Geometric, range, and full-text types.",
    },
    {
      method: "gin",
      requires_extension: null,
      with_options: [],
      description: "Generalised Inverted Index. Best for JSONB, arrays, full-text.",
    },
    {
      method: "spgist",
      requires_extension: null,
      with_options: [],
      description: "Space-partitioned GiST. IP ranges, geometric, text.",
    },
    {
      method: "brin",
      requires_extension: null,
      with_options: [],
      description: "Block Range Index. Very large, naturally-ordered tables.",
    },
    {
      method: "ivfflat",
      requires_extension: "vector",
      with_options: ["vector_lists"],
      description:
        "Approximate nearest-neighbour via IVFFlat. Requires pgvector. Faster build, lower recall than HNSW.",
    },
    {
      method: "hnsw",
      requires_extension: "vector",
      with_options: ["vector_m", "vector_ef_construction"],
      description:
        "Approximate nearest-neighbour via HNSW. Requires pgvector. Higher recall than IVFFlat, slower build.",
    },
    {
      method: "rum",
      requires_extension: "rum",
      with_options: [],
      description:
        "RUM index. Faster full-text search than GIN for phrase search and ranking queries.",
    },
    {
      method: "bloom",
      requires_extension: "bloom",
      with_options: [],
      description:
        "Bloom filter index. Low-storage equality index across many columns. Ships with PostgreSQL as an extension.",
    },
  ],
};

/** `GET /extensions/{id}`: `postgis` and `plpgsql` installed, `vector` not, one uncurated entry. */
export const extensionCatalogue: ExtensionListResponse = {
  installed_count: 2,
  total_available: 4,
  extensions: [
    {
      name: "plpgsql",
      display_name: "PL/pgSQL",
      installed: true,
      installed_version: "1.0",
      default_version: "1.0",
      description: "PL/pgSQL procedural language",
      category: "language",
      requires_superuser: false,
      is_curated: true,
      docs_url: null,
    },
    {
      name: "postgis",
      display_name: "PostGIS",
      installed: true,
      installed_version: "3.4.2",
      default_version: "3.4.2",
      description: "Geometry and geography types and functions",
      category: "geospatial",
      requires_superuser: false,
      is_curated: true,
      docs_url: "https://postgis.net/documentation/",
    },
    {
      name: "vector",
      display_name: "pgvector",
      installed: false,
      installed_version: null,
      default_version: "0.7.4",
      description: "Vector similarity search",
      category: "ai",
      requires_superuser: false,
      is_curated: true,
      docs_url: "https://github.com/pgvector/pgvector",
    },
    {
      name: "pg_custom_thing",
      display_name: "pg_custom_thing",
      installed: false,
      installed_version: null,
      default_version: "0.1",
      description: "",
      requires_superuser: true,
      is_curated: false,
      docs_url: null,
    },
  ],
};

/** `GET /schema/{id}/trigger-functions`: every schema's, one owned by an extension. */
export const triggerFunctions: TriggerFunctionListResponse = {
  total: 4,
  functions: [
    {
      schema: "public",
      name: "set_updated_at",
      language: "plpgsql",
      comment: "Sets updated_at to now().",
    },
    { schema: "public", name: "notify_audit", language: "plpgsql", comment: null },
    { schema: "public", name: "insert_active_user", language: "plpgsql", comment: null },
    {
      schema: "public",
      name: "postgis_cache_trigger",
      language: "c",
      owning_extension: "postgis",
      comment: null,
    },
  ],
};

/** `GET /schema/{id}/roles`: the connection's role, the two data-API roles, a group and a superuser. */
export const roles: RoleListResponse = {
  total: 5,
  roles: [
    {
      name: "app_owner",
      is_current: true,
      can_login: true,
      is_superuser: false,
      bypasses_rls: false,
      is_data_api_role: false,
    },
    {
      name: "anon",
      is_current: false,
      can_login: false,
      is_superuser: false,
      bypasses_rls: false,
      is_data_api_role: true,
    },
    {
      name: "authenticated",
      is_current: false,
      can_login: false,
      is_superuser: false,
      bypasses_rls: false,
      is_data_api_role: true,
    },
    {
      name: "reporting",
      is_current: false,
      can_login: false,
      is_superuser: false,
      bypasses_rls: false,
      is_data_api_role: false,
    },
    {
      name: "admin",
      is_current: false,
      can_login: true,
      is_superuser: true,
      bypasses_rls: true,
      is_data_api_role: false,
    },
  ],
};

/** `GET /sequences`: numbers as digit strings, a `bigint` one at its maximum (D25). */
export const sequencesBySchema: Record<string, SequenceListResponse> = {
  public: {
    total: 3,
    sequences: [
      {
        name: "orders_id_seq",
        schema_name: "public",
        data_type: "bigint",
        start: "1",
        increment: "1",
        min_value: "1",
        max_value: "9223372036854775807",
        cycle: false,
      },
      {
        name: "invoice_no_seq",
        schema_name: "public",
        data_type: "integer",
        start: "1000",
        increment: "10",
        min_value: "1000",
        max_value: "2147483647",
        cycle: false,
      },
      {
        name: "ticket_seq",
        schema_name: "public",
        data_type: "smallint",
        start: "1",
        increment: "1",
        min_value: "1",
        max_value: "32767",
        cycle: true,
      },
    ],
  },
};

/** `GET /types`: an enum, a domain with a check, a composite and an extension's type (D26). */
export const typesBySchema: Record<string, UserTypeListResponse> = {
  public: {
    total: 4,
    types: [
      {
        schema: "public",
        name: "order_status",
        kind: "enum",
        values: ["open", "paid", "shipped", "cancelled"],
        comment: "Where an order is.",
      },
      {
        schema: "public",
        name: "positive_int",
        kind: "domain",
        base_type: "integer",
        not_null: true,
        default: "1",
        checks: [{ name: "positive_int_check", definition_sql: "CHECK ((VALUE > 0))" }],
      },
      {
        schema: "public",
        name: "point2",
        kind: "composite",
        attributes: [
          { name: "x", data_type: "double precision" },
          { name: "y", data_type: "double precision" },
        ],
      },
      {
        schema: "public",
        name: "citext",
        kind: "domain",
        base_type: "text",
        owning_extension: "citext",
        checks: [],
      },
    ],
  },
};

/** `GET /access-matrix`: one row per exposure level, and one the role could not read (D27). */
export const accessMatrixBySchema: Record<string, AccessMatrixResponse> = {
  public: {
    summary: { ok: 1, warning: 1, critical: 1, unknown: 1 },
    tables: [
      {
        table: "users",
        kind: "table",
        rls_known: true,
        rls_enabled: true,
        rls_forced: false,
        policy_count: 2,
        grants_known: true,
        grants: [
          { grantee: "authenticated", privilege: "SELECT" },
          { grantee: "reporting", privilege: "MAINTAIN" },
        ],
        exposure: { level: "ok", exposed_roles: [], findings: [] },
      },
      {
        table: "orders",
        kind: "table",
        rls_known: true,
        rls_enabled: false,
        rls_forced: false,
        policy_count: 0,
        grants_known: true,
        grants: [{ grantee: "anon", privilege: "SELECT" }],
        exposure: {
          level: "critical",
          exposed_roles: ["anon"],
          findings: [
            { code: "PUBLIC_READ_WITHOUT_RLS", message: "anon can read every row: RLS is off." },
          ],
        },
      },
      {
        table: "audit_log",
        kind: "table",
        rls_known: true,
        rls_enabled: true,
        rls_forced: false,
        policy_count: 0,
        grants_known: true,
        grants: [{ grantee: "authenticated", privilege: "INSERT" }],
        exposure: {
          level: "warning",
          exposed_roles: ["authenticated"],
          findings: [
            {
              code: "RLS_WITHOUT_POLICIES",
              message: "RLS is on with no policy, so no row is visible.",
            },
          ],
        },
      },
      {
        table: "legacy",
        kind: "table",
        rls_known: false,
        rls_enabled: false,
        rls_forced: false,
        policy_count: 0,
        grants_known: false,
        grants: [],
        exposure: { level: "unknown", exposed_roles: [], findings: [] },
      },
    ],
  },
};

/** `GET /schema/policy-capabilities`, as schema-editor.md shows it (D21). */
export const policyCapabilities: PolicyCapabilities = {
  policy_commands: ["ALL", "SELECT", "INSERT", "UPDATE", "DELETE"],
  policy_modes: ["PERMISSIVE", "RESTRICTIVE"],
  expression_operators: [
    "=",
    "!=",
    "<",
    ">",
    "<=",
    ">=",
    "AND",
    "OR",
    "NOT",
    "IN",
    "IS NULL",
    "IS NOT NULL",
  ],
  operand_kinds: [
    "column",
    "literal",
    "auth_uid",
    "auth_jwt_claim",
    "current_user",
    "current_role",
  ],
  limits: { max_expression_depth: 12, jwt_claim_max_length: 128, literal_string_max_length: 4096 },
  features: {
    table_bundle_create: true,
    rls_toggle: true,
    policy_crud: true,
    visual_metadata_round_trip: true,
    dry_run_preview: true,
  },
  security_decreasing_operations_require_confirmation: [
    "DISABLE ROW LEVEL SECURITY",
    "NO FORCE ROW LEVEL SECURITY",
    "DROP POLICY",
  ],
  routes: {},
};

/**
 * The whole-schema read for the diagram: each relation of the list, with the key columns and
 * foreign keys of its detail where the table fixtures have one. `audit_log` also points into
 * `sales` so the diagram draws a stub, and one trigger in `public` could not be read.
 */
export function snapshotOf(schema: string): SchemaSnapshotOutput {
  const tables = (schemaBlueprints[schema] ?? []).map((t) => {
    const relation = schema === "commerce" ? commerceRelations[t.name] : undefined;
    if (relation) {
      return {
        name: t.name,
        schema,
        kind: t.kind,
        is_partitioned: t.is_partitioned ?? false,
        partition_of: t.partition_of ?? null,
        row_count_estimate: t.row_count_estimate ?? null,
        primary_key: relation.pk ?? [],
        foreign_keys: (relation.fks ?? []).map(([columns, table, refSchema]) => ({
          name: `${t.name}_${columns.join("_")}_fkey`,
          columns,
          ref_columns: ["id"],
          ref_schema: refSchema ?? schema,
          ref_table: table,
        })),
      };
    }
    const detail = tableDetails[t.name];
    const same = detail?.schema === schema;
    return {
      name: t.name,
      schema,
      kind: t.kind,
      is_partitioned: t.is_partitioned ?? false,
      partition_of: t.partition_of ?? null,
      comment: t.comment ?? null,
      row_count_estimate: t.row_count_estimate ?? null,
      columns: same ? detail.columns : [],
      primary_key: same ? detail.primary_key : [],
      foreign_keys:
        t.name === "audit_log" && schema === "public"
          ? [
              {
                name: "audit_log_customer_fk",
                columns: ["customer_id"],
                ref_columns: ["id"],
                ref_schema: "sales",
                ref_table: "customers",
              },
            ]
          : same
            ? detail.foreign_keys
            : [],
    };
  });
  return {
    ...emptySnapshot(schema),
    tables,
    unreadable_entities:
      schema === "public"
        ? [{ type: "trigger", name: "audit_log.audit_stamp", reason: "permission denied" }]
        : schema === "commerce"
          ? [{ type: "trigger", name: "orders.sync_to_warehouse", reason: "permission denied" }]
          : [],
  };
}

/** The constraints read as the server lists them, built from the detail. */
export function constraintsOf(detail: TableDetailResponse): ConstraintInfo[] {
  const at = { schema_name: detail.schema, table_name: detail.name };
  const out: ConstraintInfo[] = [];
  if (detail.primary_key?.length) {
    out.push({
      ...at,
      name: `${detail.name}_pkey`,
      type: "primary_key",
      columns: detail.primary_key,
      definition_sql: `PRIMARY KEY (${detail.primary_key.join(", ")})`,
    });
  }
  for (const unique of detail.unique_constraints ?? []) {
    out.push({
      ...at,
      name: unique.name,
      type: "unique",
      columns: unique.columns,
      definition_sql: `UNIQUE (${unique.columns.join(", ")})`,
    });
  }
  for (const check of detail.check_constraints ?? []) {
    out.push({ ...at, name: check.name, type: "check", definition_sql: check.sqltext });
  }
  for (const key of detail.foreign_keys ?? []) {
    if (!key.name) continue;
    out.push({
      ...at,
      name: key.name,
      type: "foreign_key",
      columns: key.columns,
      referred_schema: key.ref_schema,
      referred_table: key.ref_table,
      referred_columns: key.ref_columns,
      on_delete: key.on_delete ?? "NO ACTION",
      on_update: key.on_update ?? "NO ACTION",
      definition_sql: `FOREIGN KEY (${key.columns.join(", ")}) REFERENCES ${key.ref_schema ?? detail.schema}.${key.ref_table}(${key.ref_columns.join(", ")}) ON DELETE ${key.on_delete ?? "NO ACTION"}`,
      deferrable: false,
      deferred: false,
    });
  }
  return out;
}

/** A plausible DDL for the detail; the console shows whatever SQL the server sends. */
export function exportOf(detail: TableDetailResponse): TableExportResponse {
  const name = `${detail.schema}.${detail.name}`;
  const sql =
    detail.kind === "view"
      ? `CREATE OR REPLACE VIEW ${name} AS\n${detail.view_definition ?? "-- definition unavailable"};\n`
      : detail.kind === "materialized_view"
        ? `CREATE MATERIALIZED VIEW ${name} AS\n${detail.view_definition ?? "-- definition unavailable"}\nWITH NO DATA;\n`
        : `CREATE TABLE ${name} (\n${(detail.columns ?? [])
            .map(
              (c) =>
                `  ${c.name} ${c.data_type}${c.nullable ? "" : " NOT NULL"}${c.default ? ` DEFAULT ${c.default}` : ""}`
            )
            .concat(
              detail.primary_key?.length ? [`  PRIMARY KEY (${detail.primary_key.join(", ")})`] : []
            )
            .join(",\n")}\n);\n`;
  return {
    schema: detail.schema,
    table: detail.name,
    kind: detail.kind,
    sql,
    columns: [],
    primary_key: detail.primary_key ?? [],
    foreign_keys: [],
    indexes: [],
    check_constraints: [],
    unique_constraints: detail.unique_constraints ?? [],
    row_count_estimate: detail.row_count_estimate ?? null,
  };
}

/** The keys in the other fixture tables that point at this one, as the server lists them. */
export function referencingOf(detail: TableDetailResponse): ReferencingForeignKey[] {
  return Object.values(tableDetails).flatMap((other) =>
    (other.foreign_keys ?? [])
      .filter(
        (k) => k.ref_table === detail.name && (k.ref_schema ?? other.schema) === detail.schema
      )
      .map((k) => ({
        name: k.name,
        referencing_schema: other.schema,
        referencing_table: other.name,
        referencing_columns: k.columns,
        referred_columns: k.ref_columns,
        on_delete: k.on_delete ?? "NO ACTION",
        on_update: k.on_update ?? "NO ACTION",
      }))
  );
}

const projectedColumn = (c: ColumnInfo, sources: ProjectionSource[] = []): ProjectedColumn => ({
  name: c.name,
  data_type: c.data_type,
  nullable: c.nullable,
  default: c.default,
  comment: c.comment ?? null,
  character_maximum_length: c.character_maximum_length ?? null,
  datetime_precision: c.datetime_precision ?? null,
  numeric_precision: c.numeric_precision ?? null,
  numeric_scale: c.numeric_scale ?? null,
  element_type: c.element_type ?? null,
  is_array: c.is_array ?? false,
  is_primary_key: c.is_primary_key ?? false,
  sources,
});

/**
 * `GET /schema/{id}/tables/{t}/projected` for one fixture table: `public.users` has the pending
 * migration that adds `last_seen_at`, marked by its source; every other table has nothing
 * pending (`pending_projected_state: null`).
 */
export function projectedTableOf(detail: TableDetailResponse): ProjectedTableResponse {
  const pending = detail.schema === "public" && detail.name === "users";
  const live = detail.columns ?? [];
  const columns = live.map((c) => projectedColumn(c));
  if (pending) {
    columns.push(
      projectedColumn(
        {
          name: "last_seen_at",
          data_type: "timestamp with time zone",
          nullable: true,
          default: null,
        },
        [pendingSource]
      )
    );
  }
  const table: ProjectedTable = {
    ...projectedTable(
      {
        name: detail.name,
        schema: detail.schema,
        kind: detail.kind,
        comment: detail.comment ?? null,
        row_count_estimate: detail.row_count_estimate ?? null,
      } as TableBlueprint,
      pending ? [pendingSource] : []
    ),
    columns,
  };
  const projected = {
    database: "app",
    enums: [],
    extensions: [],
    pg_version: "16.4",
    schemas: [{ name: detail.schema, comment: null, owner: "app_owner", sources: [] }],
    tables: [table],
  };
  const { live_state: _snapshot, ...rest } = projectedOf(detail.schema);
  return {
    ...rest,
    live_state: { ...detail, columns: live },
    ordered_migrations_included: pending ? [pendingMigration] : [],
    pending_head_migration_used: pending ? pendingMigration : null,
    pending_projected_state: pending ? projected : null,
    projected_schema: projected,
  };
}

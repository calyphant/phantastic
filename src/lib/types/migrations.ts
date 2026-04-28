// src/lib/types/migrations.ts
// ── Migrations ────────────────────────────────────────────────────────────────

export type MigrationGeneratedBy = "manual" | "diff" | "ai" | "auto" | "restore";

export type ConflictResolutionStrategy = "accept" | "rebase" | "skip" | "squash";

export interface MigrationResponse {
  id: string;
  connection_id: string;
  version: string; // e.g. "20250101_120000"
  label: string;
  checksum: string; // sha256
  up_sql: string;
  down_sql: string | null;
  applied: boolean;
  applied_at: string | null;
  rolled_back_at: string | null;
  /** When set: request succeeded but DB execution failed */
  error: string | null;
  order_index: number; // stable integer — prefer over version for diffs
  generated_by: MigrationGeneratedBy;
  /** false = stored but CANNOT be applied — delete and fix */
  syntax_valid: boolean;
  /** true = apply is blocked until conflict is resolved */
  has_conflict: boolean;
  conflict_report: string | null;
  created_at: string;
}

export interface MigrationsListResponse {
  migrations: MigrationResponse[];
}

export interface ConflictEntry {
  migration_id: string;
  migration_version: string;
  migration_label: string;
  blocker_id: string;
  conflict_type: string;
  affected_objects: string[];
}

export interface ConflictsResponse {
  pending_count: number;
  conflicted_count: number;
  has_divergent_heads: boolean;
  divergent_head_versions: string[];
  conflicts: ConflictEntry[];
  resolution_options: ConflictResolutionStrategy[];
  summary: string;
}

export interface CreateMigrationRequest {
  label: string;
  up_sql: string;
  down_sql?: string | null;
  generated_by?: MigrationGeneratedBy;
  skip_validation?: boolean;
  skip_conflict_check?: boolean;
}

export interface ApplyMigrationRequest {
  /** Use with caution — bypasses syntax/conflict guards */
  force_apply?: boolean;
}

export interface ResolveConflictRequest {
  strategy: ConflictResolutionStrategy;
  /** Required when strategy is "rebase" or "squash" */
  target_migration_id?: string;
}

export interface ApplyAllRequest {
  force_apply?: boolean;
}

export interface MigrationExportResponse {
  filename: string; // e.g. "20250101_120000_add_email_index.py"
  content: string; // Alembic-compatible Python
}

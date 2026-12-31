import type {
  BackupCreatedResponse,
  BackupDetailResponse,
  BackupDiffResponse,
  BackupDownloadLink,
  BackupDrillQueued,
  BackupHealthResponse,
  BackupImportedResponse,
  BackupListItem,
  BackupListResponse,
  RecreateTablesResponse,
  RestoreJobQueuedResponse,
  RestoreJobResponse,
  RestoreProposalResponse,
  RestoreSessionListResponse,
  RestoreSessionResponse,
  RewindSimulationResponse,
  ScheduleResponse,
  ScheduleSavedResponse,
  StorageConfigResponse,
  StorageConfigState,
  StorageDisabledResponse,
  StorageLimitResponse,
  StorageSummaryResponse,
} from "#lib/api/generated/types.gen.ts";
import { CONNECTION_ID } from "./tables.ts";

export { CONNECTION_ID };
export const BACKUP_ID = "00000000-0000-4000-8000-000000000101";
export const BACKUP_B_ID = "00000000-0000-4000-8000-000000000102";
export const RESTORE_SESSION_ID = "00000000-0000-4000-8000-000000000201";
export const RESTORE_JOB_ID = "00000000-0000-4000-8000-000000000301";
export const STORAGE_ID = "00000000-0000-4000-8000-000000000401";
export const MIGRATION_ID = "00000000-0000-4000-8000-000000000501";
export const SERIES_ID = "00000000-0000-4000-8000-000000000601";

export const completedBackupItem: BackupListItem = {
  id: BACKUP_ID,
  label: "pre-deploy-2026-12-30",
  format: "calyph",
  status: "completed",
  size_bytes: 52_428_800,
  part_count: 1,
  total_rows: 12_500,
  schema_version: "20261230001",
  schema_order_index: 5,
  head_migration_id: MIGRATION_ID,
  series_id: SERIES_ID,
  schema_fingerprint: "a".repeat(64),
  sealed_at: "2026-12-30T10:02:30+00:00",
  error: null,
  created_at: "2026-12-30T10:00:00+00:00",
  completed_at: "2026-12-30T10:02:30+00:00",
  privilege_warnings: [],
  unreachable_since: null,
};

export const pendingBackupItem: BackupListItem = {
  ...completedBackupItem,
  id: BACKUP_B_ID,
  label: "manual-in-progress",
  format: "sql",
  status: "pending",
  size_bytes: null,
  total_rows: null,
  sealed_at: null,
  completed_at: null,
};

export const backupListResponse: BackupListResponse = {
  backups: [completedBackupItem, pendingBackupItem],
  total: 2,
  limit: 50,
  offset: 0,
};

export const backupCreatedResponse: BackupCreatedResponse = {
  id: BACKUP_B_ID,
  status: "pending",
  size_bytes: null,
  part_count: 1,
  schema_version: "20261230001",
  schema_order_index: 5,
  head_migration_id: MIGRATION_ID,
  series_id: SERIES_ID,
};

export const backupDetailResponse: BackupDetailResponse = {
  ...completedBackupItem,
  connection_id: CONNECTION_ID,
  table_count: 6,
  row_count_total: 12_500,
  pg_version: "PostgreSQL 16.4",
  storage_id: null,
};

export const backupDownloadLink: BackupDownloadLink = {
  url: "https://storage.example.test/presigned/backup.calyph?sig=1",
  expires_in: 300,
  part: 0,
  total_parts: 1,
};

export const backupImportedResponse: BackupImportedResponse = {
  backup_id: BACKUP_ID,
};

export const backupHealthResponse: BackupHealthResponse = {
  checks: [
    {
      kind: "lite",
      outcome: "present_verified",
      caveat: "Verifies object presence, size, and signature only; does not prove restorability.",
      created_at: "2026-12-30T10:15:00+00:00",
      details: {},
    },
    {
      kind: "full_drill",
      outcome: "restore_succeeded",
      caveat: null,
      created_at: "2026-12-30T11:00:00+00:00",
      details: {},
    },
  ],
  drill_supported: true,
  drill_reason: null,
  unreachable_since: null,
};

export const backupDrillQueued: BackupDrillQueued = {
  backup_id: BACKUP_ID,
  status: "queued",
};

export const backupDiffResponse: BackupDiffResponse = {
  backup_a: {
    id: BACKUP_ID,
    label: "pre-deploy-2026-12-30",
    created_at: "2026-12-30T10:00:00+00:00",
    part_count: 1,
    schema_order_index: 5,
    schema_version: "20261230001",
  },
  backup_b: {
    id: BACKUP_B_ID,
    label: "manual-in-progress",
    created_at: "2026-12-30T12:00:00+00:00",
    part_count: 1,
    schema_order_index: 6,
    schema_version: "20261230002",
  },
  changes: [
    {
      kind: "column_dropped",
      object_type: "column",
      object_name: "legacy_code",
      table_name: "orders",
      detail: "Column dropped",
      is_destructive: true,
      migration_label: "drop legacy_code",
      migration_order_index: 6,
      migration_version: "20261230002",
      sql: "ALTER TABLE public.orders DROP COLUMN legacy_code;",
    },
  ],
  diff_source: "schema_only",
  down_sql: null,
  from_index: 5,
  from_order_index: 5,
  from_version: "20261230001",
  has_destructive_changes: true,
  migration_count: 1,
  summary: "1 schema change (1 destructive): dropped column legacy_code on orders",
  to_index: 6,
  to_order_index: 6,
  to_version: "20261230002",
  up_sql: "ALTER TABLE public.orders DROP COLUMN legacy_code;",
};

export const scheduleResponse: ScheduleResponse = {
  id: "00000000-0000-4000-8000-000000000701",
  cron: "0 2 * * *",
  enabled: true,
  format: "calyph",
  label_template: "daily-{date}",
  last_backup_id: BACKUP_ID,
  last_run: "2026-12-30T02:00:00+00:00",
  next_run: "2026-12-31T02:00:00+00:00",
  schema_only: false,
};

export const scheduleSavedResponse: ScheduleSavedResponse = {
  id: scheduleResponse.id,
  connection_id: CONNECTION_ID,
  cron: scheduleResponse.cron,
  enabled: true,
  next_run: scheduleResponse.next_run,
};

export const restoreProposalResponse: RestoreProposalResponse = {
  actions: [
    { action: "handpick", status: "ready", code: null, max_severity: "safe", reason: null },
    {
      action: "diff_and_reconcile",
      status: "requires_reconciliation",
      code: null,
      max_severity: "lossy",
      reason: "Column orders.note narrowed",
    },
    {
      action: "rewind_then_restore",
      status: "ready",
      code: null,
      max_severity: "safe",
      reason: null,
    },
  ],
  schema_delta: {
    version: 1,
    fingerprint_sha256: "b".repeat(64),
    operations: [],
    summary: {
      added_tables: [],
      changed_tables: ["public.orders"],
      dropped_tables: [],
      unchanged_tables: ["public.users"],
    },
  },
};

export const restoreSessionResponse: RestoreSessionResponse = {
  id: RESTORE_SESSION_ID,
  connection_id: CONNECTION_ID,
  source_backup_id: BACKUP_ID,
  strategy: "handpick",
  state: "proposed",
  proposal_fingerprint: "b".repeat(64),
  choices: { selected_tables: ["public.orders"] },
  failure_code: null,
  failure_detail: null,
  created_at: "2026-12-30T12:00:00+00:00",
  updated_at: "2026-12-30T12:00:00+00:00",
  completed_at: null,
};

export const restoreSessionListResponse: RestoreSessionListResponse = {
  sessions: [restoreSessionResponse],
};

export const restoreJobQueuedResponse: RestoreJobQueuedResponse = {
  job_id: RESTORE_JOB_ID,
};

export const restoreJobResponse: RestoreJobResponse = {
  job_id: RESTORE_JOB_ID,
  status: "COMPLETED",
  error: null,
  result: {
    kind: "preflight",
    phase: 1,
    restore_session_id: RESTORE_SESSION_ID,
    has_conflicts: false,
    conflict_report: {},
    message: "Preflight passed",
  },
};

export const rewindSimulationResponse: RewindSimulationResponse = {
  data_loss_estimate: {
    estimated_rows_at_risk: null,
    reason: "1 migration drops a column",
    risk: "lossy",
    snapshot_required_hops: 1,
  },
  projection_complete: true,
  reason_codes: ["DROP_COLUMN"],
  rewind_hops: 1,
  schema_delta: restoreProposalResponse.schema_delta,
};

export const recreateTablesResponse: RecreateTablesResponse = {
  dry_run: true,
  recreated: ["public.orders"],
  skipped: [],
  sql: ["CREATE TABLE public.orders (id uuid PRIMARY KEY);"],
  risk_level: "normal",
  risk_reasons: [],
  result: null,
};

export const storageConfigResponse: StorageConfigResponse = {
  id: STORAGE_ID,
  provider: "r2",
  bucket: "calyphant-backups",
  region: "auto",
  endpoint: "https://account.r2.cloudflarestorage.com",
  force_path_style: false,
  verify_ssl: true,
  access_key_configured: true,
  created_at: "2026-12-01T00:00:00+00:00",
  validated_at: "2026-12-01T00:00:00+00:00",
  retired_at: null,
  capabilities: {
    checksum_mode: "when_supported",
    download_must_proxy_through_backend: false,
    max_object_size_bytes: 5_000_000_000,
    max_parts: 10_000,
    multipart_error: null,
    multipart_min_part_bytes: 5_242_880,
    multipart_min_part_bytes_error: null,
    multipart_supported: true,
    non_uniform_middle_parts_error: null,
    non_uniform_middle_parts_supported: true,
    presigned_downloads_supported: true,
    presigned_error: null,
  },
};

export const storageConfigState: StorageConfigState = {
  enabled: true,
  storage_limit_bytes: 10_737_418_240,
  current_storage: storageConfigResponse,
};

export const storageDisabledResponse: StorageDisabledResponse = {
  enabled: false,
};

export const storageLimitResponse: StorageLimitResponse = {
  storage_limit_bytes: 5_368_709_120,
  over_limit: false,
  message: null,
  warning: null,
};

export const storageSummaryResponse: StorageSummaryResponse = {
  calyphant: {
    backup_count: 1,
    total_bytes: 52_428_800,
    oldest: "2026-12-30T10:00:00+00:00",
    newest: "2026-12-30T10:00:00+00:00",
  },
  external: {
    backup_count: 0,
    total_bytes: 0,
    oldest: null,
    newest: null,
  },
  over_limit: false,
  storage_limit_bytes: 10_737_418_240,
};

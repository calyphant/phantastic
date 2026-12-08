import type {
  ConnectionAccess,
  ConnectionResponse,
  PrivilegeReportView,
} from "#lib/api/generated/types.gen.ts";
import { workspaces } from "./teams";

const fullPrivileges: PrivilegeReportView = {
  can_create_schema: true,
  can_manage_extensions: true,
  can_read_stats: true,
  current_role: "app_owner",
  is_read_only: false,
  missing_roles: [],
  privilege_warnings: [],
};

/** Write access as last observed: the one answer every write path reads (connections.md). */
const writeAccess: ConnectionAccess = {
  can_write: "yes",
  reason: null,
  can_ddl: true,
  can_write_rows: true,
  server_read_only: false,
  can_read_stats: true,
  current_role: "app_owner",
  target_schema: "public",
  observed_at: "2026-01-04T11:00:00Z",
  source: "connect",
};

/** A ready connection the role can write to, in the owner's workspace. */
export const readWriteConnection: ConnectionResponse = {
  id: "44444444-4444-4444-8444-444444444444",
  workspace_id: workspaces.owner.id,
  name: "Production",
  slug: "production",
  host: "db.example.com",
  port: 5432,
  database: "app",
  default_schema: "public",
  cloud_provider: "neon",
  pg_version: "17.2",
  status: "active",
  lifecycle_state: "ready",
  connectivity_error: null,
  baseline_state: {
    is_ready: true,
    lifecycle_state: "ready",
    last_attempt_status: "valid_snapshot",
    retry_available: false,
  },
  ca_bundle_fingerprint: null,
  ssl_mode: "verify-full",
  keep_alive_enabled: false,
  keep_alive_interval_seconds: 300,
  last_connected_at: "2026-01-04T11:00:00Z",
  created_at: "2026-01-03T10:30:00Z",
  capabilities: {
    extensions: [],
    has_pg_stat_statements: true,
    has_pg_trgm: false,
    has_pgvector: false,
    has_postgis: false,
    has_uuid_ossp: false,
    pg_major: 17,
    pg_supported_range: [14, 17],
    pg_version_supported: true,
    pg_version_warning: null,
    privileges: fullPrivileges,
    access: writeAccess,
    ssl_advisory: null,
  },
};

/** The database role can only read: every write affordance is blocked by the connection. */
export const readOnlyConnection: ConnectionResponse = {
  ...readWriteConnection,
  id: "55555555-5555-4555-8555-555555555555",
  name: "Replica",
  slug: "replica",
  capabilities: {
    ...readWriteConnection.capabilities,
    privileges: {
      ...fullPrivileges,
      current_role: "app_reader",
      can_create_schema: false,
      can_manage_extensions: false,
      is_read_only: true,
    },
    access: {
      ...writeAccess,
      can_write: "no",
      reason: "REPLICA",
      can_ddl: false,
      can_write_rows: false,
      server_read_only: true,
      current_role: "app_reader",
    },
  },
};

/** Connected, but schema work waits until a baseline snapshot exists. */
export const baselineRequiredConnection: ConnectionResponse = {
  ...readWriteConnection,
  id: "66666666-6666-4666-8666-666666666666",
  name: "Staging",
  slug: "staging",
  lifecycle_state: "baseline_required",
  connectivity_error: null,
  baseline_state: {
    is_ready: false,
    lifecycle_state: "baseline_required",
    last_attempt_status: null,
    retry_available: true,
  },
};

/** The write-access check did not complete: writes are refused as unverified, not read-only. */
export const unverifiedConnection: ConnectionResponse = {
  ...readWriteConnection,
  id: "77777777-7777-4777-8777-777777777777",
  name: "Analytics",
  slug: "analytics",
  capabilities: {
    ...readWriteConnection.capabilities,
    privileges: { ...fullPrivileges, is_read_only: true },
    access: {
      ...writeAccess,
      can_write: "unknown",
      reason: "UNVERIFIED",
      can_ddl: null,
      can_write_rows: null,
      server_read_only: null,
      source: "scan",
    },
  },
};

/** Can change rows but not create objects in its schema: schema changes are refused. */
export const rowsOnlyConnection: ConnectionResponse = {
  ...readWriteConnection,
  id: "88888888-8888-4888-8888-888888888888",
  name: "Reporting",
  slug: "reporting",
  capabilities: {
    ...readWriteConnection.capabilities,
    access: { ...writeAccess, can_ddl: false, current_role: "app_writer" },
  },
};

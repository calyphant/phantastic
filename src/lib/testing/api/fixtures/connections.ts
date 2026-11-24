import type { ConnectionResponse, PrivilegeReportView } from "#lib/api/generated/types.gen.ts";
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
  },
};

/** Connected, but schema work waits until a baseline snapshot exists. */
export const baselineRequiredConnection: ConnectionResponse = {
  ...readWriteConnection,
  id: "66666666-6666-4666-8666-666666666666",
  name: "Staging",
  slug: "staging",
  lifecycle_state: "baseline_required",
  baseline_state: {
    is_ready: false,
    lifecycle_state: "baseline_required",
    last_attempt_status: null,
    retry_available: true,
  },
};

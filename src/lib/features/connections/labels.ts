import type {
  CloudProvider,
  ConnectionBaselineState,
  ConnectionResponse,
  SslAdvisory,
  SslMode,
} from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";

// Words for the connection enums (task 3). Each map `satisfies` its generated type, so a value
// added to `openapi.json` fails `pnpm check` until it is worded here. A value this build does not
// know reads as `null`, and the caller shows Unknown with no action (A6). Status and lifecycle are
// worded once, in `components/badges/status.ts`, which `StatusBadge` reads.

type Label = () => string;

const lookup = <K extends string>(
  map: Readonly<Record<K, Label>>,
  value: unknown
): string | null =>
  typeof value === "string" && Object.hasOwn(map, value) ? map[value as K]() : null;

const PROVIDERS = {
  neon: m.conn_provider_neon,
  supabase: m.conn_provider_supabase,
  railway: m.conn_provider_railway,
  render: m.conn_provider_render,
  aws_rds: m.conn_provider_aws_rds,
  google_cloud_sql: m.conn_provider_google_cloud_sql,
  azure: m.conn_provider_azure,
  aiven: m.conn_provider_aiven,
  local: m.conn_provider_local,
  unknown: m.conn_provider_unknown,
} satisfies Record<CloudProvider, Label>;

const SSL_MODES = {
  disable: m.conn_ssl_disable,
  allow: m.conn_ssl_allow,
  prefer: m.conn_ssl_prefer,
  require: m.conn_ssl_require,
  "verify-ca": m.conn_ssl_verify_ca,
  "verify-full": m.conn_ssl_verify_full,
} satisfies Record<SslMode, Label>;

const ADVISORIES = {
  SSL_REQUIRE_NO_CA_VERIFY: m.conn_advisory_require,
  SSL_VERIFY_CA_NO_HOSTNAME_CHECK: m.conn_advisory_verify_ca,
} satisfies Record<SslAdvisory["code"], Label>;

const SEVERITIES = {
  warning: m.conn_severity_warning,
  info: m.conn_severity_info,
} satisfies Record<SslAdvisory["severity"], Label>;

const BASELINE_ERRORS = {
  INTROSPECTION_TIMEOUT: m.conn_baseline_error_introspection_timeout,
  INTROSPECTION_UNAVAILABLE: m.conn_baseline_error_introspection_unavailable,
  TARGET_SCHEMA_MISSING: m.conn_baseline_error_target_schema_missing,
  INTROSPECTION_INCOMPLETE: m.conn_baseline_error_introspection_incomplete,
  INTROSPECTION_INCONSISTENT: m.conn_baseline_error_introspection_inconsistent,
  MISSING_EXPLICIT_BASELINE_MARKER: m.conn_baseline_error_missing_explicit_baseline_marker,
  LINEAGE_BASELINE_INVARIANT_VIOLATION: m.conn_baseline_error_lineage_baseline_invariant_violation,
  ACTIVE_MIGRATION_SERIES_NOT_WRITABLE: m.conn_baseline_error_active_migration_series_not_writable,
  CONNECTION_NOT_FOUND: m.conn_baseline_error_connection_not_found,
  UNCLASSIFIED: m.conn_baseline_error_unclassified,
} satisfies Record<NonNullable<ConnectionBaselineState["last_error_code"]>, Label>;

export const providerLabel = (value: unknown) => lookup(PROVIDERS, value);
export const sslModeLabel = (value: unknown) => lookup(SSL_MODES, value);
export const advisoryLabel = (value: unknown) => lookup(ADVISORIES, value);
export const severityLabel = (value: unknown) => lookup(SEVERITIES, value);
export const baselineErrorLabel = (value: unknown) => lookup(BASELINE_ERRORS, value);

/** Whether a mode is one this build knows, for a server-named mode (a fallback) to be offered. */
export const isSslMode = (value: unknown): value is SslMode =>
  typeof value === "string" && Object.hasOwn(SSL_MODES, value);

/**
 * The stored TLS mode (D5): `ssl_mode`, read by the server from the stored URL. `null` means the
 * server could not say, which is shown as Unknown and never as "off".
 */
export const tlsModeOf = (connection: Pick<ConnectionResponse, "ssl_mode">): SslMode | null =>
  isSslMode(connection.ssl_mode) ? connection.ssl_mode : null;

/** A fingerprint as `sha256:` and the first 12 hex characters (D6); the full value is copied. */
export function shortFingerprint(fingerprint: string): string {
  const hex = fingerprint.replace(/^sha256:/i, "").replace(/:/g, "");
  return `sha256:${hex.slice(0, 12)}`;
}

/**
 * What keep-alive is doing for a connection (D8), read the same way on every page (C38). A plan
 * without keep-alive keeps the stored flag but pings nothing, so that reads `paused`, never `on`.
 * Unknown limits (`null`) leave the stored flag as the answer: the server is the gate (C7).
 */
export type KeepAliveState = { kind: "on"; minutes: number } | { kind: "off" } | { kind: "paused" };

export function keepAliveStateOf(
  connection: Pick<ConnectionResponse, "keep_alive_enabled" | "keep_alive_interval_seconds">,
  canKeepAlive: boolean | null
): KeepAliveState {
  if (!connection.keep_alive_enabled) return { kind: "off" };
  if (canKeepAlive === false) return { kind: "paused" };
  return { kind: "on", minutes: Math.round(connection.keep_alive_interval_seconds / 60) };
}

/** The one line for a `KeepAliveState`. */
export function keepAliveText(state: KeepAliveState): string {
  switch (state.kind) {
    case "on":
      return m.conn_keep_alive_on({ minutes: state.minutes });
    case "off":
      return m.conn_keep_alive_off();
    case "paused":
      return m.conn_keep_alive_paused();
  }
}

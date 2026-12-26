# Connections API

## Overview

The connections domain manages the full lifecycle of persisted PostgreSQL database connections within a workspace. It handles URL validation, SSRF protection, live connectivity testing, cloud provider detection, privilege introspection, encrypted credential storage, keep-alive pings, baseline initialization, and connection metadata refresh.

### Base URL

```txt
/api/v1/connections
```

### Authentication

All routes require `Authorization: Bearer <access_token>`. Share-link guest tokens are rejected on all non-GET routes with HTTP 403.

### Headers

| Header          | Required        | Description        |
| --------------- | --------------- | ------------------ |
| `Authorization` | Yes             | `Bearer <token>`   |
| `Content-Type`  | Yes (mutations) | `application/json` |

### Authorization Matrix

| Route | Minimum Role | Share-Link |
| --- | --- | --- |
| `POST /test` | Any authenticated user (Owner when `ca_bundle_pem` is sent) | Blocked |
| `POST /` | Any workspace member (Owner when `ca_bundle_pem` is sent) | Blocked |
| `GET /` | Any workspace member | Allowed |
| `GET /{id}` | Any workspace member | Allowed |
| `PATCH /{id}` | Editor | Blocked |
| `DELETE /{id}` | Owner / Admin | Blocked |
| `POST /{id}/ping` | Any workspace member | Blocked |
| `POST /{id}/heartbeat` | Any workspace member | Allowed |
| `POST /{id}/refresh` | Any workspace member | Blocked |
| `POST /{id}/ssl-mode` | Editor / Admin / Owner | Blocked |
| `POST /{id}/baseline/retry` | Owner / Admin | Blocked |
| `POST /{id}/baseline/reonboard` | Owner / Admin | Blocked |
| `POST /{id}/ca-bundle` | Owner | Blocked |
| `DELETE /{id}/ca-bundle` | Owner | Blocked |

Role refusals in the table above return `403` with `code: "INSUFFICIENT_ROLE"` and `required_role` / `current_role` in `detail`; see [Role refusals](./teams.md#role-refusals).

### Connection Lifecycle

Connections follow a two-state lifecycle controlled by the `lifecycle_state` field:

| State | Meaning |
| --- | --- |
| `baseline_required` | Connection exists but baseline schema introspection has not succeeded yet. Migration operations are blocked. |
| `ready` | Baseline initialization completed. Connection is available for migrations, schema editing, and all operations. |

The transition from `ready` back to `baseline_required` is forbidden without an explicit operator re-onboard override.

### Connection Status

| Status | Meaning |
| --- | --- |
| `active` | Last connectivity check succeeded. |
| `sleeping` | Cloud provider database is in a suspended state. |
| `unreachable` | Last connectivity check failed. |
| `degraded` | Connection is reachable but baseline initialization failed or privileges are insufficient. |

### Cloud Providers

Detected automatically from the connection hostname:

`neon`, `supabase`, `railway`, `render`, `aws_rds`, `google_cloud_sql`, `azure`, `aiven`, `local`, `unknown`

---

## POST /test

Test a PostgreSQL connection URL without persisting anything. Returns connectivity result, version info, detected cloud provider, installed extensions, and privilege report.

### Frontend intent

Call this route when the user enters a connection URL in the "Add Connection" form and clicks "Test". On success, show the detected provider badge, database version, and privilege warnings. On failure, show the error message. Do not persist anything — the user must explicitly click "Save" to create the connection.

### Authentication

Bearer token required. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `url` | string | Yes | Valid PostgreSQL DSN (RFC-3986 via Pydantic `PostgresDsn`) | Validated for scheme, host, and port. SSRF-protected: private/internal IPs are blocked in production. |
| `ca_bundle_pem` | string or null | No | PEM, 27 characters to 32 KiB. Owner only. | A CA to trust for this probe, on top of the workspace CA bundle. Never persisted. Only used when the effective sslmode is `verify-ca` or `verify-full` (a URL with no sslmode probes as `verify-full`); any other sslmode returns `CA_BUNDLE_REQUIRES_VERIFYING_SSLMODE`. |

The probe always trusts the workspace CA bundle (when the workspace has one) in addition to the system, `EXTRA_CA_BUNDLE_PATH` and shipped provider bundles, so a pass here means the saved connection will pass `/refresh`.

```json
{
  "url": "postgresql://user:password@ep-cool-name.us-east-2.aws.neon.tech/mydb?sslmode=require"
}
```

### Response

Status: `200`

```json
{
  "success": true,
  "host": "ep-cool-name.us-east-2.aws.neon.tech",
  "port": 5432,
  "database": "mydb",
  "pg_version": "PostgreSQL 16.1",
  "pg_version_num": 160001,
  "cloud_provider": "neon",
  "capabilities": {
    "has_pgvector": false,
    "has_postgis": false,
    "has_pg_trgm": true,
    "has_uuid_ossp": true,
    "has_pg_stat_statements": true,
    "extensions": [
      {"name": "plpgsql", "default_version": "1.0", "installed_version": "1.0"}
    ],
    "privileges": {
      "is_read_only": false,
      "can_create_schema": true,
      "can_manage_extensions": true,
      "can_read_stats": true,
      "current_role": "neondb_owner",
      "missing_roles": [],
      "privilege_warnings": []
    },
    "access": {
      "can_write": "yes",
      "reason": null,
      "can_ddl": true,
      "can_write_rows": true,
      "server_read_only": false,
      "can_read_stats": true,
      "current_role": "neondb_owner",
      "target_schema": "public",
      "observed_at": "2026-11-25T08:12:00+00:00",
      "source": "connect"
    },
    "ssl_advisory": {
      "code": "SSL_REQUIRE_NO_CA_VERIFY",
      "severity": "warning",
      "sslmode": "require",
      "message": "This connection uses sslmode=require, which encrypts traffic but does not verify the server certificate chain or hostname. A network attacker able to intercept traffic could present any TLS certificate and be accepted. Prefer sslmode=verify-full when your provider ships a public CA (Neon, Supabase, Aiven, and most managed providers do).",
      "recommended_action": "Change sslmode=require to sslmode=verify-full in the connection URL."
    }
  },
  "was_sleeping": false,
  "error": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `success` | boolean | Whether the connection test succeeded. |
| `host` | string or null | Resolved hostname. |
| `port` | integer or null | Port number, defaults to 5432. |
| `database` | string or null | Database name. |
| `pg_version` | string or null | Human-readable PostgreSQL version string. |
| `pg_version_num` | integer or null | Numeric version for comparison (e.g. 160001). |
| `cloud_provider` | string or null | Detected provider from hostname patterns. |
| `capabilities` | object or null | Closed shape: `has_pgvector`, `has_postgis`, `has_pg_trgm`, `has_uuid_ossp`, `has_pg_stat_statements` (booleans), `extensions` (`name`, `default_version`, `installed_version`), `pg_version_supported`, `pg_major`, `pg_supported_range` (`[min, max]`), `pg_version_warning`, `privileges`, `access` and `ssl_advisory`. Keys the test did not reach are `null` (`privileges`, `access`, `ssl_advisory`, `pg_version_warning`) or empty. Documents stored before a key existed read as if the test had not reached it. |
| `was_sleeping` | boolean | True if the provider is known to suspend idle databases and the connection exhibited sleep-like behavior. |
| `error` | string or null | Human-readable error message on failure. |
| `effective_sslmode` | string or null | The `sslmode` value that actually connected — `"verify-full"` when the backend picked it because the caller's URL had no sslmode, or the caller's own value verbatim. Present on both success and failure so the SPA can display it and, on failure, know what to fall back from. |
| `error_code` | string or null | Machine-readable failure code. Only populated on structured failures: `"SSL_VERIFY_FULL_FAILED"` (see below), `"UNRESOLVABLE_HOST"` (the host name did not resolve; point the user at it for typos) or `"BLOCKED_HOST"` (it resolves to a loopback, link-local or private address, which Calyphant never connects to; ask for the public host name). Absent on success. |
| `available_fallbacks` | array of strings or null | Present only with `error_code = "SSL_VERIFY_FULL_FAILED"`. The set of sslmodes the SPA may offer as retry options. Today: `["verify-ca", "require"]`. |
| `ca_bundle_upload_supported` | boolean or null | Present only with `error_code = "SSL_VERIFY_FULL_FAILED"`. `true` means the SPA can offer "Add a CA bundle": send the PEM as `ca_bundle_pem` on `POST /test` to retry, then on `POST /` to save it with the connection. No save-first step is needed. |

#### capabilities.access

Whether the connected role can write, observed from the database itself. It is the single answer every write path reads: the schema editor, the row editor, the query runner, migration apply, backup restore and monitoring actions all refuse or allow on this value.

| Field | Type | Notes |
| --- | --- | --- |
| `can_write` | `"yes"`, `"no"` or `"unknown"` | `yes`: Postgres confirmed the role can change data or schema. `no`: it cannot. `unknown`: the check itself did not complete. Writes are refused while `unknown`, with `ACCESS_UNVERIFIED` (retryable) rather than `READ_ONLY_CONNECTION`. |
| `reason` | `"REPLICA"`, `"SESSION_DEFAULT"`, `"NO_WRITE_PRIVILEGES"`, `"UNVERIFIED"` or `null` | Why `can_write` is not `yes`. Use it to choose the message and the fix; behavior is the same for all of them. `REPLICA`: the server is a standby, nothing can write through it. `SESSION_DEFAULT`: the role or database defaults to read-only transactions (`default_transaction_read_only`). `NO_WRITE_PRIVILEGES`: the role can neither create objects in the default schema nor change rows in any of its tables. `UNVERIFIED`: matches `can_write: "unknown"`. |
| `can_ddl` | boolean or null | `CREATE` on the connection's `default_schema`. `null` when not checked. |
| `can_write_rows` | boolean or null | `INSERT`, `UPDATE` or `DELETE` on at least one table in the default schema. `null` when not checked or when the probe was cut off by its 3 second limit. |
| `server_read_only` | boolean or null | `true` on a standby or when the session defaults to read-only transactions. |
| `can_read_stats` | boolean or null | Member of `pg_monitor`. |
| `current_role` | string | The role the connection authenticated as. |
| `target_schema` | string | The schema the checks ran against: the connection's `default_schema`, not `public`. |
| `observed_at` | datetime | When the observation was made. |
| `source` | string enum | What triggered it: `connect`, `refresh`, `scan`, `write_failure` or `gate`. |

Schema changes need more than `can_write: "yes"`. The schema editor, migration apply, rollback and rewind, schema changes registered from the table editor, DDL in the query runner and backup restore also require `can_ddl: true`. A role that can change rows but not create objects in the default schema is refused there with `READ_ONLY_CONNECTION` (`missing_privileges` names `CREATE on schema '<schema>'`), and with `ACCESS_UNVERIFIED` when `can_ddl` is `null`. Row edits, imports, data statements in the query runner and monitoring actions need only `can_write: "yes"`.

A read-only database is a normal connection. Reading, schema introspection, drift detection and building migration stacks all work; only writes are refused.

The value is kept current without anyone refreshing the connection:

- The scheduled drift scan (see [Migrations](./migrations.md)) re-observes it every cycle. When it flips between `yes` and `no` the new value is stored and a `connection_access_changed` governance event is emitted. An inconclusive check never replaces a known value; the first observation of a connection, including the first one replacing a `privileges` report stored before `access` existed, is stored without an event.
- When the database refuses a write that the stored value allowed (`MISSING_GRANT`, `RLS_VIOLATION`, or `READ_ONLY_CONNECTION` from a read-only session), the stored value is re-checked, at most once per connection per minute.
- `POST /{connection_id}/refresh` re-observes it on demand, and a flip found there emits `connection_access_changed` with `detected_by: refresh`. As in the scan, an inconclusive check there keeps a known `yes` or `no` (and the `privileges` report beside it) rather than storing `unknown`; the same holds for the refresh that follows an extension install.

#### capabilities.privileges fields

| Field | Type | Notes |
| --- | --- | --- |
| `is_read_only` | boolean | `true` unless Postgres confirmed the role can write, so it is also `true` while `access.can_write` is `unknown`. Derived from `access`; prefer `access.can_write` and `access.reason`. |
| `can_create_schema` | boolean | `true` if the role has `CREATE` on the current database. |
| `can_manage_extensions` | boolean or null | `true` if a rolled-back `CREATE EXTENSION` of an extension that is not installed yet succeeded, `false` if Postgres refused it for lack of permission, `null` if the probe could not finish (lock or statement timeout, dropped connection), failed for another reason (for example a missing shared library), or every candidate extension is already installed. `null` means not verified, not denied. The probe takes DDL locks, so it gives up after 2 seconds on a lock and 5 seconds in total, and it is skipped (`false`) on a read-only server. |
| `can_read_stats` | boolean | `true` if the role is a member of `pg_monitor`. Gates access to `pg_stat_statements`/`pg_locks`-backed monitoring views. |
| `current_role` | string | The role name used for this connection (`current_user`). |
| `missing_roles` | array of strings | Human-readable list of missing capabilities for UI display. **Not a stable enum**: do not switch on these strings; use the fields above instead. |
| `privilege_warnings` | array of strings | Human-readable warning messages for UI display. **Not a stable enum**: do not switch on these strings. |

If the write-access check itself fails (for example the connection drops mid-check), `access.can_write` is `unknown`, `privileges.is_read_only` is `true`, and one warning says write access could not be verified. A connection stored before `access` existed has `access: null` and reads from `privileges`; one with neither is treated as `unknown`, so no stored shape lets a write through.

#### capabilities.ssl_advisory (optional)

Emitted only when the connection URL uses `sslmode=require`. Absent otherwise. Non-blocking — the connection test still succeeds; this exists so the UI can explain the trade-off and offer a safer choice.

| Field | Type | Notes |
| --- | --- | --- |
| `code` | string enum | Stable machine identifier. Currently only `"SSL_REQUIRE_NO_CA_VERIFY"`. Safe to switch on. |
| `severity` | string enum | `"warning"` or `"info"` today. `"critical"` is reserved for future levels. Safe to switch on. |
| `sslmode` | string | The `sslmode` value the user supplied that triggered the advisory (currently always `"require"`). |
| `message` | string | Human-readable explanation. Not a stable string — display, don't parse. |
| `recommended_action` | string | Human-readable remediation suggestion. Not a stable string — display, don't parse. |

##### Advisory codes (stable enum)

| Code | Fires when | Severity | Meaning |
| --- | --- | --- | --- |
| `SSL_REQUIRE_NO_CA_VERIFY` | `sslmode=require` | `warning` | Encrypted transport, no CA verification, no hostname check. MITM-vulnerable. Prefer verify-full. |
| `SSL_VERIFY_CA_NO_HOSTNAME_CHECK` | `sslmode=verify-ca` | `info` | CA chain verified, hostname not checked. A valid cert for a different host under the same CA would be accepted. Prefer verify-full. |

Why the whole surface exists: `sslmode=require` matches libpq semantics — the connection is encrypted but the server certificate chain and hostname are not verified. A network-position attacker presenting any TLS certificate would be accepted. `verify-ca` closes the CA gap but not the hostname gap. `verify-full` closes both. Use `verify-full` when the provider certificate and trust chain support it. A verification failure is a real setup outcome: retain the explicit fallback or CA-bundle workflow rather than assuming a provider has a universally suitable public trust chain.

##### Operator note — extending the trust store

Shipped provider bundles under `shared/ca_bundles/` auto-attach when the target host matches a known provider — AWS RDS today. No env var, no per-connection setup. Load order on every `verify-ca` / `verify-full` connect: system store → `EXTRA_CA_BUNDLE_PATH` bundles → shipped provider bundle. Every layer is additive; a later layer can add trust anchors but never replaces the earlier ones, so a compromised provider bundle can't shadow a legitimate root the OS ships.

For deploys that also need to trust an internal CA, a per-instance Cloud SQL server CA, or a per-service Aiven CA, set `EXTRA_CA_BUNDLE_PATH` to one or more PEM paths, colon-separated:

```bash
# Internal CA only — RDS already auto-attaches, no need to list it here
EXTRA_CA_BUNDLE_PATH=/etc/ssl/internal-root.pem

# Multiple non-shippable roots
EXTRA_CA_BUNDLE_PATH=/etc/ssl/internal-root.pem:/etc/ssl/cloud-sql-instance.pem
```

Every path's certificates are added to the system trust store used by every `verify-ca` / `verify-full` connection — no code change, no per-connection upload. Boot refuses to start if any path is missing (a silent fallback would mask the intent). See `docs/api-doc/CA-BUNDLES.md` for the per-provider matrix (which providers need a bundle, where each comes from, how to refresh) and `plan/connection/CA.md` for the Stage 3+ roadmap (per-connection uploaded CA, workspace-level bundle).

##### Frontend rendering

- Show as a non-blocking banner on the connection detail and edit views whenever `capabilities.ssl_advisory` is present. Color by severity: `warning` → amber; `info` → blue.
- Offer a one-click "Switch to sslmode=verify-full" action that calls `POST /connections/{id}/ssl-mode` (see below).
- Do not block Save/Test — this is explainability, not enforcement.
- Switch on `code`, not on `message` / `recommended_action`. Future advisories may add new codes — an unknown `code` should render `message` verbatim with a neutral banner.

### Backend behavior

- Parses the URL and resolves DNS asynchronously.
- Blocks private/loopback/link-local IPs in production (SSRF protection).
- Resolves and rejects private, loopback, and link-local targets before connecting. The connection is then made by hostname because some managed providers require hostname/SNI routing; DNS may be resolved again by the driver.
- Applies Neon DSN patching for asyncpg SNI compatibility.
- Strips libpq-only query parameters (`channel_binding`, `gssencmode`, `target_session_attrs`, `sslsni`).
- Translates `sslmode` to Python `ssl.SSLContext`.
- Retries transient failures (OSError, PostgresConnectionError) up to 3 times with exponential backoff.
- Extends timeout to 20s for providers known to suspend idle databases (Neon, Supabase, Railway, Render).
- Runs privilege introspection and includes the result in `capabilities.privileges`. Introspection failures are swallowed — the test still succeeds.
  - Most checks are read-only, O(1) queries (`current_user`, `usesuper`, `has_database_privilege`, `has_schema_privilege`, `pg_monitor` membership).
  - `can_manage_extensions` is determined by an actual transactional probe (`CREATE EXTENSION` of the first candidate extension that is not installed yet, inside `BEGIN`/`ROLLBACK`) rather than a role-membership check. Static signals (`pg_extension_owner` membership, the `superuser` column in `pg_available_extension_versions`) do not reliably predict this on managed providers: Aiven and Neon both permit non-superuser roles to install extensions their own catalogs mark as superuser-only. The probe always rolls back, so it never persists an extension the role didn't already have installed.

### Frontend behavior

- Show `cloud_provider` as a visual badge next to the connection name.
- Show `capabilities.privileges.privilege_warnings` as amber warnings if the role is restricted.
- Show `capabilities.ssl_advisory` (when present) as a non-blocking amber banner — see `capabilities.ssl_advisory` above for the render/switch-on-`code` contract.
- Show `was_sleeping` as an informational note ("Database was waking up — first connection may be slow").
- On `success: false`, show `error` in the form and do not enable the "Save" button.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Test completed (check `success` field for result). |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest attempted to test. |
| `422` | URL failed Pydantic validation (not a valid PostgreSQL DSN). |
| `413` | CA_BUNDLE_TOO_LARGE (ConnectionErrorResponse), or a body over the request size limit. |

### Error Response Shape

```json
{
  "error": "Share guests cannot test connections.",
  "code": "SHARE_GUEST_FORBIDDEN",
  "detail": {
    "code": "SHARE_GUEST_FORBIDDEN",
    "message": "Share guests cannot test connections."
  },
  "request_id": "6c1f..."
}
```

### Layer-2 verify-full-first behavior

When the caller's URL has no `sslmode` query parameter, the backend attempts `verify-full` on the caller's behalf and records it in `effective_sslmode`. The URL you gave us is not silently rewritten — this only affects the probe itself. If verify-full fails at TLS handshake, the response comes back with:

```json
{
  "success": false,
  "error": "TLS verification failed: certificate verify failed: self-signed certificate",
  "error_code": "SSL_VERIFY_FULL_FAILED",
  "available_fallbacks": ["verify-ca", "require"],
  "ca_bundle_upload_supported": true,
  "effective_sslmode": "verify-full",
  "cloud_provider": "unknown"
}
```

The SPA should render the three explicit choices below and re-submit `/test` with the user-selected sslmode set explicitly in the URL:

1. **Retry with `verify-ca`** — closes the CA gap but keeps hostname off. Emits the `SSL_VERIFY_CA_NO_HOSTNAME_CHECK` advisory.
2. **Retry with `require`** — encrypts only. Emits the `SSL_REQUIRE_NO_CA_VERIFY` advisory. This is the last-resort choice and should be visually de-emphasized.
3. **Add a CA bundle** (owner only): re-submit `/test` with the URL set to `sslmode=verify-full` and the operator's PEM in `ca_bundle_pem`. On success, send the same URL and PEM to `POST /`; the CA is pinned to the new connection in the same transaction that creates it. Nothing needs to be saved first, because a failed check is never saved.

Every choice above is a fresh explicit action by the user. The backend never silently downgrades between attempts.

---

## POST /

Create a new persisted connection in the workspace. Tests the URL first, then persists it with encrypted credentials and triggers automatic baseline initialization.

### Frontend intent

Call this route when the user clicks "Save" after a successful test. On 201, navigate to the connection detail page and poll `baseline_state` to show baseline initialization progress. On 409, show the conflict message. On 422, show the test failure reason. On 403, show the tier upgrade prompt for keep-alive or the share-link rejection.

### Authentication

Bearer token required. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `url` | string | Yes | Valid PostgreSQL DSN | Same validation as `/test`. |
| `name` | string | Yes | 1-120 characters | Display name. Must be unique within the workspace. |
| `keep_alive_enabled` | boolean | No | Defaults to `false` | Enables background keep-alive pings. Needs a workspace plan with `limits.can_keep_alive` (see `GET /billing/limits/{workspace_id}`); otherwise 403 `ENTITLEMENT_EXCEEDED`. |
| `keep_alive_interval_seconds` | integer | No | 60-3600, defaults to 300 | Interval between background pings. |
| `ca_bundle_pem` | string or null | No | PEM, 27 characters to 32 KiB. Owner only. | A per-connection CA, pinned (encrypted, fingerprinted) when the connection is created. Used for the connection test on top of the workspace CA bundle. Requires the URL itself to say `sslmode=verify-ca` or `sslmode=verify-full`, otherwise 422 `CA_BUNDLE_REQUIRES_VERIFYING_SSLMODE`. Satisfies a workspace's `require_ca_bundle_pinned` policy. |
| `acknowledged_sslmode` | string or null | No | One of `disable`, `allow`, `prefer`, `require`, `verify-ca`, `verify-full` | Explicit acknowledgment used only when `url` has no `sslmode` query parameter. See "Layer-1 no-silent-coercion" below. |
| `default_schema` | string or null | No | 1–63 ASCII letters, digits, or underscores (`^[a-zA-Z0-9_]+$`) | Schema used for baseline and downstream connection-scoped workflows. If omitted, the backend uses the workspace default, then `public`. |

```json
{
  "url": "postgresql://user:password@host/db?sslmode=verify-full",
  "name": "Production DB",
  "keep_alive_enabled": false,
  "keep_alive_interval_seconds": 300,
  "default_schema": "public"
}
```

### Layer-1 no-silent-coercion (SSL_MODE_UNSPECIFIED)

When the caller submits a URL with no `sslmode` query parameter and no `acknowledged_sslmode` field, the endpoint returns 422 with a structured body — the backend does NOT pick an sslmode on the caller's behalf at persistence time (unlike `/test`, which probes with verify-full):

```json
{
  "detail": {
    "code": "SSL_MODE_UNSPECIFIED",
    "recommended_sslmode": "verify-full",
    "message": "Your connection URL has no sslmode set. Calyphant does not pick one for you. Re-submit the URL with ?sslmode=verify-full (recommended — strongest security) or another explicit value and set acknowledged_sslmode on the request to confirm."
  }
}
```

Frontend contract:

1. Read `recommended_sslmode` from the error body to render the "recommended" label (do not hardcode the string — the backend is the source of truth).
2. Prompt the user: "Your URL has no sslmode set. We recommend `verify-full`. [Accept recommendation] [Choose a different mode]"
3. Re-submit with the URL rewritten client-side to include `?sslmode=<chosen>` AND `acknowledged_sslmode: "<chosen>"` set on the body. Both must match.

If `acknowledged_sslmode` is set to a value not in `SSLMode` the endpoint returns 422 with `code: "SSL_MODE_INVALID_ACKNOWLEDGMENT"`.

### Layer-3 workspace-policy enforcement (WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED)

If the workspace's `require_verify_full_on_connections` policy is on (see `PATCH /workspaces/{id}/security-policy` in `teams.md`) and the caller's sslmode is anything other than `verify-full`, the endpoint returns 422 BEFORE the TLS handshake is attempted:

```json
{
  "detail": {
    "code": "WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED",
    "message": "This workspace requires sslmode=verify-full on every connection. Re-submit with ?sslmode=verify-full."
  }
}
```

The SPA should render this as a blocking error banner explaining the workspace policy and offering to switch the URL to verify-full.

### Response

Status: `201`

Returns a full `ConnectionResponse` with `baseline_state` reflecting the automatic baseline attempt.

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "workspace_id": "9b2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "name": "Production DB",
  "slug": "production-db",
  "host": "host",
  "port": 5432,
  "database": "db",
  "pg_version": "PostgreSQL 16.1",
  "cloud_provider": "unknown",
  "status": "active",
  "lifecycle_state": "baseline_required",
  "last_connected_at": "2026-06-27T12:00:00+00:00",
  "keep_alive_enabled": false,
  "keep_alive_interval_seconds": 300,
  "default_schema": "public",
  "capabilities": {},
  "baseline_state": {
    "lifecycle_state": "baseline_required",
    "is_ready": false,
    "retry_available": true,
    "last_attempt_status": "valid_snapshot",
    "last_error_code": null,
    "last_error": null,
    "migration_id": "abc123",
    "migration_version": "v1"
  },
  "ca_bundle_fingerprint": null,
  "created_at": "2026-06-27T12:00:00+00:00"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Durable connection id. |
| `workspace_id` | UUID | Owning workspace. |
| `name` | string | Display name. |
| `slug` | string | URL-safe slug derived from name. |
| `host` | string or null | Resolved hostname. |
| `port` | integer or null | Port number. |
| `database` | string or null | Database name. |
| `pg_version` | string or null | PostgreSQL version. |
| `cloud_provider` | string | Detected cloud provider. |
| `status` | string | `active`, `sleeping`, `unreachable`, or `degraded`. |
| `lifecycle_state` | string | `baseline_required` or `ready`. |
| `last_connected_at` | string or null | ISO timestamp of last successful connection. |
| `keep_alive_enabled` | boolean | Whether background pings are enabled. |
| `keep_alive_interval_seconds` | integer | Ping interval. |
| `default_schema` | string | Resolved schema used for baseline and other connection-scoped work. It is never null in a response. |
| `capabilities` | object | What the last connection test detected, always the same closed shape (see `capabilities` above). Baseline state is in `baseline_state`. Keys other features keep on the stored document (display columns, drift scan, schema epoch) are never returned. |
| `baseline_state` | object | Structured baseline lifecycle summary. |
| `ca_bundle_fingerprint` | string or null | SHA-256 hex digest of the pinned per-connection CA bundle, or `null` when no override is set. See `ConnectionResponse Shape Reference` for rendering guidance. |
| `ssl_mode` | string or null | The `sslmode` the stored URL carries (`disable`, `allow`, `prefer`, `require`, `verify-ca`, `verify-full`). `null` means the URL names no sslmode (the driver default applies) or could not be read: show it as Unknown, never as off. |
| `connectivity_error` | string or null | Why the latest connectivity check failed. See `ConnectionResponse Shape Reference`. |
| `created_at` | string | ISO timestamp. |

### Backend behavior

- Rejects share-link users before any mutation.
- Rejects `keep_alive_enabled` when the workspace's plan has `limits.can_keep_alive = false`.
- With `ca_bundle_pem`: owner only, size and PEM validated, and the URL must say `verify-ca` or `verify-full`.
- Enforces `require_ca_bundle_pinned`: on a workspace with that policy, a `verify-full` connection must send `ca_bundle_pem` (422 `WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED` otherwise).
- Runs `test_connection()` first with the workspace CA bundle and `ca_bundle_pem` loaded. If the test fails, returns 422 without persisting.
- Encrypts the URL with Fernet before persisting. The plaintext URL is never stored.
- Enforces workspace-level uniqueness on name, slug, and physical endpoint tuple (host, port, database).
- Triggers automatic baseline initialization after creation.
- Dispatches workspace notifications for baseline success or failure.

### Frontend behavior

- On 201, navigate to the connection detail page.
- Poll `baseline_state.is_ready` to show initialization progress.
- If `baseline_state.last_error` is present, show a retry button.
- On 403 with keep-alive tier message, show the upgrade prompt.
- On 422 `Connection test failed: TLS verification failed…`, offer to add a CA bundle (owner) and re-submit with `ca_bundle_pem`.
- On 409, show "A connection with the same name or endpoint already exists."

### Status Codes

| Code | When |
| --- | --- |
| `201` | Connection created and baseline attempted. |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest, a workspace plan without keep-alive, or a non-owner sending `ca_bundle_pem`. |
| `409` | Duplicate name, slug, or endpoint in the workspace. |
| `422` | Connection test failed, or URL validation failed. Detail includes the test error reason (e.g. `"Connection test failed: Authentication failed."`). |
| `413` | CA_BUNDLE_TOO_LARGE (ConnectionErrorResponse), or a body over the request size limit. |

### Error Response Shape

```json
{
  "error": "A connection with the same name or database endpoint already exists in this workspace.",
  "code": "CONNECTION_CONFLICT",
  "detail": {
    "code": "CONNECTION_CONFLICT",
    "message": "A connection with the same name or database endpoint already exists in this workspace."
  },
  "request_id": "6c1f..."
}
```

Or for test failures:

```json
{
  "error": "Connection test failed: Authentication failed. Check your username and password.",
  "code": "CONNECTION_TEST_FAILED",
  "detail": {
    "code": "CONNECTION_TEST_FAILED",
    "message": "Connection test failed: Authentication failed. Check your username and password."
  },
  "request_id": "6c1f..."
}
```

---

## GET /

List all active connections in the workspace with pagination.

### Frontend intent

Call this route to render the connections list page. Results are ordered newest first by `created_at`.

### Authentication

Bearer token required. Share-link guests are allowed (read-only).

### Request

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `limit` | integer | No | 1-100, defaults to 50 | Maximum connections per page. |
| `offset` | integer | No | ≥0, defaults to 0 | Number of connections to skip. |

### Response

Status: `200`

```json
{
  "items": [
    { "id": "...", "name": "Production DB", "status": "active" }
  ],
  "total": 3,
  "limit": 50,
  "offset": 0
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `items` | array | List of `ConnectionResponse` objects. |
| `total` | integer | Total active connections in the workspace. |
| `limit` | integer | Applied limit. |
| `offset` | integer | Applied offset. |

### Backend behavior

- Filters on `workspace_id` and `is_active == True`.
- Orders by `created_at` descending for deterministic pagination.
- Counts total before applying offset/limit.

### Frontend behavior

- Use `total`, `limit`, and `offset` for pagination controls.
- Refresh the list after creating, updating, or deleting a connection.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Connections returned. |
| `401` | Missing, expired, or invalid token. |
| `403` | No workspace context (user has no active workspace). |
| `422` | `limit` or `offset` out of range. |

---

## GET /summary

One call for the workspace home. It replaces a per-connection fan-out for the "pending approvals", "failed backups" and "needs attention" cards.

### Authentication

Bearer token scoped to a workspace. Any member role may read it. Share-link guests get `403`.

### Request

No request body, no query parameters. The workspace comes from the token.

### Backend behavior

1. Runs six queries in total (a count and a capped list for each card), whatever the number of connections.
2. Only active connections of the caller's workspace count; a deleted connection never contributes.
3. Read-only. A failed query returns an error, never zeros.

### Frontend intent

Call it once when the workspace home mounts and again on `migration_*`, `backup_progress` and `connection_lifecycle_changed` socket events (debounced). Do not call the per-connection routes for these cards.

### Response

Status: `200`

```json
{
  "pending_approvals": {
    "count": 23,
    "items": [
      { "id": "uuid", "connection_id": "uuid", "migration_id": "uuid", "created_at": "2026-11-19T10:00:00+00:00" }
    ]
  },
  "failed_backups": {
    "count": 2,
    "window_days": 7,
    "items": [{ "id": "uuid", "connection_id": "uuid", "created_at": "2026-11-18T03:00:00+00:00" }]
  },
  "connections_needing_attention": {
    "count": 3,
    "items": [{ "id": "uuid", "name": "prod", "reason": "unreachable" }]
  }
}
```

### Definitions

| Card | What counts |
| --- | --- |
| `pending_approvals` | Migration approval requests with status `pending` that have not expired, on active connections in this workspace |
| `failed_backups` | Backups with status `failed` created in the last `window_days` (7) days, on active connections |
| `connections_needing_attention` | Active connections whose status is `unreachable` or `degraded`, or whose lifecycle state is `baseline_required`. `reason` is `unreachable`, `degraded` or `baseline_required`, in that priority when more than one applies. `sleeping` is not attention |

`count` is exact. `items` is capped at 20, newest first, so show "and N more" when `count > items.length`. A real zero is `{ "count": 0, "items": [] }`; a failed read is an error, never zeros.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Summary returned |
| `401` | Missing, expired or invalid token |
| `403` | No workspace context, or a share-link guest |

Declared before `GET /{connection_id}`, so `summary` is never parsed as an id.

---

## GET /{connection_id}

Get a single connection by ID.

### Frontend intent

Call this route to render the connection detail page.

### Authentication

Bearer token required. Share-link guests are allowed (read-only).

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection to retrieve. |

### Response

Status: `200`

Returns a full `ConnectionResponse` (same shape as the create response).

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "workspace_id": "9b2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "name": "Production DB",
  "slug": "production-db",
  "host": "host.example.internal",
  "port": 5432,
  "database": "db",
  "pg_version": "PostgreSQL 16.1",
  "cloud_provider": "unknown",
  "status": "active",
  "lifecycle_state": "ready",
  "last_connected_at": "2026-06-27T12:00:00+00:00",
  "keep_alive_enabled": false,
  "keep_alive_interval_seconds": 300,
  "default_schema": "public",
  "capabilities": {},
  "baseline_state": {
    "lifecycle_state": "ready",
    "is_ready": true,
    "retry_available": false,
    "last_attempt_status": "valid_snapshot",
    "last_error_code": null,
    "last_error": null,
    "migration_id": "abc123",
    "migration_version": "v1"
  },
  "ca_bundle_fingerprint": null,
  "created_at": "2026-06-27T12:00:00+00:00"
}
```

### Backend behavior

- Scoped by `workspace_id` and `is_active == True`. Returns 404 for connections outside the workspace or soft-deleted connections.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Connection returned. |
| `401` | Missing, expired, or invalid token. |
| `404` | Connection not found or not in the caller's workspace. |

---

## PATCH /{connection_id}

Update connection display name or keep-alive settings. Requires editor role or above.

### Frontend intent

Call this route from the connection settings panel when the user renames a connection or toggles keep-alive. On success, refresh the connection detail. On 409, show the name conflict message.

### Authentication

Bearer token required. Share-link guests are rejected with 403. Requires editor, admin, or owner role.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `name` | string | No | 1-120 characters | New display name. Must be unique in workspace. Slug is recomputed automatically. |
| `keep_alive_enabled` | boolean | No | — | Toggle background pings. Enabling is rejected with 403 `ENTITLEMENT_EXCEEDED` when the workspace plan has `limits.can_keep_alive = false`. |
| `keep_alive_interval_seconds` | integer | No | 60-3600 | New ping interval. |
| `default_schema` | string | No | 1–63 ASCII letters, digits, or underscores (`^[a-zA-Z0-9_]+$`) | Replaces the stored default schema. `null` is invalid; omit the field to leave it unchanged. |

```json
{
  "name": "Staging DB"
}
```

### Response

Status: `200`

Returns the updated `ConnectionResponse`.

### Backend behavior

- Rejects share-link users and viewers.
- Rejects `keep_alive_enabled: true` when the workspace plan has `limits.can_keep_alive = false`.
- Recomputes `slug` when `name` changes and checks both name and slug uniqueness.
- Only updates fields included in the request (partial update).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Connection updated. |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest, insufficient role, or enabling keep-alive on a plan without it. |
| `404` | Connection not found. |
| `409` | Name or slug conflict with another connection in the workspace. |
| `422` | Request body validation failed (e.g. `name` empty, `keep_alive_interval_seconds` out of range). Also fires with code `CONNECTION_UPDATE_INVALID` and message `"default_schema cannot be set to null; omit the field to leave it unchanged."` when the caller sends `default_schema: null`. Standard Pydantic validation on `default_schema` (empty string, over 63 chars, non-identifier characters) surfaces through FastAPI's `422` validation-detail array. |

### Error Codes

The `default_schema: null` case above returns `CONNECTION_UPDATE_INVALID`. See the domain-level Error Codes table for the shared code surface.

---

## DELETE /{connection_id}

Soft-delete a connection. Requires owner or admin role. Scrubs encrypted credentials on delete.

### Frontend intent

Call this route when the user confirms connection deletion. On 204, navigate back to the connections list. On 403, show a permission error. On 404, the connection was already deleted.

### Authentication

Bearer token required. Share-link guests are rejected with 403. Requires owner or admin role.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection to delete. |

### Response

Status: `204`

No body returned. On success, the connection is soft-deleted and credentials scrubbed.

```txt
(empty body)
```

### Backend behavior

- Rejects share-link users and non-owner/admin roles.
- Sets `is_active = False`, replaces `encrypted_url` with a scrubbed ciphertext, and clears `ca_bundle_encrypted` + `ca_bundle_fingerprint` to prevent credential hoarding.
- Only deletes connections with `is_active == True` — re-deleting an already-deleted connection returns 404.
- Invalidates both Redis cache keys `calyphant:conn_url:{workspace_id}:{connection_id}` and `calyphant:conn_ca:{workspace_id}:{connection_id}` immediately.

### Frontend behavior

- Confirm deletion with the user before sending.
- On 204, remove the connection from local state and navigate to the list.

### Status Codes

| Code | When |
| --- | --- |
| `204` | Connection deleted. |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest or insufficient role. |
| `404` | Connection not found or already deleted. |

---

## POST /{connection_id}/ping

Manual keep-alive ping. Decrypts the stored URL, fires `SELECT 1` against the target database, and updates the connection status.

### Frontend intent

Call this route when the user clicks a "Ping" or "Wake Up" button on a sleeping or unreachable connection. Show a loading spinner during the request and refresh the connection status on completion.

### Authentication

Bearer token required. Share-link guests are rejected with 403.

### Request

No request body.

### Response

Status: `200`

```json
{
  "success": true,
  "message": "Database is alive."
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `success` | boolean | Whether the ping succeeded. |
| `message` | string | Human-readable result. |

### Backend behavior

- Decrypts the stored URL and, when present, the per-connection CA bundle (Stage 3) and the workspace-level CA bundle (Stage 4). Both are threaded into the ping so keep-alive traffic goes through the same trust story the persisted `/refresh` / `/test` paths use.
- Resolves DNS for SSRF validation, then connects by hostname (SNI-preserving, same as `/test` and `/refresh`). The `resolved_ip` is no longer pinned as `host` on `asyncpg.connect` — this avoids hangs on SNI-routed providers (Aiven, Neon pooler) where connecting to the raw IP bypasses the hostname-routed edge.
- Fires a raw asyncpg `SELECT 1` with a 15-second timeout.
- Updates the connection status to `active` (on success) or `unreachable` (on failure).
- On failure, stores the fixed message `Ping failed.` in `connectivity_error`. On success it clears `connectivity_error` and updates `last_connected_at`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Ping completed (check `success` field). |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest. |
| `404` | Connection not found. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `SHARE_GUEST_FORBIDDEN` | `403` | A share-link guest tried to ping. |
| `CONNECTION_NOT_FOUND` | `404` | The connection does not exist in the workspace. |

See the domain-level Error Codes table for the shared code surface.

---

## POST /{connection_id}/heartbeat

Ephemeral UI heartbeat for keeping cloud databases awake while the Calyphant tab is open. Returns 202 instantly and fires the network pulse in the background.

### Frontend intent

Call this route on a 4-minute polling cycle from the frontend visibility API when the user has a connection detail page open. Do not show any UI feedback — this is a silent background pulse. Stop polling when the tab loses focus or the user navigates away.

### Authentication

Bearer token required. Share-link guests are allowed (heartbeats keep databases awake for read-only viewers too).

### Request

No request body.

### Response

Status: `202`

```json
{
  "status": "acknowledged"
}
```

### Backend behavior

- Checks Redis for cached encrypted URL (`calyphant:conn_url:{workspace_id}:{connection_id}`) and per-connection CA ciphertext (`calyphant:conn_ca:{workspace_id}:{connection_id}`) — 5-minute TTL, matching the 4-minute frontend poll.
- On cache miss, fetches `encrypted_url` + `ca_bundle_encrypted` from DB, caches both ciphertexts in Redis (CA key deleted when null to evict stale pins). Plaintext never touches Redis.
- Decrypts both in-process and fires `SELECT 1` in a background task with a 3-second timeout, threading `ca_bundle_pem` into `execute_presence_heartbeat` so pinned-CA workspaces share the same trust story as `/ping`/`/refresh`/`/test`. Workspace-level CA is not co-cached here — rotations are rare and the plaintext must not persist beyond the request-scoped SSLContext; a future iteration can add `calyphant:workspace_ca:{workspace_id}` if heartbeat noise appears.
- Resolves DNS for SSRF validation, then connects by hostname (SNI-preserving). The `resolved_ip` is no longer pinned as `host`.
- Exceptions in the background task are silently swallowed — heartbeats are best-effort.

### Frontend behavior

- Poll every 4 minutes while the tab is visible.
- Stop polling on tab blur or navigation away.
- Do not retry on failure — the next poll cycle handles it.
- Do not show loading states or error messages.

### Status Codes

| Code | When |
| --- | --- |
| `202` | Heartbeat acknowledged. |
| `401` | Missing, expired, or invalid token. |
| `404` | Connection not found (on cache miss fallback). |

---

## POST /{connection_id}/refresh

Re-test the connection and update stored metadata (version, capabilities, cloud provider). Useful after enabling extensions, upgrading the database, or changing provider settings.

### Frontend intent

Call this route when the user clicks "Refresh" on a connection detail page. On completion, refresh the connection detail to show updated version and capabilities.

### Authentication

Bearer token required. Share-link guests are rejected with 403.

### Request

No request body.

### Response

Status: `200`

Returns the updated `ConnectionResponse` with fresh metadata.

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "workspace_id": "9b2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "name": "Production DB",
  "slug": "production-db",
  "host": "host.example.internal",
  "port": 5432,
  "database": "db",
  "pg_version": "PostgreSQL 16.1",
  "cloud_provider": "unknown",
  "status": "active",
  "lifecycle_state": "ready",
  "last_connected_at": "2026-06-27T12:00:00+00:00",
  "keep_alive_enabled": false,
  "keep_alive_interval_seconds": 300,
  "default_schema": "public",
  "capabilities": {},
  "baseline_state": {
    "lifecycle_state": "ready",
    "is_ready": true,
    "retry_available": false,
    "last_attempt_status": "valid_snapshot",
    "last_error_code": null,
    "last_error": null,
    "migration_id": "abc123",
    "migration_version": "v1"
  },
  "ca_bundle_fingerprint": null,
  "created_at": "2026-06-27T12:00:00+00:00"
}
``` If the refresh test fails, the connection status is set to `unreachable` but the response is still 200 — inspect `status` to determine the outcome.

### Backend behavior

- Split into two discrete DB transactions to avoid holding a connection pool slot during the network test.
- Transaction 1: fetch encrypted URL, encrypted per-connection CA bundle (Stage 3), and the workspace CA bundle (Stage 4).
- Network: decrypt and run `test_connection()` with both CA bundles threaded, so the refresh probe walks the same trust story as `/test`. This route connects by hostname (like `/test`), not by pre-resolved IP.
- Transaction 2: apply metadata updates via the service layer.
- On success: updates `pg_version`, `pg_version_num`, `capabilities`, `cloud_provider`, and sets status to `active`.
- On failure: sets status to `unreachable` and stores the test error in `connectivity_error`, which the response returns. On success `connectivity_error` is cleared.

### Frontend behavior

- Show a loading spinner during the refresh.
- On completion, re-render capabilities, version badge, and provider badge.
- Check `status` field — if `unreachable`, show a warning that the database could not be reached.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Refresh completed (check `status` field for result). |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest. |
| `404` | Connection not found. |
| `413` | The request body exceeds the size limit. |

---

## POST /{connection_id}/ssl-mode

Rewrite the stored URL's `sslmode` query parameter and re-test. Layer-1 one-click switch. Preserves host, port, database, and username — baseline lineage stays glued to the same physical database.

### Frontend intent

Call this route when the user clicks the "Switch to sslmode=verify-full" button on the `capabilities.ssl_advisory` banner, or when accepting one of the Layer-2 fallback options after a `SSL_VERIFY_FULL_FAILED` result.

### Authentication

Bearer token required. Share-link guests are rejected with 403. Requires editor role or above.

### Request

Path: `/api/v1/connections/{connection_id}/ssl-mode`

Body: `application/json`

| Field | Type | Required | Values |
| --- | --- | --- | --- |
| `sslmode` | string | Yes | One of `"verify-full"`, `"verify-ca"`, `"require"`. |

```json
{ "sslmode": "verify-full" }
```

Other sslmode values (`disable`, `allow`, `prefer`) exist in the SSLMode enum but are not reachable via this endpoint — a user with a genuine need for them recreates the connection with an explicit URL.

### Response

Status: `200`

Returns the updated `ConnectionResponse`. When the requested sslmode already matches the stored one, the endpoint is a no-op and returns the current connection unchanged.

### Backend behavior

- Decrypts the stored URL, rewrites ONLY the sslmode query parameter, and asserts host/port/database/username are byte-identical before/after (invariant guard).
- Runs `test_connection()` against the new URL. On failure the stored URL is untouched.
- Enforces the workspace TLS policy (Layer 3) BEFORE the TLS attempt. When `require_verify_full_on_connections=true`, non-verify-full switches are refused with `WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED`.
- On success: re-encrypts and persists, invalidates the URL cache (`calyphant:conn_url:{workspace_id}:{connection_id}`), and emits a structured log line `connection.ssl_mode_switched` with `{connection_id, workspace_id, actor_id, before, after}`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Switch succeeded, or the requested sslmode already matched (no-op). |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest, or role below editor. |
| `404` | Connection not found in this workspace. |
| `422` | TLS/connection test on the new URL failed; or workspace policy refuses this sslmode. Detail body carries a `code` when the reason is structured. |
| `500` | Internal invariant violated (host/port/db/username drift). Should never happen; report as a bug. |

### Error Response Shape

Workspace-policy refusal (weaker mode blocked):

```json
{
  "detail": {
    "code": "WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED",
    "message": "This workspace requires sslmode=verify-full. Switching to a weaker mode is refused."
  }
}
```

Workspace-policy refusal (verify-full without a pinned CA):

```json
{
  "detail": {
    "code": "WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED",
    "message": "This workspace requires a pinned CA on every verify-full connection. Upload a CA bundle to the connection before switching to verify-full."
  }
}
```

Fires when the workspace has `require_ca_bundle_pinned = true` and the caller is switching to `verify-full` on a connection that does not yet carry a per-connection CA bundle. Upload a bundle via `POST /{connection_id}/ca-bundle` first, then retry the switch.

TLS test failure on the new URL:

```json
{ "detail": "SSL mode switch refused: TLS verification failed: certificate verify failed" }
```

### Frontend behavior

- On 200, refresh the connection detail view. The `capabilities.ssl_advisory` will disappear if the new sslmode is verify-full.
- On 422 with a `code`, render the specific reason (policy vs. TLS failure).
- On 500, treat as an internal bug — surface a generic error and report it.

---

## POST /{connection_id}/baseline/retry

Retry baseline schema introspection for a connection stuck in `baseline_required` state. Requires owner or admin role.

### Frontend intent

Call this route when the user clicks "Retry Baseline" on a connection that failed initial baseline setup. On success, the connection transitions to `ready` and migration operations become available. On failure, show the error from `baseline_state`.

### Authentication

Bearer token required. Share-link guests are rejected with 403. Requires owner or admin role.

### Request

No request body.

### Response

Status: `200`

Returns the updated `ConnectionResponse` with fresh `baseline_state`.

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "workspace_id": "9b2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "name": "Production DB",
  "slug": "production-db",
  "host": "host.example.internal",
  "port": 5432,
  "database": "db",
  "pg_version": "PostgreSQL 16.1",
  "cloud_provider": "unknown",
  "status": "active",
  "lifecycle_state": "ready",
  "last_connected_at": "2026-06-27T12:00:00+00:00",
  "keep_alive_enabled": false,
  "keep_alive_interval_seconds": 300,
  "default_schema": "public",
  "capabilities": {},
  "baseline_state": {
    "lifecycle_state": "ready",
    "is_ready": true,
    "retry_available": false,
    "last_attempt_status": "valid_snapshot",
    "last_error_code": null,
    "last_error": null,
    "migration_id": "abc123",
    "migration_version": "v1"
  },
  "ca_bundle_fingerprint": null,
  "created_at": "2026-06-27T12:00:00+00:00"
}
```

### Backend behavior

- Validates role (owner/admin only).
- Decrypts the stored URL, fetches workspace + per-connection CA bundles, and runs baseline introspection with a 20-second timeout via `pool_manager.get_engine` (CA-aware engine bypasses the plain `connection_id` cache so verify-full pinned-CA baselines succeed where they previously failed).
- On success: creates or returns existing baseline migration, sets status to `active`, clears `last_error`.
- On failure: sets status to `degraded`, records the error in `capabilities.baseline_introspection`.
- Dispatches workspace notifications for both success and failure outcomes.
- Idempotent: retrying an already-ready connection returns the existing baseline.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Retry completed (check `baseline_state` for outcome). |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest or insufficient role. |
| `404` | Connection not found. |

---

## POST /{connection_id}/baseline/reonboard

Destructive operator-level baseline re-onboard. Destroys the existing migration lineage and creates a fresh baseline from the current database state. Requires owner or admin role and a written reason.

### Frontend intent

Call this route from an admin-only "Re-onboard" modal that requires the user to type a reason (minimum 8 characters). Show a destructive action confirmation before calling. On success, the connection returns to `ready` with a new baseline. On 409, show the failure reason from `baseline_state`.

### Authentication

Bearer token required. Share-link guests are rejected with 403. Requires owner or admin role.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `reason` | string | Yes | 8-2000 characters, must contain non-whitespace | Audit trail for why the re-onboard was requested. |

```json
{
  "reason": "Database was migrated externally by the DBA team and needs fresh baseline."
}
```

### Response

Status: `200` (success) or `409` (failure)

Returns the updated `ConnectionResponse` in both cases. On failure, HTTP status is 409 but the body still contains the connection state for UI rendering.

### Backend behavior

- Validates role (owner/admin only).
- Acquires a `SELECT ... FOR UPDATE` lock on the connection to prevent concurrent re-onboards.
- Fingerprints the existing migration lineage (SHA-256 hash) before destruction for audit trail.
- Runs baseline introspection validation on the current database state.
- On validation failure: preserves existing lineage, records failure in capabilities, returns 409.
- On validation success: resets lifecycle to `baseline_required`, deletes all existing migration records and series for this connection, creates a new baseline migration, then transitions to `ready`.
- Records full audit metadata in `capabilities.baseline_reonboard_request` including actor, reason, old lineage fingerprint, and outcome.
- Dispatches workspace notifications at each stage (started, succeeded/failed).

### Frontend behavior

- Show a destructive action confirmation dialog before calling.
- The reason field should be a textarea with a minimum length indicator.
- On 200, refresh the connection detail and show a success banner.
- On 409, show `baseline_state.last_error` and offer a retry.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Re-onboard succeeded. Connection is ready. |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest or insufficient role. |
| `404` | Connection not found. |
| `409` | Baseline introspection or initialization failed. Response body still contains the connection state for UI rendering. |
| `422` | Request body validation failed (e.g. `reason` too short or blank). |

### Error Response Shape

```json
{
  "error": "Baseline re-onboard requires owner/admin role.",
  "code": "INSUFFICIENT_ROLE",
  "detail": {
    "code": "INSUFFICIENT_ROLE",
    "message": "Baseline re-onboard requires owner/admin role.",
    "required_role": "admin",
    "current_role": "viewer",
    "allowed_roles": [
      "owner",
      "admin"
    ]
  },
  "request_id": "6c1f..."
}
```

---

## POST /{connection_id}/ca-bundle

Attach or replace this connection's per-connection CA bundle (Stage 3). Owner-only.

### Authentication

Bearer token required. Share-link guests are rejected with 403. Requires workspace owner role.

### Frontend intent

Two triggers:

1. A `POST /test` came back with `error_code: "SSL_VERIFY_FULL_FAILED"` and `ca_bundle_upload_supported: true`. The user picks "Upload CA bundle", the SPA reads a `.pem` / `.crt` file as text, and POSTs it here after the connection exists.
2. The connection detail view exposes an "Update CA bundle" affordance for owners so an operator can rotate the pinned CA when the upstream root changes.

### Request

```http
POST /connections/{connection_id}/ca-bundle
Content-Type: application/json
```

```json
{ "pem": "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----\n" }
```

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `pem` | string | Yes | One or more PEM-encoded X.509 certificates concatenated. 27–32,768 chars. |

### Backend behavior

1. Length + PEM parse validation (short-circuits before any handshake).
2. `test_connection` against the stored URL with the new CA loaded — the exact same load order used at runtime.
3. On success: encrypt, persist `ca_bundle_encrypted` + `ca_bundle_fingerprint`, invalidate the workspace URL cache, log `connection.ca_bundle_uploaded` with the fingerprint (never the PEM).
4. On failure: the stored bundle is untouched, no audit line, and the underlying TLS/parse error surfaces on the 422 body.

### Response — `200 OK`

```json
{
  "connection_id": "UUID",
  "ca_bundle_fingerprint": "sha256-hex-digest"
}
```

### Status codes

| Code | When |
| --- | --- |
| `200` | CA validated, tested, and persisted. |
| `403` | Not owner, or share-link guest. |
| `404` | Connection not found or belongs to a different workspace. |
| `413` | PEM exceeds 32 KiB. |
| `422` | `CA_BUNDLE_INVALID_PEM` (bytes don't parse as X.509) or the TLS handshake with the new CA failed. |

---

## DELETE /{connection_id}/ca-bundle

Remove this connection's per-connection CA override. Owner-only.

### Authentication

Bearer token required. Share-link guests are rejected with 403. Requires workspace owner role.

### Frontend intent

Show a "Remove pinned CA" affordance in the connection detail view when `ca_bundle_fingerprint` is populated and the current user is the workspace owner. Confirm before firing — trust falls back to system + `EXTRA_CA_BUNDLE_PATH` + shipped provider bundle after this call.

### Request

No query parameters or request body. Path parameter `connection_id` (UUID).

### Backend behavior

- No-op when the connection has no bundle — returns `200` with `ca_bundle_fingerprint: null`, no audit line.
- Refuses (`422 WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED`) when the workspace has `require_ca_bundle_pinned = true` and the connection is on `sslmode=verify-full`.
- On success: clears `ca_bundle_encrypted` and `ca_bundle_fingerprint`, invalidates the workspace URL cache, logs `connection.ca_bundle_removed` with the prior fingerprint.

### Response — `200 OK`

```json
{
  "connection_id": "UUID",
  "ca_bundle_fingerprint": null
}
```

### Status codes

| Code | When |
| --- | --- |
| `200` | Bundle removed (or already absent). |
| `403` | Not owner, or share-link guest. |
| `404` | Connection not found or belongs to a different workspace. |
| `422` | `WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED` — see `teams.md` § security-policy for the cross-domain contract. |

---


## Error Codes

Every refusal other than request validation uses one error envelope with a stable `code` (`code`, `error`, `detail.code`, `detail.message`, `request_id`). Branch on `code`; the `message` is display text. Standard request validation uses FastAPI's `422` validation-detail array.

Every code in the table below is a closed set in the OpenAPI document: `ConnectionErrorResponse` (`code` is an enum, `detail` is a `ConnectionErrorDetail` with `code`, `message` and, on the two `SSL_MODE_*` codes, `recommended_sslmode`). It is declared on every route that returns it (`404` on each `/{connection_id}` route, `409` on create and update, `413` on the three that take a PEM, `422` on test, create, update, `ssl-mode` and both `ca-bundle` routes, `500` on `ssl-mode`) as a union with `ConnectionErrorEnvelope` (the standard envelope for what remains, such as request validation). Narrow on `code`. `error_code` on a test result is likewise closed: `SSL_VERIFY_FULL_FAILED`, `UNRESOLVABLE_HOST`, `BLOCKED_HOST` or `null`.

Routes with their own "Error Codes" subsection repeat the relevant rows from the table below or point back here.

| Code | Routes | HTTP | Meaning and frontend action |
| --- | --- | --- | --- |
| `CONNECTION_NOT_FOUND` | every `/{connection_id}` route | 404 | No active connection with this id in the workspace. Refresh the list; do not retry. |
| `CONNECTION_CONFLICT` | `POST /`, `PATCH /{connection_id}` | 409 | The name, slug or database endpoint is already used by another connection in the workspace. Show the message. |
| `CONNECTION_TEST_FAILED` | `POST /` | 422 | The connection test failed, so nothing was saved. The message carries the reason (`Connection test failed: ...`). |
| `CONNECTION_UPDATE_INVALID` | `PATCH /{connection_id}` | 422 | The update is semantically invalid (for example a schema that does not exist). Show the message. |
| `SSL_MODE_SWITCH_REFUSED` | `POST /{connection_id}/ssl-mode` | 422 | The re-test with the new sslmode failed; the stored URL is unchanged. The message carries the TLS or connection error. |
| `CA_BUNDLE_REJECTED` | `POST /test`, `POST /`, `POST /{connection_id}/ca-bundle` | 422 | The CA bundle was refused for a reason not covered by the specific codes, usually because the connection test failed with it loaded. The message carries the error. |
| `CA_BUNDLE_REMOVAL_REFUSED` | `DELETE /{connection_id}/ca-bundle` | 422 | The removal was refused for a reason not covered by the policy code. The message carries it. |
| `CONNECTION_URL_IDENTITY_MISMATCH` | `POST /{connection_id}/ssl-mode` | 500 | An internal invariant failed: the rewrite changed more than the sslmode. Nothing was saved. Report it; do not retry. |
| `CONNECTION_URL_REJECTED` | routes of other domains that open the connection | 400 | The stored URL failed the SSRF check at execution time. |
| `CONNECTION_UNREACHABLE` | routes of other domains that open the connection | 503 | The database could not be reached. Back off before retrying. |
| `SSL_MODE_UNSPECIFIED` | `POST /` | 422 | No `sslmode` in the URL and no acknowledgement. Read `recommended_sslmode`; add the chosen mode to the URL and re-send `acknowledged_sslmode`. |
| `SSL_MODE_INVALID_ACKNOWLEDGMENT` | `POST /` | 422 | `acknowledged_sslmode` is not a PostgreSQL SSL-mode enum value. Do not retry unchanged. |
| `WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED` | `POST /`, `POST /{connection_id}/ssl-mode` | 422 | Workspace policy forbids a weaker mode. Switch to `verify-full`; do not offer a bypass. |
| `WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED` | `POST /`, `POST /{connection_id}/ssl-mode`, `DELETE /{connection_id}/ca-bundle` | 422 | A policy-protected verify-full connection needs a pinned CA. Send `ca_bundle_pem` on create, upload a bundle before switching, or change the workspace policy before removal. |
| `CA_BUNDLE_INVALID_PEM` | `POST /test`, `POST /`, `POST /{connection_id}/ca-bundle` | 422 | The PEM did not parse as one or more X.509 certificates. Correct the selected file. |
| `CA_BUNDLE_TOO_LARGE` | `POST /test`, `POST /`, `POST /{connection_id}/ca-bundle` | 413 | UTF-8 PEM bytes exceed 32 KiB. Provide a smaller CA chain. |
| `CA_BUNDLE_REQUIRES_VERIFYING_SSLMODE` | `POST /test`, `POST /` | 422 | A `ca_bundle_pem` was sent with an sslmode that never loads it. Use `sslmode=verify-ca` or `verify-full` in the URL, or drop the PEM. |

No 500-class code short-circuits `success: false`. `test_connection` (used by `/test`, `POST /`, `POST /{connection_id}/refresh`, `POST /{connection_id}/ssl-mode`, and `POST /{connection_id}/ca-bundle`) catches every exception raised inside its connect + probe block and returns a `ConnectionTestResult` with `success: false` and an error message. The pre-connect URL parse and SSRF check is caught the same way: a host that does not resolve, or that resolves to a loopback, link-local or private address, comes back as a failed test with `error_code` `UNRESOLVABLE_HOST` or `BLOCKED_HOST`. It no longer escapes as a `500`. Any `503` a frontend sees on these routes came from upstream infrastructure (proxy, gateway, health probe), not from the connections domain itself.

What each route that runs the test answers for such a host:

| Route | Response | Code |
| --- | --- | --- |
| `POST /test` | `200`, `success: false` | `error_code`: `UNRESOLVABLE_HOST` or `BLOCKED_HOST` |
| `POST /` | `422` | `CONNECTION_TEST_FAILED`; the message carries the reason. Nothing is saved. |
| `POST /{connection_id}/refresh` | `200` with the connection, `status: "unreachable"` and the reason in `connectivity_error` | None. This route never refuses on a failed test; read `status`. |
| `POST /{connection_id}/ssl-mode` | `422` | `SSL_MODE_SWITCH_REFUSED`; the message carries the reason. The stored URL is unchanged. |
| `POST /{connection_id}/ca-bundle` | `422` | `CA_BUNDLE_REJECTED`; the message carries the reason. The bundle is not stored. |

`UNRESOLVABLE_HOST` and `BLOCKED_HOST` appear only in `error_code` on a test result. `ssl-mode` and `ca-bundle` do not repeat them: tell the two causes apart, if you need to, from the message text, which is fixed (`The host name could not be resolved...` or `The host resolves to a private or internal address...`) and never names the resolved address.

## ConnectionResponse Shape Reference

All routes that return connection data use this shape:

```json
{
  "id": "UUID",
  "workspace_id": "UUID",
  "name": "string",
  "slug": "string",
  "host": "string | null",
  "port": "integer | null",
  "database": "string | null",
  "pg_version": "string | null",
  "cloud_provider": "string",
  "status": "active | sleeping | unreachable | degraded",
  "lifecycle_state": "baseline_required | ready",
  "last_connected_at": "ISO timestamp | null",
  "keep_alive_enabled": "boolean",
  "keep_alive_interval_seconds": "integer",
  "default_schema": "string",
  "capabilities": "object",
  "baseline_state": {
    "lifecycle_state": "string",
    "is_ready": "boolean",
    "retry_available": "boolean",
    "last_attempt_status": "string | null",
    "last_error_code": "string | null",
    "last_error": "string | null",
    "migration_id": "string | null",
    "migration_version": "string | null"
  },
  "ca_bundle_fingerprint": "string | null",
  "ssl_mode": "disable | allow | prefer | require | verify-ca | verify-full | null",
  "connectivity_error": "string | null",
  "schema_cache_ready": "boolean",
  "created_at": "ISO timestamp"
}
```

### schema_cache_ready

`true` when the Google Prompt Cache key (`schema_cache:google:{connection_id}`) for this connection is present in Redis. Populated by `GET /api/v1/connections` and `GET /api/v1/connections/{connection_id}`; mutation routes that return `ConnectionResponse` (`POST`, `PATCH`, `/refresh`, `/ssl-mode`, baseline retries) default to `false` without querying Redis. Defaults to `false` when absent, timed out, or when Redis cannot be reached (fails safe so connection reads never error or stall on Redis outage). Clients can use this as a pre-flight signal before calling `POST /api/v1/ai/{connection_id}/sql`, which otherwise fails with `400 SCHEMA_CACHE_NOT_READY`.

### connectivity_error

Why the latest connectivity check (`/refresh`, `/ping` or the keep-alive sweep) failed. Set while `status` is `unreachable`; `null` once a check succeeds, and `null` for a connection that was unreachable before this field existed. It is separate from `baseline_state.last_error`, which only describes the baseline attempt: show it next to the status badge, not on the baseline retry prompt. `/ping` and keep-alive record a fixed message (`Ping failed.`, `Keep-alive ping failed.`); `/refresh` records the test's own message, which never names a resolved internal address.

### ssl_mode

Read from the stored URL on every response, so it can never disagree with what the connection actually uses. `null` is Unknown: the URL has no `sslmode` (the driver default applies) or it could not be read. Do not render `null` as "TLS off".

### ca_bundle_fingerprint

SHA-256 hex digest (64 lowercase hex chars) of the pinned per-connection CA bundle, or `null` when no override is set. Never the PEM itself. Use the fingerprint only for display and audit — trust decisions come from the CA content the backend loads.

Render on the connection detail view alongside the workspace-level fingerprint (from `GET /workspaces/{id}/security-policy` in `teams.md`):

- Neither set → **Trust: system + provider**.
- Workspace set only → **Trust: system + workspace `sha256:w1w2…`**.
- Connection set only → **Trust: system + connection `sha256:c3c4…`**.
- Both set → **Trust: system + workspace `sha256:w1w2…` + connection `sha256:c3c4…`**.

The backend layers them additively in that same order — system → `EXTRA_CA_BUNDLE_PATH` → shipped provider bundle → workspace bundle → per-connection bundle. Later layers add anchors, never replace earlier ones.

### baseline_state fields

| Field | Type | Notes |
| --- | --- | --- |
| `lifecycle_state` | string | Current lifecycle state value. |
| `is_ready` | boolean | `true` when `lifecycle_state == "ready"`. |
| `retry_available` | boolean | `true` when baseline can be retried (i.e. not yet ready). |
| `last_attempt_status` | string or null | `"valid_snapshot"` on success, `"failed"` on failure. |
| `last_error_code` | string or null | Closed enum: `INTROSPECTION_TIMEOUT`, `INTROSPECTION_UNAVAILABLE`, `TARGET_SCHEMA_MISSING`, `INTROSPECTION_INCOMPLETE`, `INTROSPECTION_INCONSISTENT`, `MISSING_EXPLICIT_BASELINE_MARKER`, `LINEAGE_BASELINE_INVARIANT_VIOLATION`, `ACTIVE_MIGRATION_SERIES_NOT_WRITABLE`, `CONNECTION_NOT_FOUND`, or `UNCLASSIFIED` (an attempt recorded by an older release with a code outside this list; `last_error` still says why). |
| `last_error` | string or null | Human-readable error message. |
| `migration_id` | string or null | ID of the baseline migration if one was created. |
| `migration_version` | string or null | Version string of the baseline migration. |

---

## Background: Keep-Alive Worker

Connections with `keep_alive_enabled: true` are pinged at the configured `keep_alive_interval_seconds` (default 300s / 5 minutes, range 60–3600) by a scheduled background sweep task (`keepalive_pings`). Each ping decrypts the URL, fires `SELECT 1`, and updates the connection status. Keep-alive is part of the workspace plan: `limits.can_keep_alive` is `false` on the free plan (`explorer`) and `true` on Team, Business and Enterprise. The check is on the workspace's plan, not the user's, and it applies twice: enabling is rejected at the API boundary, and each sweep re-reads the plan, so a workspace that downgrades stops being pinged (its `keep_alive_enabled` flags are kept, and pings resume on upgrade).

---

## Changelog

### 2026-12-08 NON-BREAKING

**Added**
- `connectivity_error` on every `ConnectionResponse`: why the latest `/refresh`, `/ping` or keep-alive check failed, `null` while reachable.

**Fixed**
- A failed connectivity check no longer overwrites the stored baseline error, so `baseline_state.last_error` can no longer show a connectivity message.

### 2026-12-01 NON-BREAKING

**Fixed**
- `POST /test` with a host that does not resolve, or that resolves to a private, loopback or link-local address, returned an uncoded `500`. It now returns `200` with `success: false` and `error_code` `UNRESOLVABLE_HOST` or `BLOCKED_HOST`; `POST /` returns its usual `422 CONNECTION_TEST_FAILED`. The message no longer names the resolved internal address.
- `POST /{connection_id}/baseline/reonboard` declares its `409` in OpenAPI. The body is the connection (`ConnectionResponse`), as the docs already described.
- Error Codes said `refresh`, `ssl-mode` and `ca-bundle` also answered an uncoded `500` for such a host. They run the same test, so the fix above covered them too. The section now lists what each returns: `refresh` is `200` with `status: "unreachable"`, `ssl-mode` is `422 SSL_MODE_SWITCH_REFUSED`, `ca-bundle` is `422 CA_BUNDLE_REJECTED`.

### 2026-11-25 NON-BREAKING

**Added**
- `capabilities.access`: whether the role can write (`yes`, `no`, `unknown`), why not, and when it was observed. It is re-observed by the scheduled drift scan and after a refused write, so a role that gains or loses write access is picked up without a refresh.
- `403 ACCESS_UNVERIFIED` on write paths while write access has not been verified. It is retryable; `READ_ONLY_CONNECTION` is not.
- `403 MISSING_GRANT` and `403 RLS_VIOLATION` when the database refuses a write that no route handled, instead of a `500`.

**Changed**
- Write access is judged on the connection's `default_schema` and on row grants, not on `CREATE` in `public`. A role with `INSERT`, `UPDATE` or `DELETE` on its tables but no `CREATE` on `public` (the usual application role on PostgreSQL 15 and later) is no longer reported read-only.
- A standby, or a role or database defaulting to read-only transactions, is `can_write: "no"` even for a superuser.
- `privileges.can_manage_extensions` is `boolean or null`. The probe now installs an extension that is not present yet: it answered `true` for every role on a database where `pg_trgm` already existed. It gives up on lock and statement timeouts and reports `null`.
- `POST /{connection_id}/refresh` replaces only the detected-capability keys. It previously replaced the whole document, which reset the schema epoch and erased drift, baseline and column settings.
- A failed write-access check is stored as `unknown`, never as a stored `privileges: null`.

### 2026-11-24 NON-BREAKING

**Added**
- `ca_bundle_pem` on `POST /test` and `POST /`: a CA bundle can be supplied before anything is saved, so a connection that fails `verify-full` against a private CA can be tested and created in one step. On create it is pinned in the same transaction. Owner only; error `CA_BUNDLE_REQUIRES_VERIFYING_SSLMODE` when the URL's sslmode would not load it.
- `ssl_mode` on every `ConnectionResponse`, read from the stored URL. `null` is Unknown.
- `limits.can_keep_alive` on plan limits (see `billing.md`).
- Typed errors: `ConnectionErrorResponse` (closed `code` enum) and `ConnectionErrorEnvelope` are declared on the routes that return them. `error_code` on `POST /test` is the closed value `SSL_VERIFY_FULL_FAILED`, and `baseline_state.last_error_code` is a closed enum (with `UNCLASSIFIED` for attempts recorded by older releases).

**Changed**
- `POST /test` and `POST /` now trust the workspace CA bundle during the probe, matching `/refresh`. Previously a workspace bundle was ignored until after the connection was saved.
- `POST /` now enforces the workspace `require_ca_bundle_pinned` policy for `verify-full` connections (send `ca_bundle_pem`).
- Keep-alive is gated on the workspace plan's `can_keep_alive`, and the sweep skips workspaces whose plan no longer has it.
- Errors that were plain messages now carry a code: `CONNECTION_NOT_FOUND`, `CONNECTION_CONFLICT`, `CONNECTION_TEST_FAILED`, `CONNECTION_UPDATE_INVALID`, `SSL_MODE_SWITCH_REFUSED`, `CA_BUNDLE_REJECTED`, `CA_BUNDLE_REMOVAL_REFUSED`, `CONNECTION_URL_IDENTITY_MISMATCH`, `CONNECTION_URL_REJECTED`, `CONNECTION_UNREACHABLE`. The envelope's `error` text is unchanged; `code` was `HTTP_ERROR` and is now the specific code, and `detail` was `null` and is now `{code, message}`. Branch on `code`, not on the message.

### 2026-11-22 NON-BREAKING

**Changed**
- Every other `403` carries a code: `SHARE_GUEST_FORBIDDEN` (test, create, ping, refresh, workspace summary), `ENTITLEMENT_EXCEEDED` (24/7 keep-alive on the free tier), `WORKSPACE_CONTEXT_REQUIRED`. See [Coded 403s](./teams.md#coded-403s).
- Role refusals return `code: "INSUFFICIENT_ROLE"` with `required_role` and `current_role` in `detail` instead of a bare message. See [Role refusals](./teams.md#role-refusals).

### 2026-11-19 NON-BREAKING

**Added**
- Workspace socket event `connection_lifecycle_changed` when a connection's `status` or `lifecycle_state` changes. See `sse-pubsub-websocket.md`.
- `GET /connections/summary`: pending approvals, failed backups (7 days) and connections needing attention in one call, exact counts plus up to 20 ids each.

**Changed**
- The heartbeat route declares a response schema. Wire shapes are unchanged.
### 2026-09-21 — NON-BREAKING

#### Fixed
- `DELETE /{connection_id}` now scrubs `ca_bundle_encrypted` + `ca_bundle_fingerprint` alongside `encrypted_url` and invalidates both `calyphant:conn_url` and `calyphant:conn_ca` Redis keys — prevents credential hoarding per `principle.md:4 Safety`.
- `POST /{connection_id}/ping` now connects by hostname (SNI-preserving) rather than pre-resolved IP — same shape as `/test`/`/refresh` — and threads workspace + per-connection CA bundles. Avoids hangs on SNI-routed providers (Aiven, Neon pooler).
- `POST /{connection_id}/heartbeat` now co-caches per-connection CA ciphertext (`calyphant:conn_ca`) alongside the URL, decrypts in-process, and threads `ca_bundle_pem` into the background `SELECT 1`. Pinned-CA workspaces no longer see silent heartbeat failure; plaintext never touches Redis.
- `POST /{connection_id}/baseline/retry` and `POST /{connection_id}/baseline/reonboard` now fetch workspace + per-connection CA PEMs and pass them through `validate_baseline_introspection` → `introspection.introspect_database` → `pool_manager.get_engine` (CA-aware engine bypasses plain `connection_id` cache). Verify-full baselines that require a pinned CA now succeed on retry.
- `POST /{connection_id}/ca-bundle` routes no longer double-commit — single `get_db` transaction boundary.

#### Frontend Migration
- No wire change. On pinned-CA workspaces, `heartbeat` will now keep the DB awake (previously best-effort failure); no fallback to `ping` needed for trust reasons. `DELETE` still `204`, but `ca_bundle_fingerprint` is now `null` on any re-fetch of a soft-deleted id that 404s.

### 2026-09-12 — NON-BREAKING

#### Fixed

- Reconciled this document against every route mounted from `domains.connections.router`: all 14 mounted routes are documented, including the SSL-mode and per-connection CA-bundle routes that were missing from the authorization matrix.
- `POST /` now documents `default_schema`: its request validation, workspace-default-then-`public` resolution, and its non-null response field. `PATCH /{connection_id}` now documents that `default_schema: null` is rejected (returning `422` with the plain-string detail from `ConnectionUpdateValidationError`) and omission leaves it unchanged. The shared `ConnectionResponse` reference also includes the field.
- `POST /` response example and per-route field table now include `ca_bundle_fingerprint`, matching `ConnectionResponse` and the shared shape reference. Other routes that return a `ConnectionResponse` inherit the shared shape without repetition.
- Documented Stage 3 / Stage 4 CA-bundle threading on `POST /{connection_id}/ping` and `POST /{connection_id}/refresh`: both now decrypt and pass the per-connection and workspace-level PEMs alongside the URL, matching the persisted trust story.
- Documented the deliberate design gap on `POST /{connection_id}/heartbeat`: the pulse does NOT thread either CA bundle, so a `require_ca_bundle_pinned` workspace whose leaf cannot be validated by the system store will see silent heartbeat failure. `/ping`, `/refresh`, and `/test` still keep the database awake for those workspaces.
- Recorded the hostname vs pre-resolved-IP split on `asyncpg.connect`: `/test`, `POST /`, `POST /{connection_id}/refresh`, `POST /{connection_id}/ssl-mode`, and `POST /{connection_id}/ca-bundle` connect by hostname; `POST /{connection_id}/ping` and `POST /{connection_id}/heartbeat` connect by resolved IP.
- Added a per-route error example on `POST /{connection_id}/ssl-mode` for `WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED`, which fires when switching to `verify-full` on a policy-on workspace whose connection has no pinned CA.
- Corrected the earlier reconciliation's `503` propagation note: `service.test_connection` catches every exception in its probe block, so no `503` reaches these routes from the connections domain. A pre-connect `ValueError` (URL parse or SSRF check) surfaces as `500`, not `503`.
- Corrected `capabilities.ssl_advisory.severity`: `warning` and `info` are both live enum values today (`SSL_REQUIRE_NO_CA_VERIFY` and `SSL_VERIFY_CA_NO_HOSTNAME_CHECK` respectively); only `critical` remains reserved.
- Established the domain-level Error Codes convention: routes without their own `Error Codes` subsection emit no structured `detail.code`, and frontends must branch on HTTP status alone.
- Corrected the TLS guidance so it does not promise that every detected managed-provider endpoint can use a public trust chain with `verify-full`.

#### Frontend Migration

- No breaking wire change. Consume `default_schema` and `ca_bundle_fingerprint` from all `ConnectionResponse` payloads and include `default_schema` on `POST /` and `PATCH /{connection_id}` when a user intentionally selects a per-connection schema.
- Use only the listed `detail.code` values for control flow; display other `detail` strings without parsing them.
- Do not present `503` on these routes as a "connection attempt failed exceptionally" case. Treat a `500` from these routes as a real bug and a `503` as upstream infrastructure (proxy, gateway).
- On pinned-CA workspaces, treat `/heartbeat` as best-effort even more strictly than before: if a user reports the DB going to sleep despite the tab being open, fall back to `/ping` from a visibility-change handler.

### 2026-07-11 — NON-BREAKING

#### Fixed

- `POST /test` and `POST /{id}/refresh`: `capabilities.privileges.can_manage_extensions` was previously computed from `pg_has_role(current_user, 'pg_extension_owner', 'MEMBER')`, a role that does not exist on any stock PostgreSQL version (13–17 all lack it) — the check always failed and fell through to a Neon-only heuristic fallback. It now runs an actual capability probe (`CREATE EXTENSION IF NOT EXISTS pg_trgm` inside `BEGIN`/`ROLLBACK`, no persisted effect) that works identically across all providers. Field name and type are unchanged; the value is now accurate. Aiven connections (and any other provider previously misdetected or falling outside the Neon-only fallback) will now correctly report `can_manage_extensions: true` where the role actually has that capability.
- `missing_roles` / `privilege_warnings` text changed for the extensions-related entry (was: `"superuser or pg_extension_owner (for extension management)"` / referenced "pg_extension_owner"; now: `"permission to install extensions"` and generic install-permission wording). These fields are documented as non-stable display strings — no contract impact for consumers following that guidance.
- Cloud Providers list: added `aiven`, which was already a valid `cloud_provider` enum value but missing from this document.

#### Frontend Migration

- None required. No field added, removed, or retyped. If any frontend code was pattern-matching on the literal warning string mentioning `pg_extension_owner` (against the documented guidance not to), update it to check the `can_manage_extensions` boolean instead.

The frontend heartbeat (`POST /{id}/heartbeat`) is a separate mechanism for workspaces on plans without `limits.can_keep_alive`: it keeps the database awake only while the Calyphant tab is open, without requiring a plan that includes background keep-alive.

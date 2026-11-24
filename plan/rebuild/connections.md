# Connections

Adding a database, the connection's overview, its health and lifecycle, and its settings. Routes are placed in [routes.md](./routes.md); this file says how they behave together.

Sources: `src/docs/api/connections.md`, `CA-BUNDLES.md`, `teams.md` (workspace security policy), the event matrix in `notifications.md`.

## Pages

| Page                                  | What it is                                                                                                                                                                                                                                                                                    | Main routes                                                                                                                 |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `/w/[ws]/connections`                 | The workspace's connections as cards (as in [samples/workspace.html](./samples/workspace.html)), newest first, with a filter and "Needs attention". A card shows name, provider, host and database, status, lifecycle, TLS mode, and one blocker line when there is one.                      | `GET /connections`, `POST /connections/{id}/ping`                                                                           |
| `/w/[ws]/connections/new`             | The add-connection flow (below).                                                                                                                                                                                                                                                              | `POST /connections/test`, `POST /connections`                                                                               |
| `/w/[ws]/c/[connectionId]` (Overview) | Status and lifecycle, Postgres version, provider, privileges (read-only or not), TLS mode and CA pin, last connected, installed extensions. The monitoring summary and recent migrations and backups join when their pages exist (Phases 6 and 8). Actions: Wake up, Refresh, Retry baseline. | `GET /connections/{id}`, `POST .../refresh`, `POST .../ping`, `POST .../baseline/retry`                                     |
| `/w/[ws]/c/[connectionId]/settings`   | Name, keep-alive, TLS (switch to `verify-full`, pinned CA bundle), re-onboard baseline, delete.                                                                                                                                                                                               | `PATCH /connections/{id}`, `POST .../ssl-mode`, CA bundle routes, `POST .../baseline/reonboard`, `DELETE /connections/{id}` |

## Adding a connection

Sliced in [phase-3.md](./phase-3.md); the decisions there (D1 to D20) settle where this file disagreed with the contract.

1. **URL.** One field for the connection URL, never echoed into logs, the page address, page metadata or a query key. The schema accepts only `postgresql`, `postgresqls` and `postgresql+driver` schemes, so a pasted `postgres://` gets a field error with a button that rewrites only the scheme. Name (1 to 120) and default schema (pre-filled from the workspace default schema, else `public`).
2. **Test** (`POST /connections/test`, optional: Save also runs the full test and refuses with 422 without saving, so Test is a preview the user may skip). The result is bound to the URL and CA bundle it tested; editing either drops it, and a failed test keeps Save disabled until one changes. On success: provider badge, Postgres version and support warning, `effective_sslmode`, and the privilege report, with a warning when the role is read-only (the console will then allow reading but no writes). A sleeping database that woke (`was_sleeping`) says so. An `ssl_advisory` shows as a non-blocking banner.
3. **TLS answers.** Each comes from one route:

| Route                                                               | Answer                                                                       | What the console does                                                                                                                                                                                               |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /connections/test`                                            | `200`, `error_code: SSL_VERIFY_FULL_FAILED`                                  | Offer each of `available_fallbacks` (`require` last) as a fresh test with that `sslmode` in the URL. With `ca_bundle_upload_supported`, offer an owner "Add a CA bundle" (below); tell anyone else to ask the owner |
| `POST /connections`                                                 | `422 SSL_MODE_UNSPECIFIED`                                                   | Explain the risk, label `recommended_sslmode` from the body as recommended, let the user choose; resend with that `sslmode` in the URL and the same value in `acknowledged_sslmode`                                 |
| `POST /connections`                                                 | `422 SSL_MODE_INVALID_ACKNOWLEDGMENT`                                        | Report it; do not resend unchanged                                                                                                                                                                                  |
| `POST /connections`, `ssl-mode`                                     | `422 WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED`                              | The workspace requires `verify-full`; offer to switch the URL to it and link owners to the security settings. No bypass                                                                                             |
| `POST /connections`, `ssl-mode`, `DELETE ca-bundle`                 | `422 WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED`                            | The workspace requires a pinned CA on `verify-full`; send one with the new connection (owner), upload one before switching, or change the policy before removing                                                    |
| `POST /connections/test`, `POST /connections`, `POST .../ca-bundle` | `422 CA_BUNDLE_INVALID_PEM`, `CA_BUNDLE_REJECTED`, `413 CA_BUNDLE_TOO_LARGE` | Error on the file field (`CA_BUNDLE_REJECTED` with its message)                                                                                                                                                     |
| `POST /connections/test`, `POST /connections`                       | `422 CA_BUNDLE_REQUIRES_VERIFYING_SSLMODE`                                   | Never expected: a PEM is only sent with `verify-ca` or `verify-full`. Reported                                                                                                                                      |
| `POST /connections`                                                 | `422 CONNECTION_TEST_FAILED`                                                 | The test failed and nothing was saved; show the message as the reason                                                                                                                                               |
| `ssl-mode`                                                          | `422 SSL_MODE_SWITCH_REFUSED`, `500 CONNECTION_URL_IDENTITY_MISMATCH`        | Show the TLS reason and offer the weaker modes; report the `500`, never retry                                                                                                                                       |
| any route                                                           | a body with no known `code`                                                  | The common message; the console branches on `code` only (`ConnectionErrorResponse` is a closed enum)                                                                                                                |

**Adding a CA when verify-full fails** (owner). Pick a `.pem` or `.crt` (27 characters to 32 KiB), test again with `sslmode=verify-full` in the URL and the PEM as `ca_bundle_pem`, then Save sends the same URL and PEM; the CA is pinned in the same transaction that creates the connection. Nothing is saved first. The test also trusts the workspace CA bundle, so a pass means the saved connection passes. The PEM never enters the page address, a query key or a log.

4. **Save** (`POST /connections`). A `409 CONNECTION_CONFLICT` is a name, slug or endpoint clash; `403 ENTITLEMENT_EXCEEDED` (keep-alive on a plan without it) opens the plan prompt. On 201 the answer seeds the connection's cache and the user lands on the new connection's overview.
5. **Baseline.** A new connection starts in `baseline_required` while the backend reads its schema. The overview shows progress and turns `ready` when `connection_lifecycle_changed` for this connection arrives on the workspace socket and the connection is refetched. A slow fallback check covers a missed event (every 30 seconds, stopping after two minutes, then "We'll notify you"); it runs only while no attempt has failed. Until `ready`, schema changes and migrations are disabled with that reason.

## Status and lifecycle

| Field                                  | Values                                             | Shown as                                                                                                                                       |
| -------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`                               | `active`, `sleeping`, `unreachable`, `degraded`    | Badge on every connection page; `sleeping` and `unreachable` show "Wake up" (`ping`, any member, not a guest)                                  |
| `lifecycle_state`                      | `baseline_required`, `ready`                       | Banner while `baseline_required`; Retry (owner and admin) when `baseline_state.retry_available`, with `last_error_code` and `last_error` shown |
| `capabilities.privileges.is_read_only` | true or false (absent reads as true)               | "Read-only role" badge; every write control in Tables, Schema and Migrations is disabled with this reason                                      |
| `ca_bundle_fingerprint`                | set or null                                        | "CA pinned" with the fingerprint                                                                                                               |
| TLS mode                               | `ssl_mode` (`disable` to `verify-full`, or `null`) | The stored URL's mode; `null` is Unknown, never "off"                                                                                          |

Unknown values render as "Unknown" with no actions (A6). The trust line follows the API doc's four cases; the workspace fingerprint comes from the owner-only security policy, so only the owner sees that layer.

## Keep-alive

- **Heartbeat**: while a connection page is open and the tab is visible, `POST .../heartbeat` every 4 minutes, silently; stopped when the tab is hidden or the page closes. Guests send it too (the API allows it).
- **Keep-alive setting** (`keep_alive_enabled`, `keep_alive_interval_seconds` 60 to 3600) needs the workspace plan's `limits.can_keep_alive`; otherwise `403 ENTITLEMENT_EXCEEDED`. The switch is disabled with the plan name when it is `false`, and any `ENTITLEMENT_EXCEEDED` opens the plan prompt. A workspace that downgrades keeps its flags but is not pinged, so the setting reads "Paused on this plan".

## Settings actions

- **Rename and default schema** (editor): `PATCH` with only the changed fields; `default_schema` cannot be cleared.
- **Switch TLS mode** (`POST .../ssl-mode`, editor) to `verify-full`, `verify-ca` or `require`: re-tests and keeps host, port, database and user, so history stays attached to the same database. Only modes other than `ssl_mode` are offered (all three when it is `null`). A failure shows the reason and the policy codes above. `POST /connections/test` is not used here.
- **CA bundle** (owner): upload (`.pem` or `.crt` read as text, 27 characters to 32 KiB) replaces, remove falls back to the system and provider trust; both confirm.
- **Re-onboard baseline** (owner and admin): destroys migration history and starts a new baseline. Typed reason (8 to 2000 characters, not blank) and a destructive confirm. A `409` refetches the connection and shows `baseline_state.last_error`; its body is not declared in `openapi.json`, so it is not parsed.
- **Delete** (owner and admin): typed confirmation with the connection name; credentials are wiped; on 204 or 404 go back to the connections list. No socket event announces a delete; another tab's next read answers 404 and goes to the list with a notice.

## Realtime

- `connection_capabilities_changed`: refetch the connection (privileges, version, TLS).
- `connection_lifecycle_changed` (`status`, `lifecycle_state`): refetch the connection, the connection list and the board summary, debounced. The layout, banners, overview and settings read the connection from one query, so the refetch reaches all of them.
- Toasts `db_connection_success` and `db_connection_failed`; notifications for baseline events refresh the overview.

## Backend answers

- **Baseline progress**: `connection_lifecycle_changed` shipped; the check in step 5 is only a fallback.
- **Test before save**: `POST /connections` runs the test itself and returns 422 without saving when it fails, so Test is an optional preview.

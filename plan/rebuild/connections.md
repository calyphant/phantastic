# Connections

Adding a database, the connection's overview, its health and lifecycle, and its settings. Routes are placed in [routes.md](./routes.md); this file says how they behave together.

Sources: `src/docs/api/connections.md`, `CA-BUNDLES.md`, `teams.md` (workspace security policy), the event matrix in `notifications.md`.

## Pages

| Page                           | What it is                                                                                                                                                                                                                                                               | Main routes                                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `/w/[ws]/connections`          | The workspace's connections as cards (as in [samples/workspace.html](./samples/workspace.html)), newest first, with a filter and "Needs attention". A card shows name, provider, host and database, status, lifecycle, TLS mode, and one blocker line when there is one. | `GET /connections`, `POST /connections/{id}/ping`                                                                           |
| `/w/[ws]/connections/new`      | The add-connection flow (below).                                                                                                                                                                                                                                         | `POST /connections/test`, `POST /connections`                                                                               |
| `/c/[connectionId]` (Overview) | Status and lifecycle, Postgres version, provider, privileges (read-only or not), TLS mode and CA pin, last connected, installed extensions, a monitoring summary, and recent migrations and backups. Actions: Wake up, Refresh, Retry baseline.                          | `GET /connections/{id}`, `POST .../refresh`, `POST .../ping`, `POST .../baseline/retry`                                     |
| `/c/[connectionId]/settings`   | Name, keep-alive, TLS (switch to `verify-full`, pinned CA bundle), re-onboard baseline, delete.                                                                                                                                                                          | `PATCH /connections/{id}`, `POST .../ssl-mode`, CA bundle routes, `POST .../baseline/reonboard`, `DELETE /connections/{id}` |

## Adding a connection

1. **URL.** One field for the connection URL, never echoed into logs or the page address. Name and default schema (pre-filled from the workspace default schema, else `public`).
2. **Test** (`POST /connections/test`, optional: Save also runs the full test and refuses with 422 without saving, so Test is a preview the user may skip). On success: provider badge, Postgres version, effective `sslmode`, and the privilege report, with a warning when the role is read-only (the console will then allow reading but no writes). A sleeping database that woke (`was_sleeping`) says so.
3. **TLS answers**, from the test's `error_code`:

| Answer                                                                                     | What the console does                                                                                            |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `SSL_MODE_UNSPECIFIED`                                                                     | Explain the risk, show the recommended `sslmode`, and let the user choose; the save sends `acknowledged_sslmode` |
| `SSL_VERIFY_FULL_FAILED` with `ca_bundle_upload_supported`                                 | Offer "Upload CA bundle" (`.pem`/`.crt` read as text) or one of `available_fallbacks`                            |
| `WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED`, `WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED` | The workspace requires it; explain and link owners to the security settings                                      |
| `CA_BUNDLE_INVALID_PEM`, `CA_BUNDLE_TOO_LARGE`                                             | Error on the file field                                                                                          |

4. **Save** (`POST /connections`). A 409 is a name clash; a plan limit refusal links to the plans page. On 201 the user lands on the new connection's overview.
5. **Baseline.** A new connection starts in `baseline_required` while the backend reads its schema. The overview shows progress and turns `ready` when `connection_baseline_ready` arrives (notification and socket refresh), and `connection_lifecycle_changed` on the workspace socket refetches the connection. A slow fallback check covers a missed event (every 30 seconds, stopping after about two minutes, then "We'll notify you"). Until `ready`, schema changes and migrations are disabled with that reason.

## Status and lifecycle

| Field                                  | Values                                          | Shown as                                                                                                    |
| -------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `status`                               | `active`, `sleeping`, `unreachable`, `degraded` | Badge on every connection page; `sleeping` and `unreachable` show "Wake up" (`ping`)                        |
| `lifecycle_state`                      | `baseline_required`, `ready`                    | Banner while `baseline_required`, with Retry (owner and admin) when `baseline_state.last_error_code` is set |
| `capabilities.privileges.is_read_only` | true or false                                   | "Read-only role" badge; every write control in Tables, Schema and Migrations is disabled with this reason   |
| `ca_bundle_fingerprint`                | set or null                                     | "CA pinned" with the fingerprint                                                                            |

Unknown values render as "Unknown" with no actions (A6).

## Keep-alive

- **Heartbeat**: while a connection page is open and the tab is visible, `POST .../heartbeat` every 4 minutes, silently; stopped when the tab is hidden or the page closes.
- **Keep-alive setting** (`keep_alive_enabled`, `keep_alive_interval_seconds`) is a paid feature; plans without it show the switch disabled with the plan name.

## Settings actions

- **Switch to `verify-full`** (`POST .../ssl-mode`) re-tests and keeps host, port, database and user, so history stays attached to the same database. A failure offers the same fallbacks as the add flow.
- **CA bundle** (owner): upload replaces, remove falls back to the system trust store; both confirm.
- **Re-onboard baseline** (owner and admin): destroys migration history and starts a new baseline. Typed reason (8 or more characters) and a destructive confirm.
- **Delete** (owner and admin): typed confirmation with the connection name; credentials are wiped; on 204 go back to the connections list.

## Realtime

- `connection_capabilities_changed`: refetch the connection (privileges, version, TLS).
- `connection_lifecycle_changed` (`status`, `lifecycle_state`): refetch the connection, the connection list and the board summary, debounced.
- Toasts `db_connection_success` and `db_connection_failed`; notifications for baseline events refresh the overview.

## Backend answers

- **Baseline progress**: `connection_lifecycle_changed` shipped; the check in step 5 is only a fallback.
- **Test before save**: `POST /connections` runs the test itself and returns 422 without saving when it fails, so Test is an optional preview.

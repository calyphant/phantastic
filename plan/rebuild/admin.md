# Staff admin

The operator console for Calyphant staff: users, workspaces, connections, migrations, billing, flags, settings, diagnostics and the platform audit log. Routes are placed in [routes.md](./routes.md); this file says how they behave together.

Sources: `src/docs/api/admin.md`, the rollout-control section of `billing.md`.

## Access

- Every admin route needs `is_superadmin`. Impersonation tokens are issued with `is_superadmin: false`, so admin routes refuse them.
- `/admin` is a separate area with its own layout, outside any workspace. `GET /users/me` returns `is_superadmin` (false on an impersonated account); the shell uses it only to show the Admin link. Every `/admin` route enforces it on the server, and `+layout.server.ts` returns 404 when it is false, so the area's existence is not revealed.
- Every destructive action is a confirm dialog naming the target, with a typed confirmation for anything irreversible (permanent user delete, workspace force-delete, refunds, bulk ban).
- Every action is recorded in the platform audit log by the backend; the console shows the reason field where a route takes one.

## Pages

| Page                                | What it is                                                                                                                                                                | Main routes                                                                                              |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `/admin`                            | Dashboard: platform stats and the diagnostics summary with "Re-run" per check.                                                                                            | `GET /admin/stats`, `GET /admin/diagnostics`, `GET /admin/diagnostics/{check_id}`                        |
| `/admin/users`                      | Search and filter all users; bulk ban; temporary (demo) users tab with create and delete.                                                                                 | `GET /admin/users`, `POST /admin/users/bulk/ban`, temp-user routes                                       |
| `/admin/users/[userId]`             | Profile and state; actions: ban or unban, force-verify, impersonate, export data, delete permanently; API keys with revoke; rate-limit overrides; feature flag overrides. | user routes, `.../api-keys`, `.../rate-limits`, `POST /admin/flags`, `DELETE /admin/flags/{flag}/{user}` |
| `/admin/workspaces/[workspaceId]`   | Workspace detail, subscription with "Cancel now", AI credit balance with grant and deduct, transfer ownership, export data, force-delete.                                 | workspace routes                                                                                         |
| `/admin/connections/[connectionId]` | Connection detail; "Release migration lock"; delete.                                                                                                                      | connection routes                                                                                        |
| `/admin/migrations/[migrationId]`   | Migration record; "Mark rolled back" (only for informational records without `down_sql`) and force-apply, each with a reason.                                             | migration routes                                                                                         |
| `/admin/billing`                    | Platform invoices and payments with detail panels; refund (typed confirmation, amount); rollout controls with their audit.                                                | invoice, payment and refund routes, `/billing/rollout-controls/*`                                        |
| `/admin/flags`                      | System-wide feature flags: list, read, set.                                                                                                                               | `POST /admin/system-flags/list`, `GET`/`POST /admin/system-flags/*`                                      |
| `/admin/settings`                   | System settings by key: read and set.                                                                                                                                     | `GET`/`POST /admin/system-settings/{key}`                                                                |
| `/admin/audit`                      | Platform audit log with filters.                                                                                                                                          | `GET /admin/audit`                                                                                       |
| `/admin/extensions`                 | "Recalculate extension catalogue".                                                                                                                                        | `POST /admin/extensions/recalculate`                                                                     |

## Impersonation

- "Impersonate" returns a token valid for 15 minutes, carrying `impersonated_by`. Superadmins cannot be impersonated (400).
- The console keeps it like any other token: a server route stores it in its own httpOnly cookie, separate from the staff member's session, and never hands it to the browser.
- While it is active, every page shows a fixed banner: "Viewing as {user}, ends in mm:ss", with "Stop". Stopping, or expiry, clears the impersonation cookie and returns to the user's admin page with the staff session intact.
- The impersonation token is account-scoped with no refresh token, and workspace tokens only come from a refresh, so staff can see the user's account pages but not their workspace pages. The banner says so.

## Backend answers

- **Who is staff**: `is_superadmin` on `GET /users/me`, a display hint; the backend enforces it on every admin route.
- **Impersonation**: account pages only, until the route takes a `workspace_id`.
- **Finding things**: only `GET /admin/users` searches. Workspaces, connections and migrations are reached from a user's detail page or by pasting an id into a "Go to id" field on the dashboard. List and search routes are a request for the backend.

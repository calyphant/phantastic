# Staff admin

The operator console for Calyphant staff, organised by the jobs staff do: find a person or a tenant, help them, handle money, and keep the platform healthy. Routes are placed in [routes.md](./routes.md); this file says how they behave together. The support desk (access requests, the support session, account recovery) is described in [support.md](./support.md).

Sources: `src/docs/api/admin.md`, `src/docs/api/support.md`, the rollout-control section of `billing.md`.

## Access

- Every admin route needs `is_superadmin`. Impersonation tokens are issued with `is_superadmin: false`, so admin routes refuse them.
- `/admin` is a separate area with its own layout, outside any workspace. `GET /users/me` returns `is_superadmin` (false on an impersonated account); the shell uses it only to show the Admin link. Every `/admin` route enforces it on the server, and `+layout.server.ts` returns 404 when it is false, so the area's existence is not revealed.
- Every destructive action is a confirm dialog naming the target, with a typed confirmation for anything irreversible (permanent user delete, workspace force-delete, refunds, bulk ban, ownership changes).
- Every action is recorded in the platform audit log by the backend; the console shows the reason field where a route takes one. Reading a workspace's detail is audited too (`admin.workspace_viewed`), because it carries the owner's email.

## Structure

```
/admin                                   Overview
├── people
│   └── users
│       ├── temporary
│       └── [userId]
│           ├── workspaces
│           ├── api-keys
│           ├── limits
│           ├── recovery
│           └── export
├── tenants
│   ├── workspaces
│   │   └── [workspaceId]
│   │       ├── billing
│   │       ├── connections
│   │       ├── migrations
│   │       ├── support
│   │       └── export
│   ├── connections
│   │   └── [connectionId]
│   │       └── migrations
│   └── migrations
│       └── [migrationId]
├── support                              see support.md
│   ├── access
│   │   ├── new
│   │   └── [grantId]
│   ├── session
│   │   ├── connections
│   │   ├── migrations
│   │   └── backups
│   └── recovery
│       └── [caseId]
│           ├── actions
│           └── email-changes
├── billing
│   ├── invoices
│   │   └── [invoiceId]
│   ├── payments
│   │   └── [paymentId]
│   └── rollout
│       └── [key]
├── platform
│   ├── health
│   │   └── [checkId]
│   ├── flags
│   ├── settings
│   └── extensions
└── audit
```

**Sidebar**: Overview, then five groups (People, Tenants, Support, Billing, Platform), then Audit. Group folders with no page of their own (`people`, `tenants`, `billing`, `platform`, `support`) redirect to their first child.

**Detail pages** have a header (name, id with copy, state badges, the main actions) and tabs that are real URLs, so a tab can be pasted into a ticket. Every id shown anywhere links to its detail page: user to workspace to connection to migration and back.

**Support session** has its own layout: entering it swaps the sidebar, the same pattern as entering a connection, so staff always know they are inside a customer's workspace under a time limit.

## Overview (`/admin`)

A work queue first, numbers second.

| Card                              | Source                                                          | Action                              |
| --------------------------------- | --------------------------------------------------------------- | ----------------------------------- |
| Recovery approvals waiting for me | `GET /support/account-recovery/cases?awaiting_my_approval=true` | Opens the case                      |
| Open recovery cases               | `GET /support/account-recovery/cases?status=open`               | Opens the recovery queue            |
| My live support session           | the support cookie and `GET /support/session`                   | Back to the session, with time left |
| Workspaces without an owner       | `GET /admin/workspaces?needs_owner=true`                        | Opens the filtered finder           |
| Failing health checks             | `GET /admin/diagnostics`                                        | Opens the check                     |
| Platform numbers                  | `GET /admin/stats`                                              | None                                |

A **Go to id** field takes a pasted UUID and tries user, workspace, connection, migration, invoice and payment in turn, opening the first that exists.

## People

**Users** (`/admin/people/users`): search and filters from `GET /admin/users`, 50 per page. Selection enables **Bulk ban** (reason, typed count). **Temporary** is a tab (`/admin/people/users/temporary`): demo users with create and delete.

**User** (`/admin/people/users/[userId]`): header with name, email, verified, active, superadmin badges. Actions:

- **Ban** or **Unban** (reason), **Force verify**.
- **Impersonate**: hidden for superadmins (the backend refuses them with 400); see Impersonation below.
- **Start recovery**: opens a recovery case (see [support.md](./support.md)); hidden for superadmins and for the staff member's own account.
- **Delete permanently**: typed email confirmation. A `400` because the user is the only owner of an active workspace lists those workspaces with links, so staff can transfer ownership first.

Tabs:

| Tab        | Shows                                                                       | Routes                                                                      |
| ---------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Overview   | Profile, state, preferences summary                                         | `GET /admin/users/{id}`                                                     |
| Workspaces | `workspace_memberships` with role; each links to the tenant                 | same read                                                                   |
| API keys   | Keys with revoke                                                            | `GET`, `DELETE .../api-keys`                                                |
| Limits     | Rate-limit overrides (add, remove) and feature-flag overrides (set, remove) | `.../rate-limits`, `POST /admin/flags`, `DELETE /admin/flags/{flag}/{user}` |
| Recovery   | This user's recovery cases                                                  | `GET /support/account-recovery/cases?user_id=`                              |
| Export     | Download the user's data export                                             | `GET /admin/users/{id}/export`                                              |

## Tenants

**Finders** (`/admin/tenants/workspaces`, `/connections`, `/migrations`): search (a substring match meant for lookups, not polling), filters (active; workspace; connection; applied; **Needs an owner** for workspaces), 50 per page with `total`. Connection and migration rows carry no URLs or SQL.

**Workspace** (`/admin/tenants/workspaces/[workspaceId]`), from `GET /admin/workspaces/{id}`:

- **Header**: name, id, tier, active, and the **owner** (name, email, link to the user). `owner_status` drives a banner: `owner_inactive` ("The owner's account is off") or `no_owner` ("This workspace has no owner"), each with **Restore owner**. Members show as `member_count` of `member_limit`, flagged at or above the limit.
- **Transfer ownership** and **Restore owner** both use `POST /admin/workspaces/{id}/transfer`: pick a member (an active member is required, else `400`), typed confirmation. The answer shows `previous_owner` and, when `restored` is true, says the workspace had no owner and the member was promoted.
- **Change subdomain**: required reason; the dialog says the old label stops working at once.
- **Force delete**: typed workspace name.

| Tab         | Shows                                                                                                                                                                      | Routes                                       |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Overview    | Owner, members, tier, created                                                                                                                                              | `GET /admin/workspaces/{id}`                 |
| Billing     | Subscription with **Cancel now**; AI credit balance with **Grant** and **Deduct** (the answer's `workspace` name and owner are shown to confirm the right one was changed) | `.../subscription`, `.../ai-credits*`        |
| Connections | The connection finder filtered to this workspace                                                                                                                           | `GET /admin/connections?workspace_id=`       |
| Migrations  | The migration finder filtered to this workspace                                                                                                                            | `GET /admin/migrations?workspace_id=`        |
| Support     | **Request support access** (opens `/admin/support/access/new` with the workspace filled in) and my past requests for it                                                    | `GET /support/access-requests?workspace_id=` |
| Export      | Download the workspace export                                                                                                                                              | `GET /admin/workspaces/{id}/export`          |

**Connection** (`/admin/tenants/connections/[connectionId]`): provider, status, lifecycle, workspace link. **Release migration lock** (`unlock`, reason) and **Delete** (typed name). A **Migrations** tab lists the finder filtered to this connection.

**Migration** (`/admin/tenants/migrations/[migrationId]`): the record with workspace and connection links; **Mark rolled back** (only for informational records without `down_sql`) and **Force apply**, each with a reason.

## Billing

| Page                                  | What it is                                                   | Routes                                      |
| ------------------------------------- | ------------------------------------------------------------ | ------------------------------------------- |
| `/admin/billing/invoices`             | Platform invoices with filters                               | `GET /admin/invoices`                       |
| `/admin/billing/invoices/[invoiceId]` | One invoice with its workspace link                          | `GET /admin/invoices/{id}`                  |
| `/admin/billing/payments`             | Payments with filters                                        | `GET /admin/payments`                       |
| `/admin/billing/payments/[paymentId]` | One payment; **Refund** (amount, reason, typed confirmation) | `GET /admin/payments/{id}`, `.../refund`    |
| `/admin/billing/rollout`              | Rollout controls; **New control**                            | `GET`, `POST /billing/rollout-controls`     |
| `/admin/billing/rollout/[key]`        | One control: edit, and its audit trail                       | `GET`, `PATCH .../{key}`, `.../{key}/audit` |

## Platform

| Page                               | What it is                                                                  | Routes                                     |
| ---------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------ |
| `/admin/platform/health`           | Every diagnostic check with its state                                       | `GET /admin/diagnostics`                   |
| `/admin/platform/health/[checkId]` | One check's detail and **Re-run**                                           | `GET /admin/diagnostics/{check_id}`        |
| `/admin/platform/flags`            | System flags: list, read, set. User overrides live on the user's Limits tab | `/admin/system-flags*`                     |
| `/admin/platform/settings`         | System settings by key: read and set                                        | `GET`, `POST /admin/system-settings/{key}` |
| `/admin/platform/extensions`       | **Recalculate extension catalogue**                                         | `POST /admin/extensions/recalculate`       |

## Audit (`/admin/audit`)

The platform audit log with filters for actor, action, target and time. Targets link to their detail page.

## Impersonation

- "Impersonate" returns a token valid for 15 minutes, carrying `impersonated_by`. Superadmins cannot be impersonated (400).
- The session is read-only: every `POST`, `PUT`, `PATCH` and `DELETE` returns `403 IMPERSONATION_READ_ONLY`, and every request is logged. While it is active the console hides every write control, as for a viewer, and the banner says "read-only".
- The console keeps it like any other token: a server route stores it in its own httpOnly cookie, separate from the staff member's session, and never hands it to the browser.
- While it is active, every page shows a fixed banner: "Viewing as {user}, read-only, ends in mm:ss", with "Stop". Stopping, or expiry, clears the impersonation cookie and returns to the user's admin page with the staff session intact.
- Impersonation is account-scoped by design: the token has no refresh token, and workspace tokens only come from a refresh, so staff see the user's account pages and never their workspaces. Entering a customer's workspace without the members' permission would be a privacy breach and a path an attacker could abuse, so the console offers no way around it. Helping a workspace goes through an owner-approved support session; fixing an account goes through account recovery.

## Backend answers

- **Who is staff**: `is_superadmin` on `GET /users/me`, a display hint; the backend enforces it on every admin route.
- **Impersonation**: account pages only and read-only, by design. Workspace impersonation was declined for privacy and security.
- **Finding things**: users, workspaces, connections and migrations each have a finder; `needs_owner` lists ownerless workspaces.
- **Workspace owner**: `owner`, `owner_status`, `member_count` and `member_limit` on the workspace detail (fbbcd47); transfer doubles as the owner repair. Deleting the only owner of an active workspace is refused.
- **Connection detail**: returns `cloud_provider`, `status` and `lifecycle_state`.

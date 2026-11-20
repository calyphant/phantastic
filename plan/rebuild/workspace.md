# Workspace: picker, board, members, share links, settings and audit

Everything that belongs to a workspace rather than to one connection. Routes are placed in [routes.md](./routes.md); this file says how they behave together.

Sources: `src/docs/api/teams.md`, `audit.md`, `connections.md` (the connection list), `CA-BUNDLES.md`, `sse-pubsub-websocket.md`.

## Entering a workspace

- `/workspaces` lists `GET /teams/workspaces` (account token): name, plan (`billing_tier`), role, subdomain. "New workspace" checks `GET /billing/workspace-slots` first; with no slot left it offers to buy one (see [billing.md](./billing.md)), otherwise it creates with `POST /teams/workspaces`.
- Opening a workspace calls `/api/session/refresh` with the `workspace_id`, which stores the workspace token, then navigates to `/w/[workspaceId]`. A 403 means the user is no longer a member: the list is refetched and the workspace disappears.
- The **workspace switcher** in the shell uses the same list and the same entry path.
- On entry, one socket is opened for the workspace (`/api/ws/[workspaceId]`). It closes on leaving the workspace and follows the close-code rules in `sse-pubsub-websocket.md`. The kill events `workspace_deleted`, `member_left` (for this user) and `share_link_revoked` end the workspace session and return to `/workspaces` with a notice.

## Board (`/w/[workspaceId]`)

The workspace home, built only from reads the user's role allows:

| Card                                                                     | Source                                                                                               | Shown to                                |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Connections needing attention (unreachable, degraded, baseline required) | `GET /connections/summary`                                                                           | members (not share-link guests)         |
| Pending approvals across connections                                     | `GET /connections/summary`                                                                           | members (not share-link guests)         |
| Failed backups in the last 7 days                                        | `GET /connections/summary`                                                                           | members (not share-link guests)         |
| Plan usage: connections, members, storage, AI credits                    | `GET /billing/limits/{id}`, `GET /backups/storage/summary`, `GET /billing/workspace/{id}/ai-credits` | everyone; AI credits to owner and admin |
| Members and pending invites                                              | `GET /teams/workspaces/{id}/members`, `GET .../invites`                                              | everyone; invites to admin and owner    |
| Recent activity                                                          | `GET /audit`                                                                                         | owner and admin                         |

Cards load independently; one failing shows its own error and leaves the rest working. Every card links to its full page.

The three summary cards come from one call. Each shows the exact `count` and up to 20 items, with "and N more" when `count` is larger; a failed read is an error, never zeros. It is refetched, debounced, on `migration_*`, `backup_progress` and `connection_lifecycle_changed` socket events. Share-link guests get 403, so the board hides these cards for them.

## Members (`/w/[workspaceId]/members`)

- Roster from `GET .../members`: avatar, name, role, joined, and email for owners and admins. `email: null` means not visible to this viewer, so the column is hidden for editors and viewers rather than shown empty.
- **Invite** (admin and owner): email and role; roles equal to or above the actor's own are hidden. A 201 means the invite exists even if the email is delayed.
- **Pending invites** (admin and owner): a tab beside the roster from `GET .../invites` (up to 200, newest first) with email, role, status (`pending` or `expired`), sent and expiry. Row actions offer only roles below the viewer's: **Resend** (rotates the link and restarts the 7 days; the old link stops working; 429 waits for `Retry-After`) and **Revoke** (confirm; a `204` or a `404` both remove the row). Expired rows offer Resend only.
- **Change role**: a role menu per row, offering only roles below the actor's. A 403 means the actor's own role changed; the roster and the session's role are refetched.
- **Remove member**: confirm dialog.
- **Transfer ownership** (owner): pick a member, typed confirmation stating the owner becomes admin. Afterwards the workspace token is refreshed, since the role changed.
- **Leave workspace** (anyone but the owner): confirm dialog; afterwards the session for that workspace is cleared and the user goes to `/workspaces`.

**Invite links** land on `/invite/[token]`. Signed in with an account session: "Join {workspace}" calls `POST /teams/invites/{token}/accept`, then enters the workspace. Not signed in: sign in or register first, then come back to the same page.

## Share links (`/w/[workspaceId]/share-links`)

- Admin and owner only. List, create, copy, revoke. Tokens and `share_url` are bearer secrets: shown masked with a copy button, never logged.
- Revoking ends every guest session made from that link.
- **Guests** open `/share/[token]`, which redeems through `/api/session/share` (guest session in an httpOnly cookie, resumed on return) and enters the workspace in read-only mode: the same shell, with every write control hidden by the access module, as decided. A 404 on redeem is final ("This link is no longer valid").

## Settings (`/w/[workspaceId]/settings/*`)

| Page             | Who edits                            | Routes                                                                                                                                         |
| ---------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `general`        | admin and owner (name); owner (rest) | Name (`PATCH /teams/workspaces/{id}`), subdomain (set once, below), default schema (`GET`/`PATCH .../default-schema`), leave, delete workspace |
| `security`       | owner                                | Require `verify-full` on every connection, require a pinned CA bundle, the workspace CA bundle (upload `.pem`, show fingerprint, remove)       |
| `api-keys`       | the key's owner                      | Create a key for this workspace (secret shown once), list and revoke this workspace's keys                                                     |
| `environments`   | admin                                | Promotion environments (see [migrations.md](./migrations.md))                                                                                  |
| `backup-storage` | admin                                | Bring-your-own S3 storage and its limit                                                                                                        |
| `support-access` | owner and admin                      | Support requests and sessions with Revoke (see [support.md](./support.md))                                                                     |
| `billing`        | owner and admin                      | See [billing.md](./billing.md)                                                                                                                 |

- **Rename**: 1 to 120 characters, trimmed. The answer's `changed: false` means nothing changed. The subdomain does not follow the name, and the form says so. Other tabs refetch the workspace on `workspace_updated`.
- **Subdomain**: Team tier and above, owner only, and only while the workspace has none (`PATCH .../subdomain`, `null` to allocate from the name; reserved labels return 422). Once set, it is shown read-only with "Contact support to change it"; a `403 SUBDOMAIN_LOCKED` shows the same. The current target comes from `GET .../resolve`.
- **Security policy** toggles affect future writes only. Turning one on shows which existing connections do not meet it (from the connection list), since they keep working until changed.
- **Delete workspace**: typed confirmation with the workspace name; on 204 the workspace leaves every list at once and the user goes to `/workspaces`.

## Audit (`/w/[workspaceId]/audit`)

- Owner and admin. `GET /audit` with filters for action, resource type, actor and "since"; 100 per page, up to 200.
- Rows show actor (resolved to a member name when possible), action, resource with a link when the console has a page for it, time, and an expandable `meta` and `diff`.
- Share-link guests are refused by the backend and never see the link.
- Entries made by Calyphant support (`support.*`) show the actor "Calyphant support" and the ticket, with a filter for them.

## Roles

| Action                                                                                             | Minimum role                             |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| See the workspace, board, members, default schema                                                  | viewer (and share-link guests for reads) |
| Invite, manage pending invites, change roles below own, remove members, share links, audit, rename | admin                                    |
| Subdomain (once), default schema, security policy, CA bundle, transfer ownership, delete workspace | owner                                    |

## Backend answers

The four gaps shipped: `GET /connections/summary` for the board, `email` and `avatar_url` on members, pending invites with resend and revoke, and rename with `workspace_updated`. Slugs (`GET /teams/workspaces/by-slug/{slug}`) and subdomain lookup (`by-subdomain/{label}`) also exist; URLs stay on ids, as decided, so neither is used.

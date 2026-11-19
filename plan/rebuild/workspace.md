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
| Connections needing attention (unreachable, sleeping, baseline required) | `GET /connections`                                                                                   | everyone                                |
| Pending approvals across connections                                     | `GET /migrations/{id}/approval-requests?status=pending` per connection (open question 1)             | everyone                                |
| Recent backups and failures                                              | `GET /backups/{id}` per connection (open question 1)                                                 | everyone                                |
| Plan usage: connections, members, storage, AI credits                    | `GET /billing/limits/{id}`, `GET /backups/storage/summary`, `GET /billing/workspace/{id}/ai-credits` | everyone; AI credits to owner and admin |
| Members and pending invites                                              | `GET /teams/workspaces/{id}/members`                                                                 | everyone                                |
| Recent activity                                                          | `GET /audit`                                                                                         | owner and admin                         |

Cards load independently; one failing shows its own error and leaves the rest working. Every card links to its full page.

## Members (`/w/[workspaceId]/members`)

- Roster from `GET .../members`: name, role, joined. The member item has no email or avatar (open question 2).
- **Invite** (admin and owner): email and role; roles equal to or above the actor's own are hidden. A 201 means the invite exists even if the email is delayed. There is no route to list, resend or revoke pending invites (open question 3).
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

| Page             | Who edits       | Routes                                                                                                                                                                                                       |
| ---------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `general`        | owner           | Name (no route; open question 4), subdomain (`PATCH .../subdomain`, `null` for automatic; current target from `GET .../resolve`), default schema (`GET`/`PATCH .../default-schema`), leave, delete workspace |
| `security`       | owner           | Require `verify-full` on every connection, require a pinned CA bundle, the workspace CA bundle (upload `.pem`, show fingerprint, remove)                                                                     |
| `api-keys`       | the key's owner | Create a key for this workspace (secret shown once), list and revoke this workspace's keys                                                                                                                   |
| `environments`   | admin           | Promotion environments (see [migrations.md](./migrations.md))                                                                                                                                                |
| `backup-storage` | admin           | Bring-your-own S3 storage and its limit                                                                                                                                                                      |
| `billing`        | owner and admin | See [billing.md](./billing.md)                                                                                                                                                                               |

- **Security policy** toggles affect future writes only. Turning one on shows which existing connections do not meet it (from the connection list), since they keep working until changed.
- **Delete workspace**: typed confirmation with the workspace name; on 204 the workspace leaves every list at once and the user goes to `/workspaces`.

## Audit (`/w/[workspaceId]/audit`)

- Owner and admin. `GET /audit` with filters for action, resource type, actor and "since"; 100 per page, up to 200.
- Rows show actor (resolved to a member name when possible), action, resource with a link when the console has a page for it, time, and an expandable `meta` and `diff`.
- Share-link guests are refused by the backend and never see the link.

## Roles

| Action                                                                                      | Minimum role                             |
| ------------------------------------------------------------------------------------------- | ---------------------------------------- |
| See the workspace, board, members, default schema                                           | viewer (and share-link guests for reads) |
| Invite, change roles below own, remove members, share links, audit                          | admin                                    |
| Subdomain, default schema, security policy, CA bundle, transfer ownership, delete workspace | owner                                    |

## Open backend questions

1. **Workspace-wide summaries for the board.** Pending approvals and backup state are only readable per connection. A workspace with many connections would need one call per connection per card. Is there, or could there be, a workspace-level summary (pending approvals, failed backups, connections needing attention)?
2. **Member details.** `WorkspaceMemberItem` has `user_id`, `name`, `role` and `joined_at`, but no email or avatar. Can the roster include them, so admins can tell members apart and confirm who they are removing?
3. **Pending invites.** There is no route to list, resend or revoke invitations. Can those be added? Until then the console cannot show who has been invited, and a mistaken invite stays valid for 7 days.
4. **Renaming a workspace.** No route changes a workspace's name. Is renaming intended?

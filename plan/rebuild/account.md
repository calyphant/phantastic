# Account: sign-in, profile and notifications

Everything that belongs to the person rather than to a workspace: getting in, staying in, the profile, preferences, API keys and the notification inbox. Routes are placed in [routes.md](./routes.md); this file says how they behave together.

Sources: `src/docs/api/auth.md`, `users.md`, `notifications.md`, the `auth-session` skill, and the session layer already built (`src/lib/server/session.ts`, `/api/session/*`).

## Pages

| Page                           | Scope   | What it is                                                                                                                                                                                                                                                                                                                                                                                             | Main routes                                                                                                      |
| ------------------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `/login`                       | public  | Email and password. A 403 with `requires_verification` shows "Verify your email" and Resend on the page, with the address already typed; the address never goes into a URL. After login, go to `next` (a path on this site) or `/workspaces`; with no `next`, the last-used workspace (an httpOnly cookie holding its id, set on entry) when it is still in the list ([workspace.md](./workspace.md)). | `POST /auth/login` through `/api/session/login`                                                                  |
| `/register`                    | public  | Name, email, password (8 to 128 characters). Success always shows "Check your email", whatever the account state, because the API does not reveal it.                                                                                                                                                                                                                                                  | `POST /auth/register`                                                                                            |
| `/verify-email?token=`         | public  | Consumes the link on a click of "Verify my email" (never on arrival, so a mail scanner cannot spend it), creates the account and its first workspace, and signs in. The answer is a token for the new workspace, which the server exchanges for an account session. The first run follows. Without a token: "Check your email" with "Resend".                                                          | `POST /auth/verify-email`, `POST /auth/resend-verification`                                                      |
| `/forgot-password`             | public  | Email field; always the same "If an account exists, we sent a link" answer.                                                                                                                                                                                                                                                                                                                            | `POST /auth/forgot-password`                                                                                     |
| `/reset-password?token=`       | public  | New password twice. Success signs every session out, then shows sign-in.                                                                                                                                                                                                                                                                                                                               | `POST /auth/reset-password`                                                                                      |
| `/change-email/confirm?token=` | public  | Consumes the link sent to the new address on a click (never on arrival); every session ends, so it shows the result and a link to sign in.                                                                                                                                                                                                                                                             | `POST /auth/change-email/confirm`                                                                                |
| `/welcome`                     | account | First run: the name step (with the avatar picker beside it), then the connect-a-database step, then Done (see First run).                                                                                                                                                                                                                                                                              | `GET /users/me/onboarding`, `POST /users/me/onboarding/complete`, `PATCH /users/me`, `GET /users/avatar-options` |
| `/workspaces`                  | account | Workspace picker and "New workspace" (see [workspace.md](./workspace.md)).                                                                                                                                                                                                                                                                                                                             | `GET /teams/workspaces`                                                                                          |
| `/notifications`               | account | Full inbox: All, Unread, Pinned, Archive tabs; filter by workspace and kind; paging from `X-Total-Count` and `X-Has-More`.                                                                                                                                                                                                                                                                             | `/notifications/*`                                                                                               |
| `/account/profile`             | account | Display name; avatar from the platform set or an uploaded image (JPEG, PNG, WebP); remove custom avatar.                                                                                                                                                                                                                                                                                               | `GET`/`PATCH /users/me`, avatar routes                                                                           |
| `/account/security`            | account | Change password (returns fresh tokens), change email (sends a link to the new address), sign out everywhere, delete account.                                                                                                                                                                                                                                                                           | `change-password`, `change-email/request`, `logout/all`, `DELETE /users/me`                                      |
| `/account/preferences`         | account | Theme, default schema, default query row limit, auto-save drafts, row counts, and the notification switches.                                                                                                                                                                                                                                                                                           | `GET`/`PATCH /users/me/preferences`                                                                              |
| `/account/api-keys`            | account | Every active key across workspaces, with the workspace each belongs to; revoke. Keys are always workspace-scoped: creating one with an account token is refused (400), so creation lives in workspace settings.                                                                                                                                                                                        | `GET /users/me/api-keys`, `DELETE /users/me/api-keys/{key_id}`                                                   |
| `/account/billing`             | account | Personal billing (see [billing.md](./billing.md)).                                                                                                                                                                                                                                                                                                                                                     |                                                                                                                  |

## Session rules

These are already implemented in the session layer and listed here so every page follows them.

- **Tokens never reach the browser.** Login, refresh, workspace entry, share links and logout go through `/api/session/*`; every other call goes through the `/api/v1` proxy, which attaches the token from an httpOnly cookie.
- **Account and workspace scope are separate.** Account pages use the account token; workspace pages use the workspace token from `POST /auth/refresh` with `workspace_id`. Mixing them returns 403.
- **401 recovery by detail string**:

| `detail`                                                     | Recovery                                                               |
| ------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `Token has expired.`                                         | Refresh once (under the cross-tab lock), resend once                   |
| `Workspace token has been revoked.`                          | Refresh with the same `workspace_id` (a role or plan change caused it) |
| `Token has been revoked.`, `Refresh token has been revoked.` | Sign out locally and go to `/login` with the current page as `next`    |

- **Refresh tokens are single use.** Only one refresh runs at a time across tabs (Web Lock), because a replay revokes the whole session.
- **Sign out** sends the refresh token so it is revoked, then clears every `caly_` cookie.

## First run

- After login and after email verification, the console reads `GET /users/me/onboarding`. When `completed_at` is `null`, the user goes to `/welcome`; otherwise to the last workspace, else `/workspaces`.
- `/welcome` shows the step in `next_step`: `name` (saved with `PATCH /users/me`; the avatar is optional and already assigned at signup), then `connection` (opens the new connection form in a workspace the user belongs to, and returns here when it is saved). Nothing is stored for the steps; each one is re-read after its action.
- **Done** shows when `complete` is `true` and calls `POST /users/me/onboarding/complete`. A `409 ONBOARDING_INCOMPLETE` sends the user to `detail.next_step`. Repeating it is safe.
- **Later** leaves for the workspace without calling Done, so `/welcome` comes back at the next sign-in until Done is pressed.
- Share-link guests never see it (the routes refuse them with 403).

## Profile, security and preferences

- **Change password** needs the current password; the response's new tokens replace the session's, and every other device is signed out.
- **Change email** needs the current password and only sends a link; the email shown stays the old one until the link is used.
- **Delete account** is a typed confirmation dialog. It is refused with an API key or a share-link session, which the console never uses for it anyway. Afterwards the session is cleared and the user lands on `/login`.
- **Preferences** load once with the session and are applied at once: `theme` sets the document theme (`system` follows the OS), `default_schema` seeds schema dropdowns when the workspace has none, `query_limit` is read-only (set by the plan) and seeds new queries; the preferences page shows it but has no control for it. `PATCH` sends only changed keys; the backend rejects unknown keys, `null` and empty bodies.
- **Avatar upload** checks type and size before sending (JPEG, PNG or WebP, at most 5 MB, as `users.md` gives with `413` and `415`).

## API keys

- The secret is returned once. The create dialog shows it with a copy button and "I have saved this key", and never stores it.
- Revoke is a confirm dialog; revoked keys disappear from the list.

## Notifications

**Bell** (in the top bar on every signed-in page): unread count badge, a popover with the latest 10, "Mark all as read", "View all".

**Inbox rows**: icon and colour by `kind`, title, body, time, read state, pin. Clicking a row marks it read and follows `action_url` when present. Row actions: read or unread, pin or unpin, archive (with a 5-second undo toast that restores it). The Archive tab offers permanent delete per row and "Empty archive", both behind confirm dialogs.

**Kinds** come from the event matrix in `notifications.md`. An unknown `kind` gets a neutral icon and still renders.

**Keeping the badge current** (the route doc mentions polling; the console avoids timers):

- Read `GET /notifications/unread-count` on sign-in, on window focus, after every inbox action, and on reconnect.
- On toast events and on socket events that also create in-app notifications (migration, backup and billing events), refresh the count.
- New in-app notifications reach an open workspace page as `ui_toast` on the workspace socket, which also refreshes the count. Account-level notifications have no workspace and no live channel; they are picked up on the next focus.

**Toasts**: kinds marked Toast in the event matrix arrive on the workspace socket and are shown for a few seconds. They are not stored, so a toast missed while offline is not replayed; the in-app copy, when the kind has one, stays in the inbox.

**Preferences**: the notification switches on `/account/preferences` are the user's channel and category choices (`email`, `in_app`, and the six categories).

## Backend answers

- **API keys**: always workspace-scoped; an account token is refused with 400.
- **Live notifications**: `ui_toast` on the workspace socket for workspace notifications; account-level ones have no channel.
- **Onboarding**: shipped as derived steps; see First run above.

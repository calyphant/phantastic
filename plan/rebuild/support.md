# Support access and account recovery

How Calyphant staff help a workspace or an account without reading customer data, and how owners stay in control. Routes are placed in [routes.md](./routes.md); this file says how they behave together.

Sources: `src/docs/api/support.md`, the impersonation section of `src/docs/api/admin.md`.

## Three tools, three limits

| Tool             | For                                                | Who opens it                                   | What it can do                                                                                                 |
| ---------------- | -------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Impersonation    | Seeing a user's account pages                      | Staff, alone                                   | Read only (`403 IMPERSONATION_READ_ONLY` on every write); never a workspace                                    |
| Support session  | Unsticking a workspace (apply lease, import slots) | Staff ask, a workspace owner or admin approves | Counts, states and ids only; two fix actions; 60 minutes; revocable by the workspace                           |
| Account recovery | An owner who lost access to their account          | Staff, after verifying identity                | Revoke sessions, send a reset link, change the email (second staff approval, 60 minute hold, owner can cancel) |

The console never offers a path from one to another, and none of them reaches table rows, schema names, SQL or member emails.

## Support session (staff side, `/admin/support`)

```
/admin/support
├── access                 my requests
│   ├── new                file a request
│   └── [grantId]          the code step
├── session                own layout; the sidebar swaps
│   ├── connections
│   ├── migrations
│   └── backups
└── recovery               see Account recovery
    └── [caseId]
        ├── actions
        └── email-changes
```

`/admin/support` redirects to `access`.

All pages need `is_superadmin`, like the rest of `/admin`.

1. **Request** (`/admin/support/access/new`): workspace id (filled in when it comes from a tenant's Support tab), ticket (3 to 64 characters of letters, digits, `.`, `_`, `#`, `-`) and reason (10 to 1000), checked as typed. `POST /support/access-requests`.
   - `202`: go to the code step at `/admin/support/access/[grantId]`. A reload reads it back with `GET /support/access-requests/{grant_id}` (404 means missing or not yours). Show the ticket, a countdown to `code_expires_at`, and `notified`: who was emailed, by role and masked address, so staff can tell the contact which inbox to check.
   - **My requests**: `/admin/support/access` lists the caller's own requests (`GET /support/access-requests`, filter by workspace), newest first, with status, ticket, expiry and `attempts_remaining`. "Enter code" shows on `pending` entries whose code has not expired. This is also the way back when the URL is lost.
   - `409 NO_APPROVER`: the workspace has no owner or admin to approve; there is no override. `409 GRANT_ALREADY_ACTIVE`: a session is live already. `429`: five requests this hour for this workspace. `503 LIMITER_UNAVAILABLE`: try again shortly.
2. **Code**: an 8-digit field. The workspace contact reads the code out; the console never shows or logs it. `POST /support/access-requests/{grant_id}/verify` goes through a server route (`/api/session/support`) that stores the support token in its own httpOnly cookie for the grant's lifetime and returns only the grant, never the token.
   - `403 CODE_INVALID`: wrong code; each one counts against five attempts, so the field shows `attempts_remaining` from a fresh read of the grant and never retries on its own. `429 TOO_MANY_ATTEMPTS` or `410 CODE_EXPIRED`: this request is closed; offer a new request. `409 GRANT_NOT_PENDING`: already used, denied or revoked.
3. **Session** (`/admin/support/session`, its own layout): the sidebar swaps to Workspace, Connections, Migrations, Backups and End session, under a fixed banner "Support session, ticket T-1001, ends in mm:ss" from `GET /support/session`. Pages:
   - **Workspace** (`/session`): `GET /support/session/workspace` counts as given (members by role, connections, migrations applied and pending, backups by status). No names exist to show.
   - **Connections** (`/session/connections`): `GET /support/session/connections`, one row per connection id with status, lifecycle, last connected, `has_error`, apply lease (held, age, renewing) and import slots in use. `null` reads "Unknown", never "none".
     - **Release apply lease** only when `apply_lease.renewing` is `false`. `409 LEASE_IN_USE` says an apply is still renewing it or its state is unknown. `503 STORE_UNAVAILABLE` says the result is unknown and nothing is reported as done.
     - **Free import slots** only when `import_slots_in_use` is above zero. It frees only slots whose import session no longer exists; `409 IMPORT_IN_PROGRESS` says every slot belongs to a live import and will free itself. It does not touch the row cap.
     - Both confirm first, name the connection id and the ticket, and show the answer (`changed`, `count`); `changed: false` reads "Nothing to do". Each is audited in the workspace with the ticket.
   - **Migrations** (`/session/migrations`): `GET /support/session/migrations`, by id and connection, applied, rolled back, `has_error`.
   - **Backups and restores** (`/session/backups`): `GET /support/session/backups`; a restore's `failure_code` as given, and "Cause not available to support" when it is `null` on a failed state.
4. **End**: `POST /support/session/end`, then the cookie is cleared and the page returns to `/admin/support/access`. Expiry, a workspace revoke, or any `401 SUPPORT_SESSION_ENDED` does the same with a notice ("The session ended" or "The workspace ended the session").

Rules:

- The support token is used only for `/support/session*` calls through the proxy; it is never sent anywhere else and the staff member's own session is untouched. The doc says to keep it in memory only; an httpOnly cookie that the browser cannot read and that expires with the grant meets the same aim under the console's token rule.
- `GET /support/session` is re-read on focus and once a minute for the countdown; every panel call can end the session, so each one handles `401 SUPPORT_SESSION_ENDED` the same way.
- There is no renew. Another session needs a new request and a new code. The token is shown to the server only once, at verify, so a lost cookie also means a new request.

## Workspace side (`/w/[ws]/settings/support-access`)

- Owner and admin. `GET /workspaces/{id}/support-access`: the last 50 requests and sessions, newest first, with ticket, status (`pending`, `active`, `revoked`, `denied`, `expired`), approved, ends and revoked times. No staff identity, code or reason is returned, and none is shown.
- **Revoke** on `pending` and `active` rows (confirm). Revoking an active session ends it at once; the list is refetched. Repeating it is harmless.
- An active session shows a banner (`WorkspaceSupportBanner`, apart from the staff-side `SupportSessionBanner`) on every workspace page for owners and admins: "Calyphant support has access until hh:mm, ticket T-1001", with "Revoke". It is driven by this list, read on entry and on focus.
- The audit page shows support entries (`support.*`) with the actor "Calyphant support" and the ticket, and has a filter for them.
- The page explains the rules in one paragraph: support asks, an owner or admin reads out the emailed code, sessions last an hour and never see data.

## Account recovery (`/admin/support/recovery`)

`/admin/support/recovery` lists cases (`GET /support/account-recovery/cases`) with filters for status and user, 50 per page. Its first tab, **Awaiting my approval** (`awaiting_my_approval=true`), is the second superadmin's worklist: each row carries its latest `email_change`, so no second call is needed, and changes the caller proposed never appear. The dashboard shows its count.

1. **Open a case** from a user's page (`/admin/people/users/[userId]`, also its Recovery tab) ("Start recovery"): ticket and reason. `POST /support/account-recovery/cases`. `403 CANNOT_RECOVER_SUPERADMIN` and `403 SELF_RECOVERY` are shown as they are, and the button is hidden for superadmin users and for the staff member's own account.
2. **Case page** (`/admin/support/recovery/[caseId]`, with tabs Overview, Actions and Email changes; from `GET .../cases/{case_id}`): ticket, status, verification method and time, and the latest `email_change` with its status (`awaiting_approval`, `held`, `applied`, `cancelled`, `failed`), masked address, who requested and approved, `apply_after`, and `applied_at` or `cancelled_at`. The Email changes tab lists every change (`GET .../cases/{case_id}/email-changes`). Every action is disabled until a verification is recorded, and again after 24 hours (a warning starts an hour before, from `verified_at`).
3. **Verify identity**: method (`government_id`, `video_call`, `billing_record`, `other`) and a mandatory note of 20 to 2000 characters saying what was checked, with "Do not paste document contents". `409 ALREADY_VERIFIED` inside the window.
4. **Actions** (the Actions tab), each a confirm dialog naming the ticket:
   - **Revoke all sessions**: tells staff the owner must sign in again.
   - **Send password reset**: to the address on the account; `409 EMAIL_NOT_VERIFIED` points to an email change instead.
   - **Change email**: new address, then the page shows only `new_email_masked` and "A different superadmin must approve". `EMAIL_UNCHANGED`, `EMAIL_IN_USE` and `CHANGE_IN_PROGRESS` land on the field.
   - **Approve** (shown only when the change is `awaiting_approval` and the signed-in superadmin is not `requested_by`; the proposer sees "Waiting for a second approver"; `403 SELF_APPROVAL` otherwise): typed confirmation. The answer shows `apply_after` and explains that the owner can cancel or apply sooner from the old inbox. `503 NOTICE_UNAVAILABLE` means the owner could not be told, so nothing was approved.
   - `VERIFICATION_REQUIRED`, `VERIFICATION_EXPIRED` and `CASE_CLOSED` disable the actions with that reason.
   - **Following a change**: there is no socket event, so the case page re-reads the case on focus, and every minute while the change is `held` until `apply_after` has passed and the status is final. `applied` and `cancelled` show their time; `failed` says the account no longer matched what was approved, so nothing changed.
5. **Close**: confirm; a held email change still applies or can still be cancelled by the owner, and the dialog says so.

## The owner's email links (public)

`/account-recovery/email-change/cancel?token=` and `/account-recovery/email-change/apply?token=` (the paths in the emails) need no session and work signed out. Each page explains the change and has one button; the POST happens on the click, never on load, so a mail scanner opening the link does not consume it.

- **Cancel**: `{ status: "cancelled" }` says the email is unchanged and suggests a password reset, since someone asked for the change.
- **Apply now**: `{ status: "applied" }` says every session ended and sends the owner to sign in with the new address.
- The token is read from the query and never displayed. The result (`cancelled`, `applied` or `failed`) is shown on the page.
- `400 INVALID_TOKEN` (wrong, used or expired) has one message for all three. `503 NOTICE_UNAVAILABLE` on apply-now means nothing changed and the link still works: "Try again in a moment". Both routes are rate limited; a 429 waits for `Retry-After`.

## Background routes

`/internal/sync/apply-due-account-email-changes` and `/internal/sync/notify-ended-support-sessions` are the backend's own sweeps. The console never calls them.

## Backend answers

- **Finding recovery work**: the case list with `awaiting_my_approval`, `email_change` on every case, and the email-change list and read. No socket event; the case page re-reads (a push event was offered and is not needed for a 60 minute hold).
- **Email links**: `/account-recovery/email-change/cancel` and `/account-recovery/email-change/apply`, each with `token`; the pages POST to `.../cancel` and `.../apply-now`.
- **A lost grant id**: `GET /support/access-requests` and `GET /support/access-requests/{grant_id}`. A lost session token still needs a new request.

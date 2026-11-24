# Phase 2 slices

Phase 2 of [pages.md](./pages.md) (tasks 2.1 to 2.6, the workspace), broken into atomic tasks an agent can run one at a time. Each slice names its files and the test that closes it, and ends with `pnpm check`, `pnpm lint` and `pnpm test:unit` green (Prime Directive). The behaviour is in [workspace.md](./workspace.md) and, for support access, [support.md](./support.md) ("Workspace side"); the routes are in `src/docs/api/teams.md`, `audit.md`, `support.md`, `users.md` (API keys), `connections.md` (`GET /connections/summary`), `billing.md` (limits, AI credits) and `backups.md` (storage summary). Every slice adds its messages to `messages/en.json` and `messages/de.json` and passes `pnpm check:i18n`.

`openapi.json` is the source of truth for shapes and the domain docs in `src/docs/api` for behaviour. Where this plan's area files disagree with them, the plan is wrong and is corrected (task 51); the decisions below record each disagreement and how it was settled.

Ordering follows dependency, not the 2.x numbering: the API wrappers, access rules, keys, messages and mock data come first, then the pages from the board outward, then the plan corrections.

## Already in place

These are built and are not sliced again: the `w/[workspaceId]` layout and its guard (`+layout.server.ts`: malformed id, non-member, impersonation, guest), the workspace socket with its kill events (`workspace_deleted`, `member_left` for this person, `share_link_revoked` for a guest, close codes) and the invalidation map, which already targets `["workspace","board"]`, `["workspace","members"]`, `["workspace","share-links"]`, `["workspace","detail"]` and `["workspace","list"]`; `createRoleRefresh` and `WORKSPACE_ROLE` (`features/access/freshness.ts`) and `onRoleRefused`; `/api/session/share` with `openShareLink` and `redeemShareLink`; `/api/session/workspace/[workspaceId]` (DELETE) with `leaveWorkspace`; `enterWorkspace`; `listWorkspaces`, `createWorkspace`, `listMyApiKeys`, `revokeApiKey`, `listConnections` and `getConnection`; the proxy entries for `teams/`, `billing/`, `connections`, `backups`, `audit` and support access; the workspace rows of `ACTIONS` (`workspace.read` to `workspace.delete`) and `ROLE_RANK`; `nav.ts` entries for home, members, share links, audit and settings (they light up when `pageExists` finds the page); `safeNext`; the notices `workspace_deleted`, `removed_from_workspace`, `share_link_revoked`, `workspace_access_ended` and `workspace_unavailable`; and the Phase 0 and 1 pieces: `AsyncView`, the state components, `DataTable`, `CopySecret`, `ConfirmDialog`, `TypedConfirmDialog`, `PlanLimitPrompt`, `CodeView`, `Combobox`, `DatePicker`, `createIntentMutation`, `scopedKey`, `seedFromLoad`, `presentError`, `checkBeforeSend`, the e2e mock with `POST /__mock/reset`, and `src/lib/testing`.

## Decisions

| #   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Lands in       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| D1  | Plan usage on the board is shown per figure, to the roles its route allows. Members and connections against `GET /billing/limits/{id}` (any member); storage from `GET /backups/storage/summary` (minimum admin, `backups.md`); AI credits (owner and admin, `billing.md`). workspace.md said "everyone" for all of them, which is wrong. A share-link guest is not a member, so the plan usage card is not shown to guests, and `GET /connections/summary` (`403 SHARE_GUEST_FORBIDDEN` for guests) is never called for one. A `403` on a figure hides that figure; it is not an error and never a zero.                                                                                                      | 16 to 18, 51   |
| D2  | `GET /audit` filters on an exact `action`, `resource_type`, `actor_id` and `since`, and returns no total or has-more. "More" exists while a page comes back full. The support filter workspace.md promised cannot be a server filter (`support.action` and `support.action_refused` carry `resource_type: connection`), so "Support entries" is a view over the rows already loaded and says so. `actor_id: null` shows "System", an actor who is no longer a member shows Unknown, `legacy_unclassified` shows `recorded_action` and the raw documents uninterpreted, and `ip_address` is never shown (`audit.md`).                                                                                           | 6, 46, 47, 51  |
| D3  | `scope` (`read`, `write`, `admin`, default `read`) is a ceiling, not a grant (`users.md`, "API key scope", answered in b7811a9): any member may create a key of any scope, and every use acts as the lower of the scope and the owner's live workspace role (`read` = viewer, `write` = editor, `admin` = admin or owner). The create form offers all three scopes and says a key never does more than your role allows. A `403 INSUFFICIENT_ROLE` on create means "not a member" (`current_role: null`), never "role too low", so it is handled as lost workspace access (`onRoleRefused`), not as a scope message. The scope cannot change after creation, and keys made before scopes existed read `admin`. | 2, 43          |
| D4  | Three actions are added: `workspace.leave` (any member, never a guest; the server refuses a sole owner with `400`), `workspace.api_keys` (any member, never a guest, refused while impersonating) and `support_access.manage` (admin). Role choices come from one helper, `rolesBelow(role)`, because invite, role change, resend and revoke all allow only roles strictly below the actor's (teams.md).                                                                                                                                                                                                                                                                                                       | 8, 9, 23 to 25 |
| D5  | The "last used workspace" after sign-in (Phase 1 D5) has no source in the API. Entering a workspace as a member sets an httpOnly cookie `caly_last_ws` holding only the id; sign-in with no `next` goes there when the id is still in `listWorkspaces`, and to `/workspaces` otherwise. Leaving or deleting the workspace clears it. Reversible.                                                                                                                                                                                                                                                                                                                                                               | 14, 15         |
| D6  | Share-link revoke is `DELETE .../share-links/{token}` with the raw token in the path, as teams.md defines it. The console calls it as documented and is not asking for another route. The token and `share_url` are bearer secrets: rendered only inside `CopySecret`, never logged, never put in a query key.                                                                                                                                                                                                                                                                                                                                                                                                 | 29 to 31       |
| D7  | `/share/[token]` redeems on a button press, never on load, the same rule as Phase 1 D2: a link preview or mail scanner would otherwise spend one of the link's uses. The page sends `Referrer-Policy: no-referrer` and moves the token from the address bar into state (shallow `goto` to `/share`) before the press. A retry reuses the same `Idempotency-Key`, so it does not consume a second use. `404` is final ("This link is no longer valid").                                                                                                                                                                                                                                                         | 32, 34         |
| D8  | `/invite/[token]` joins on a button press (a form action), never on load, and sends `no-referrer`. Signed out, it offers sign-in with `next=/invite/<token>` (which `safeNext` already accepts) and register. Accepting needs a verified account (teams.md), and verification may happen in another tab, so the invite does not survive registration: the page says to open the invite link again after verifying. Nothing is stored.                                                                                                                                                                                                                                                                          | 33, 34         |
| D9  | `POST .../invite` returns the raw `token` so a direct accept link can be shared when the email is delayed (teams.md). After a `201` the dialog shows `/invite/<token>` once with `CopySecret`. It is never shown again: the invite list does not return it.                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 23             |
| D10 | Member-limit refusals differ by route. Invite answers `403 ENTITLEMENT_EXCEEDED` and opens `PlanLimitPrompt`; accept answers a plain `400` starting "Workspace member limit reached" and shows an invite-specific message (ask a workspace admin). Each other accept `400` has its own message.                                                                                                                                                                                                                                                                                                                                                                                                                | 11, 23, 33     |
| D11 | Leave lives on `settings/general`, as `routes.md` places it; Members keeps transfer ownership. The sole-owner `400` links to transfer and delete.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 39, 51         |
| D12 | The security page lists connections that would not meet a policy, from the existing `listConnections`. `ConnectionResponse` has no sslmode field: a connection with `capabilities.ssl_advisory.sslmode` set is not `verify-full`; a `null` advisory renders Unknown; a connection without `ca_bundle_fingerprint` is not pinned. The warning text follows teams.md: the policy applies to future changes only.                                                                                                                                                                                                                                                                                                 | 41             |
| D13 | Summary items for approvals and backups carry only `connection_id`; they are named from the connection list, and an id not in it shows Unknown. The rename answer's `slug` is ignored, since URLs stay on ids, and `changed: false` shows "No change". `GET /billing/workspace/{id}/ai-credits` (answered in b7811a9) refuses a member below admin with `403 INSUFFICIENT_ROLE` and a non-member, a missing or an inactive workspace with `404 not_found`. The board asks only when `can()` allows it for an admin or owner, so a `403` there means the role changed (`onRoleRefused`) and a `404` means the workspace is gone; either hides the figure.                                                       | 4, 17, 18, 36  |
| D14 | Delete and leave end this browser's hold on the workspace at once: after a `204` the page calls `leaveWorkspace(id)`, removes the workspace from the account's cached list and goes to `/workspaces`. A transfer only invalidates `WORKSPACE_ROLE`: the workspace token is revoked by the backend and the existing refresh recovers it on the `401`. Other tabs are ended or refreshed by the socket (`workspace_deleted`, `member_left`, `member_role_changed`).                                                                                                                                                                                                                                              | 27, 39, 40     |

## Task list: 52 slices, 10 verifications and 12 validations, 75 tasks

### Slices

#### 2.0 Groundwork shared by every Phase 2 page

1. **Add** the teams wrappers to `src/lib/api/teams.ts`: `renameWorkspace`, `deleteWorkspace`, `resolveWorkspace`, `setSubdomain`, `getSecurityPolicy`, `updateSecurityPolicy`, `getDefaultSchema`, `setDefaultSchema`, `uploadWorkspaceCaBundle`, `removeWorkspaceCaBundle`, `listMembers`, `changeMemberRole`, `removeMember`, `transferOwnership`, `leaveMembership`, `inviteMember`, `listInvites`, `resendInvite`, `revokeInvite`, `acceptInvite`, `listShareLinks`, `createShareLink` and `revokeShareLink`, each typed by the generated operation, `throwOnError: true`, with a `signal` on reads, and exported through `#lib/api/index.ts` (C2).
   - `leaveMembership` is named apart from the session helper `leaveWorkspace` in `browser.ts`, which clears cookies and does not call the API.
   - Touches: `src/lib/api/teams.ts`, `src/lib/api/index.ts`, `src/lib/api/teams.spec.ts`.
   - Done when the spec runs each wrapper against msw and a wrong field fails `pnpm check`.
2. **Add** `createApiKey(client, body)` to `src/lib/api/users.ts` over `CreateApiKeyRequest`: `name` (1 to 120), `scope` (D3), `expires_at` (a timezone-aware ISO string, or omitted) and `workspace_id` as the scope confirmation the doc asks for. It returns `ApiKeyCreatedResponse`.
   - Done when `account-wrappers.spec.ts` covers the minimum body and a full one.
3. **Add** `getWorkspaceSummary(client, signal)` to `src/lib/api/connections.ts` for `GET /connections/summary`, returning `WorkspaceSummaryResponse` as is. A failure throws; it never becomes zeros.
4. **Add** `getWorkspaceLimits(client, workspaceId, signal)` and `getAiCredits(client, workspaceId, signal)` to `src/lib/api/billing.ts`. A `403` or `404` propagates as `ApiError`; the card decides (D1, D13).
5. **Add** `src/lib/api/backups.ts` with `getStorageSummary(client, signal)` for `GET /backups/storage/summary`, exported through the index.
6. **Add** `src/lib/api/audit.ts` with `listAudit(client, { action, resource_type, actor_id, since, limit, offset }, signal)`, returning `{ entries, hasMore }` where `hasMore = entries.length === limit` (D2). `limit` is clamped to 1 to 200 before sending; the default is 100.
   - Done when `audit.spec.ts` covers a full page, a short page and the clamp.
7. **Add** `src/lib/api/support-access.ts` with `listSupportAccess(client, workspaceId, signal)` and `revokeSupportAccess(client, workspaceId, grantId)`, over the generated `domains__support__router__Grant*` types re-exported as `SupportGrant` and `SupportGrantList`.
8. **Add** `workspace.leave`, `workspace.api_keys` and `support_access.manage` to `ACTIONS` in `src/lib/domain/access/actions.ts` (D4), each citing its doc section.
9. **Add** `rolesBelow(role)` to `src/lib/domain/access/actions.ts`: the roles ranked strictly lower by `ROLE_RANK`, highest first, and `[]` for an unknown role (fails closed). Add rows for the three new actions and for `rolesBelow` to `can.spec.ts`: allowed, hidden for a guest, disabled with the impersonation blocker.
10. **Add** `src/lib/features/workspace/keys.ts` with workspace-scoped builders: `board(part)`, `members()`, `invites()`, `shareLinks()`, `detail()`, `defaultSchema()`, `resolve()`, `securityPolicy()`, `apiKeys()`, `limits()`, `aiCredits()`, `storage()`, `audit(filters)` and `supportAccess()`.
    - Each uses `scopedKey(workspace(id), "workspace", …)` with the resource names the invalidation map already targets (`board`, `members`, `share-links`, `detail`), so socket events refresh them without new map entries. Support access uses area `support`, resource `access`.
    - Done when `keys.guard.spec.ts` covers the folder.
11. **Add** `src/lib/features/workspace/messages.ts`, implementing `AreaMessages` for the teams, audit and support-access refusals. Teams branches on status plus `detail` text, so the map keys on the documented strings: on accept, the `"Workspace member limit reached"` prefix (D10), `"Invite has expired."`, `"This invite was sent to a different email address."`, `"You are already a member of this workspace."` and `"Invite not found or already accepted."`; the sole-owner leave `400`; the transfer `400`s (`"Target user must already be a workspace member."` and the inactive-workspace one); the subdomain `409` prefix `"Subdomain unavailable:"` and `"Subdomains are available on Team tier and above."`; and the codes `SUBDOMAIN_LOCKED`, `CA_BUNDLE_INVALID_PEM` and `GRANT_NOT_FOUND`. An unmapped code falls back to the common message (F4).
    - Done when `messages.spec.ts` shows each mapped message and an unknown code never showing its raw text.
12. **Extend** the e2e mock: `e2e/mock-api/handlers.ts` answers every operation of tasks 1 to 7 over fixtures in `src/lib/testing/api/fixtures/teams.ts`, with state behind `POST /__mock/reset`.
    - Members in all four roles, one with `email: null` and one with `avatar_url: null`; invites `pending`, `expired` and one at the viewer's own role; share links with and without expiry and `max_uses`; 230 audit entries covering every action family, a `legacy_unclassified` row, a `null` `actor_id`, an actor who is no longer a member and `support.*` rows; support grants in each of the five statuses; a summary with `count` above its 20 items; limits, AI credits and storage.
    - Done when a smoke e2e reads each of them and knip reports nothing unused.
13. **Add** cases to `src/routes/api/v1/[...path]/proxy.spec.ts` for `teams/workspaces/<id>/members`, `teams/invites/<token>/accept`, `audit`, `workspaces/<id>/support-access/<grant>/revoke`, `users/me/api-keys`, `backups/storage/summary`, `billing/limits/<id>` and `billing/workspace/<id>/ai-credits`, and one refused path. `proxy-allowlist.ts` changes only if a case fails.

#### 2.1 Board

14. **Set** the `caly_last_ws` cookie (httpOnly, `sameSite: lax`, 30 days, the workspace id only) in `src/routes/w/[workspaceId]/+layout.server.ts` after `ensure` succeeds for a member (not a guest), and delete it in `Session.leaveWorkspace` when it names that workspace (D5).
15. **Add** `landingPath(session, cookies, next)` to `src/lib/server/landing.ts`: `safeNext(next)` when set; otherwise `/w/<id>` when the cookie's id is in `listWorkspaces`; otherwise, including a failed list, `/workspaces`. Use it in `src/routes/(public)/login/+page.server.ts`, the login action in `src/lib/features/auth/actions.server.ts` and the verify-email action.
    - Done when `landing.spec.ts` covers `next` set, a remembered id in the list, a stale id, no cookie and a failed list.
16. **Add** `src/routes/w/[workspaceId]/+page.server.ts`: each board read loads on its own (`Promise.allSettled`) and returns `{ status, data | error }` per card, so one failure never blanks the board.
    - `getWorkspaceSummary`, `getWorkspaceLimits` and `listConnections({ limit: 100 })` for members; never for a guest (D1).
    - `listMembers` for everyone.
    - `listInvites`, `getAiCredits`, `getStorageSummary` and `listAudit({ limit: 5 })` only when `can()` allows them for the role.
17. **Add** `src/lib/features/workspace/board/SummaryCards.svelte` and `board/queries.ts`: the three summary cards seeded from load under `board(…)` keys. Each shows the exact `count`, up to 20 items, and "and {count − items.length} more" when larger. Approval and backup items are named from the connection list (Unknown when missing, D13); `reason` goes through a label map typed `satisfies Record<SummaryAttentionItem["reason"], …>`. A failed read shows `ErrorState` with Retry, never zeros. Not mounted for a guest.
18. **Add** `src/lib/features/workspace/board/PlanUsageCard.svelte` (D1): connections (`total` against `limits.connections`), members (list length against `limits.workspace_members`), storage and AI credits only when the role allows them. A `403` on a figure hides it; an unknown limit key renders Unknown (C43). Hidden for a guest.
19. **Add** `src/lib/features/workspace/board/MembersCard.svelte` (up to 5 members with avatar and role, and the pending-invite count for admins) and `ActivityCard.svelte` (the 5 latest audit rows through the renderer of task 46, admins and owners). Each card links to its full page only when `pageExists` finds it.
20. **Add** `src/routes/w/[workspaceId]/+page.svelte`: the four cards in a responsive grid, each in its own `AsyncView`, loading, failing and retrying independently. Socket events (`migration_*`, `backup_progress`, `connection_lifecycle_changed`, member events) refresh them through the existing map, debounced.
    - Done when the browser spec covers loading, one card failing while the others render, "and N more", the guest board and axe.
21. **Add** `e2e/board.e2e.ts` and the Phase 1 legs that close here (Deferred closures below): Enter from `/workspaces` through the real page, the last-used workspace after sign-in, and the guard e2e for a non-member and a malformed id, added back to `e2e/workspaces.e2e.ts` and `e2e/guards.e2e.ts`. Axe at 390 and 1440 px.

#### 2.2 Members

22. **Add** `src/routes/w/[workspaceId]/members/+page.server.ts` and `+page.svelte`, with `src/lib/features/workspace/members/queries.ts`: a Members tab (avatar, `name`, role, `joined_at` through `formatRelative`) and, for admins and owners, a Pending invites tab (email, role, status, sent, expiry).
    - The email column is shown only to owners and admins and hidden, not left empty, for everyone else (`email: null` means "not visible to you", teams.md). An unknown role renders Unknown.
    - `AsyncView` for loading, empty and error on each tab.
23. **Add** `src/lib/features/workspace/members/InviteDialog.svelte` (admin and owner): `email` up to 255 characters and `role` from `rolesBelow(myRole)` (default `viewer`), one flight through `createIntentMutation`.
    - `201`: the accept link is shown once with `CopySecret` (D9), and the invites query is refetched. The token is never written to the cache.
    - `403 ENTITLEMENT_EXCEEDED`: `PlanLimitPrompt` (D10). `403 INSUFFICIENT_ROLE`: `onRoleRefused`. `429` and `503`: the form keeps its values and waits for `retryAfter`, or 30 seconds when the answer carries no `Retry-After` (`createWait`), then the action is enabled again.
    - Done when the browser spec covers success with the link, the plan limit, the rate limit, a duplicate press (one request) and the role options for an admin and an owner.
24. **Add** `src/lib/features/workspace/members/InviteRows.svelte`: Resend on `pending` and `expired` rows (`429` and `503` disable it until `retryAfter`, or 30 seconds without the header; `404` removes the row) and Revoke on `pending` rows through `ConfirmDialog` (`204` and `404` both remove the row). Rows whose role is at or above the viewer's have no actions.
25. **Add** `src/lib/features/workspace/members/RoleMenu.svelte`: shown only on rows ranked below the viewer, offering `rolesBelow(myRole)`, sending `PATCH .../members/{id}` with `role` only. `403 INSUFFICIENT_ROLE` calls `onRoleRefused` and refetches the roster; `404` removes the row.
26. **Add** `src/lib/features/workspace/members/RemoveMember.svelte`: `ConfirmDialog` naming the member; `204` and `404` remove the row; `403` reloads the role.
27. **Add** `src/lib/features/workspace/members/TransferOwnershipDialog.svelte` (owner only): pick a member other than the owner, then `TypedConfirmDialog` with that member's name, stating "You will become an admin". On `200` it invalidates `WORKSPACE_ROLE` and the members key (D14). A `400` shows its mapped message.
28. **Add** `e2e/members.e2e.ts`: as owner, admin and viewer; invite with the link shown once, the plan limit, resend, revoke (including a `404`), role change, remove, transfer, and roles above the actor hidden. Axe at 390 and 1440 px.

#### 2.3 Share links, guest entry and invite accept

29. **Add** `src/routes/w/[workspaceId]/share-links/+page.server.ts` and `+page.svelte` (admin and owner), with `src/lib/features/workspace/share-links/queries.ts`: `label`, `use_count` of `max_uses` (or "No limit"), `expires_at` (or "Never") and `created_at`. `share_url` is inside a masked `CopySecret`; the raw token is never rendered (D6).
30. **Add** `src/lib/features/workspace/share-links/CreateShareLinkDialog.svelte`: `label` up to 120 (default "Share link"), `expires_in_days` 1 to 365 or none, `max_uses` 1 to 100000 or none. On `201` it shows `share_url` with `CopySecret` and refetches. A `403` or `404` refetches the role and the list (teams.md: the backend revalidates under lock).
31. **Add** Revoke to the share-link rows: `ConfirmDialog` stating that guests using the link are signed out, then `revokeShareLink(token)` (D6). `204` and `404` remove the row. Open guest sessions end through the existing `share_link_revoked` kill event.
32. **Add** `src/routes/share/[token]/+page.server.ts` and `+page.svelte` (D7).
    - The load sets `referrer-policy: no-referrer` and makes no API call.
    - The page moves the token into state, replaces the address with `/share` by a shallow `goto`, and shows "Open shared workspace". The press calls `openShareLink(token, idempotencyKey)`, keeping the key for a retry, and goes to `/w/<id>`.
    - A signed-in visitor is told they will view as a guest. `404` shows the final "This link is no longer valid"; a `503` shows a retry with the same key.
33. **Add** `src/routes/invite/[token]/+page.server.ts` and `+page.svelte` with a `join` form action (D8).
    - Every answer sets `no-referrer`; nothing runs on load.
    - With an account session: "Join workspace" posts `join`, which calls `acceptInvite` with `locals.session.client(ACCOUNT)`, then `locals.session.ensure(workspace(id))`, then redirects to `/w/<id>`.
    - Signed out: "Sign in" to `/login?next=/invite/<token>` and "Create an account" to `/register`, with the note that the invite link must be opened again after verifying.
    - Each `400` shows its mapped message (task 11); `403` says to sign in with your own account; `404` is final.
34. **Add** `e2e/share-invite.e2e.ts`: an admin creates, copies and revokes a link; a guest opens one by pressing the button, the token is absent from `location.href`, and no write control shows on the board, members, share links or settings; a revoke from an admin tab ends the guest session with its notice; invite accept signed in, signed out through `next`, and the expired and wrong-email `400`s. Axe at 390 and 1440 px.

#### 2.4 Settings

35. **Add** `src/routes/w/[workspaceId]/settings/+layout.svelte` (a sub-nav of General, Security and API keys, and the later tabs when `pageExists` finds them, each gated by `can()`) and `settings/+page.server.ts`, which redirects to `settings/general`. Add the sub-nav entries to `src/lib/features/shell/nav.ts`.
36. **Add** `src/routes/w/[workspaceId]/settings/general/+page.server.ts` and `+page.svelte` with the rename form: trimmed, 1 to 120 characters, `can("workspace.rename")`, a note that the subdomain does not follow the name. `changed: false` shows "No change"; success invalidates `detail` and the account list so the shell shows the new name (D13).
37. **Add** `src/lib/features/workspace/settings/Subdomain.svelte` to the general page: the current target from `resolveWorkspace`. With a subdomain set it is read-only with "Contact support to change it". With none, an owner on `team`, `business` or `enterprise` (from `limits.tier`) chooses "Choose for me" (`null`) or a custom label of 3 to 48 characters. `403 SUBDOMAIN_LOCKED` and the tier `403` show their messages, `409` asks for another label, `422` lands on the field.
38. **Add** `src/lib/features/workspace/settings/DefaultSchema.svelte` to the general page: everyone reads `default_schema ?? "public (default)"`; the owner edits it (1 to 63 characters, `^[a-zA-Z0-9_]+$`) or clears it (`null`).
39. **Add** `src/lib/features/workspace/settings/LeaveWorkspace.svelte` to the general page (D11, D14): `ConfirmDialog`, then `leaveMembership`. On `204`, or a `404` (already not a member), it calls `leaveWorkspace(id)`, removes the workspace from `workspacesKeys.list()` and goes to `/workspaces`. A `400` shows the sole-owner message with links to transfer and delete. Hidden for a guest.
40. **Add** `src/lib/features/workspace/settings/DeleteWorkspace.svelte` to the general page (owner): `TypedConfirmDialog` with the exact workspace name, then `deleteWorkspace`; `204` ends as in task 39 (D14); `403` reloads the role.
41. **Add** `src/routes/w/[workspaceId]/settings/security/+page.server.ts` and `+page.svelte` (owner): the two policy toggles from `getSecurityPolicy`, a patch with only the changed field (`null` for the other), the warning that a policy applies to future changes only, the connections that would not meet each policy from `listConnections` (D12), and `changed_fields` after the save.
42. **Add** `src/lib/features/workspace/settings/CaBundle.svelte` to the security page: a `.pem` checked against 32 KiB before it is sent, `ca_bundle_fingerprint` shown, Remove through `ConfirmDialog` (idempotent). `413` and `422 CA_BUNDLE_INVALID_PEM` show their messages. The PEM is never logged.
43. **Add** `src/routes/w/[workspaceId]/settings/api-keys/+page.server.ts` and `+page.svelte` (D3), gated by `can("workspace.api_keys")`.
    - The list is `listMyApiKeys` on the workspace scope (this workspace's keys), with Expired marked on a key past `expires_at`.
    - Create: `name`, `scope` (all three), and an optional expiry from `DatePicker` sent as a future timezone-aware datetime. On `201` the `key` is shown once in `CopySecret`; closing asks whether it was saved; the list is then refetched, never patched from the `201` (users.md).
    - The form explains the ceiling with the role-by-scope table from `users.md` for the viewer's own role, and the list shows each key's `scope` (D3). `403 INSUFFICIENT_ROLE` on create calls `onRoleRefused` (not a member). Revoke as on the account page, with a `404` removing the row.
44. **Add** the link from each workspace row of `/account/api-keys` to `/w/<workspace_id>/settings/api-keys`, now that `pageExists` finds it (Phase 1 deferred leg).
45. **Add** `e2e/settings.e2e.ts`: rename (with `changed: false`), a subdomain set then locked, the tier refusal, the default schema set and cleared, leave as an editor and as a sole owner, delete with wrong and then exact text, both policy toggles with the non-conforming list, a CA file over 32 KiB and an invalid one, an API key shown once, and the link from the account keys page. Axe at 390 and 1440 px.

#### 2.5 Audit

46. **Add** `src/lib/features/workspace/audit/entries.ts`: one renderer per `action`, typed `satisfies Record<AuditEntry["action"], …>` so a new action fails `pnpm check`, each returning a one-line summary and a resource link only when `pageExists` finds it (D2).
    - `legacy_unclassified` shows `recorded_action` and the raw `diff` and `meta`; `actor_id: null` is "System"; an actor not in the member list is Unknown; `support.*` and `recovery.*` show `meta.actor` and `meta.ticket`; `ip_address` is never shown.
47. **Add** `src/routes/w/[workspaceId]/audit/+page.server.ts` and `+page.svelte` (admin and owner): filters for `action` (exact), `resource_type`, actor (a member `Combobox`) and `since` (`DatePicker`), kept in the URL search params; "Load more" while `hasMore`; each row expands to `diff` and `meta` in `CodeView`; and a "Support entries" toggle over the rows loaded so far, labelled as such (D2).

#### 2.6 Support access

48. **Add** `src/routes/w/[workspaceId]/settings/support-access/+page.server.ts` and `+page.svelte` (owner and admin, `can("support_access.manage")`): `ticket`, `status` (the five statuses through a `satisfies` label map, Unknown otherwise), `approved_at`, `expires_at` and `revoked_at`. Revoke on `pending` and `active` rows through `ConfirmDialog`; `200` refetches, `404 GRANT_NOT_FOUND` removes the row. No staff identity, code or reason exists to show.
49. **Add** `src/lib/features/shell/WorkspaceSupportBanner.svelte`, mounted from `src/routes/w/[workspaceId]/+layout.svelte` for owners and admins (support.md, "Workspace side"; `SupportSessionBanner` is the staff-side banner). It reads `supportAccess()` on entry and on window focus (one listener, removed on destroy, never started during SSR) and, for an `active` grant, shows "Calyphant support has access until {time}, ticket {ticket}" with Revoke, reusing the dialog of task 48. No active grant, or a failed read, shows nothing.
50. **Add** `e2e/support-access.e2e.ts`: an active grant shows the banner on the board and the members page; Revoke ends it and refetches the list; pending rows offer Revoke and expired and denied rows do not; an editor sees no banner. Axe at 390 and 1440 px.

#### Closing slices

51. **Correct** the plan files for the decisions. Done with this file: `workspace.md` (D1, D2, D3, D5, D9, D10, D11, D12, D13, D14 and the roles table), `support.md` (the banner is `WorkspaceSupportBanner`), `account.md` (the last-used workspace, D5), `routes.md` (the board as a user of `GET /audit`, `GET /billing/limits/{id}`, `GET /billing/workspace/{id}/ai-credits` and `GET /backups/storage/summary`, with their roles) and `pages.md` (Phase 2 points here). The pages landed in a59d56a; `pnpm routes:check` passes and `pages.md` names the commit.
52. **Record** the two stale docs. Done: questions 34 and 35 in `backend-questions.md`, both answered in b7811a9 (`users.md` documents scope, `billing.md` and `openapi.json` separate the AI credit refusals), applied in D3 and D13, and the client regenerated.

### Verification tasks

53. **Verify** that no bearer secret reaches a log, Sentry, storage, a query key or a URL the console builds (tasks 23, 29 to 33, 42, 43).
    - Check: the invite token, share token, `share_url`, API `key` and CA PEM live only in component state or `CopySecret`. `guest_session_token` never reaches the browser at all: `/api/session/share` stores it in the httpOnly guest cookie (`src/lib/server/session.ts`) and answers with `workspace_id`, `access` and `expires_at` only. `/share` and `/invite` send `no-referrer`; the share token leaves the address bar before the press.
    - Method: `trail grep "token"` and `trail grep "share_url"` over the Phase 2 files, and read each `console`, `goto` and cache write.
54. **Verify** that every Phase 2 write control asks `can()` before it renders, and that guests and impersonation get none (tasks 8, 22 to 27, 29 to 31, 36 to 43, 48, 49).
    - Check: each action name matches workspace.md "Roles" and the route's minimum role in its domain doc.
    - Method: trace each control to `can.ts`.
55. **Verify** that no role choice includes the actor's own role or a higher one (tasks 9, 23 to 25).
    - Method: read the three components; every list comes from `rolesBelow`.
56. **Verify** that every workspace key starts with `workspace(id)` and that the board, members, share-link and detail keys are the ones `invalidation.ts` targets (task 10).
    - Method: read `features/workspace/keys.ts` against the map and run `keys.guard.spec.ts`.
57. **Verify** that a failed board read shows an error and never zeros, and that a guest never requests the summary, limits, storage or AI credits (tasks 16 to 18).
    - Method: trace each settled branch of the load to its card.
58. **Verify** that delete, leave and transfer leave no stale workspace token, cookie or cache entry (tasks 14, 27, 39, 40).
    - Check: delete and leave call `leaveWorkspace(id)`, clear `caly_last_ws` and remove the list entry; transfer invalidates `WORKSPACE_ROLE`.
    - Method: trace each success path.
59. **Verify** that `next=/invite/<token>` passes `safeNext` and the login round trip, and that `landingPath` never returns a workspace missing from the list (tasks 15, 33).
    - Method: read `landing.ts`, the login action and `next.ts`.
60. **Verify** that every form and row action has one flight and a visible failure, and that `429` answers wait for `retryAfter` (tasks 23, 24, 30, 36 to 43, 48).
    - Method: trace each submit to `createIntentMutation` or the action's `fail()`, and each error to `presentError`.
61. **Verify** that the support banner's focus listener and query start once, stop on destroy and never run during SSR (task 49), applying `.agents/resources/solution/svelte-ondestroy-runs-during-ssr.md`.
    - Method: read the component.
62. **Verify** that every `204`/`404` pair removes the row without an error: invite revoke, member remove, a role change `404`, share link revoke, key revoke and a grant `404` (tasks 24 to 26, 31, 43, 48).
    - Method: read each mutation's success and error handlers.

### Validation tasks

63. **Run** `pnpm exec vitest --run src/lib/api` with the specs for tasks 1 to 7.
    - Input: each wrapper against msw; audit pages of 100 and of 37 entries; `limit` of 0 and 500.
    - Expected: the documented paths and bodies; `hasMore` true then false; the limit clamped to 1 and 200.
    - Validates: 1 to 7.
64. **Run** `pnpm exec vitest --run src/lib/domain/access src/lib/features/query src/routes/api/v1 src/lib/server`.
    - Input: the new actions for each role, a guest and an impersonation; `rolesBelow` for each role and an unknown one; the proxy cases of task 13; `landingPath` cases of task 15.
    - Expected: allowed, hidden, disabled as documented; `[]` for an unknown role; every Phase 2 path allowed and the stray one refused; each landing case as listed.
    - Validates: 8 to 10, 13, 15, 54 to 56, 59.
65. **Run** `src/lib/features/workspace/messages.spec.ts` and `audit/entries.spec.ts`.
    - Input: every mapped string and code and one unmapped code; every audit action, `legacy_unclassified`, a `null` actor and an unknown actor.
    - Expected: the mapped text and the common fallback without raw text; a renderer for every action (`pnpm check`).
    - Validates: 11, 46.
66. **Run** `e2e/board.e2e.ts` with the deferred legs.
    - Input: an owner, a viewer and a guest; a failing summary; `count` 23 with 20 items; a sign-in with a valid and with a stale `caly_last_ws`.
    - Expected: the other cards render; "and 3 more"; the guest sees neither the summary nor plan usage; sign-in lands on the remembered workspace, or on `/workspaces` when it is stale; a non-member and a malformed id are turned away.
    - Validates: 14 to 21, 57.
67. **Run** `e2e/members.e2e.ts`.
    - Expected: each action of task 28 succeeds or is hidden as specified; the invite link appears once; the member limit opens `PlanLimitPrompt`.
    - Validates: 22 to 28, 55, 62.
68. **Run** `e2e/share-invite.e2e.ts`.
    - Input: a double press and a reload on `/share`; a revoke from an admin tab; invite accept signed in, signed out and with each `400`.
    - Expected: one redemption (the same idempotency key); the guest ends with `share_link_revoked`; accept lands in `/w/<id>`; each `400` shows its message.
    - Validates: 29 to 34, 53.
69. **Run** `e2e/settings.e2e.ts`.
    - Input: task 45's cases, with a 33 KiB CA file, a workspace name off by one character, and a sole owner leaving.
    - Expected: the oversize file and the wrong name are blocked in the browser; the sole-owner `400` offers transfer and delete; delete and leave land on `/workspaces` with the workspace gone from the switcher.
    - Validates: 35 to 45, 58.
70. **Run** `e2e/audit.e2e.ts` over the 230-entry fixture.
    - Input: each filter, paging to the end, the support toggle, a reload with filters set.
    - Expected: the filters survive the reload; three pages and then no "Load more"; the support view states that it covers loaded rows only.
    - Validates: 46, 47.
71. **Run** `e2e/support-access.e2e.ts`.
    - Expected: the banner for an active grant, gone after Revoke, absent for an editor; one focus listener after several navigations.
    - Validates: 48 to 50, 61.
72. **Run** the Phase 2 specs with `--sequence.shuffle` and the Phase 2 e2e files with `--repeat-each=2` (one worker, per `.agents/resources/solution/e2e-parallel-workers-share-mock-state.md`).
    - Expected: green, with no state carried between runs and no open handles.
    - Validates: 12, 60.
73. **Run** `pnpm build` then `pnpm test:e2e` for the whole suite against the production build.
    - Expected: green, which proves the `join` action, the `no-referrer` headers and the `caly_last_ws` cookie work in the build and not only in dev.
    - Validates: 14, 15, 32, 33 and every page task.
74. **Run** the whole suite: `pnpm check`, `pnpm lint`, `pnpm knip`, `pnpm test:unit`, `pnpm test:e2e`, `pnpm check:i18n`, `pnpm lint:i18n`, `pnpm api:check` and `pnpm routes:check`, after the `de` text for every new key is added.
    - Expected: all green with no warnings (C50), and knip reports nothing unused.
    - Validates: every task, 51 and 52.

Total: 52 slices, 10 verifications and 12 validations, 74 tasks, plus task 75 below.

### Deferred closures

Legs Phase 1 left for this phase ([phase-1.md](./phase-1.md), "Deferred closures"), and the slice that closes each:

| Leg                                                                                         | Closes in  |
| ------------------------------------------------------------------------------------------- | ---------- |
| Guard e2e: a non-member on `/w/<id>`, a malformed workspace id                              | 21         |
| `/workspaces` Enter e2e through the real page, and "last used workspace" after sign-in (D5) | 14, 15, 21 |
| Account API keys: a link to workspace settings for creating a key                           | 44         |

Legs this phase leaves open: none. The settings tabs `environments`, `backup-storage` and `billing` appear in the settings sub-nav only when their pages exist (Phases 6, 8 and 9).

### Solution archive

75. **Add** an entry to `.agents/resources/solution/` if building tasks 14, 32, 33 or 39 shows a secret that leaked through a URL, referrer or cache, a cookie that outlived the workspace it names, or a role menu that offered a role the server refused. Skip this task if none of these happened.

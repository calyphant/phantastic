# Phase 1 slices

Phase 1 of [pages.md](./pages.md) (tasks 1.1 to 1.5, account and entry), broken into atomic tasks an agent can run one at a time. Each slice names its files and the test that closes it, and ends with `pnpm check`, `pnpm lint` and `pnpm test:unit` green (Prime Directive). The behaviour is in [account.md](./account.md) and [workspace.md](./workspace.md) (the `/workspaces` page); the routes are in `src/docs/api/auth.md`, `users.md`, `notifications.md`, `teams.md` and `billing.md`. Every slice adds its messages to `messages/en.json` and `messages/de.json` and passes `pnpm check:i18n`.

Ordering follows dependency, not the 1.x numbering: the API wrappers and the proxy header come first, the access actions before any page that mutates, public pages before the pages that sign a person in, and the notification keys before the bell, which sits in a header that every page shares.

## Already in place

These are built and are not sliced again: the session layer and `/api/session/{login,logout,refresh,share,workspace,support,impersonate}`, the proxy, `signIn`, `signOut` and `enterWorkspace` in `src/lib/api/browser.ts`, `listWorkspaces` in `teams.ts`, the `(public)` and `(account)` layouts and their guards, the shell (`AccountMenu`, `Header`, `WorkspaceSwitcher`, banners), `nav.ts` entries for every Phase 1 page (they light up when `pageExists` finds the page), the notice cookie and `NOTICES`, and the Phase 0 pieces: `AsyncView`, the state components, `ConfirmDialog`, `TypedConfirmDialog`, `createIntentMutation`, `scopedKey`, `presentError`, `formSchema`, `can`, the workspace socket and `dispatch`, the e2e mock (`e2e/mock-api`) and `src/lib/testing`.

## Decisions

| #   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Lands in            |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| D1  | `auth/*` is not on the proxy allowlist (it handles tokens). Calls that need no session (register, resend, forgot, reset, change-email confirm) are form actions that use `createApiClient`; the calls that return tokens (verify-email, change-password) end in one helper, `Session.storeAccountTokens` (task 9a); `change-email/request` and `logout/all` are form actions on the account client. Login keeps `/api/session/login`. The allowlist does not change. Form actions are new to this repo (the session endpoints are `+server.ts` files); they are chosen because superforms, SvelteKit's origin check and cookie writes all work in them without another endpoint per call. | 1, 9a, 12 to 16, 32 |
| D2  | A link from an email is consumed by a click on a button (a POST), never by `load` or on arrival. A mail scanner that opens the link in a browser would otherwise spend the single-use token. This departs from the route docs, which say to call on page load (`change-email/confirm`) and "opens or submits" (`verify-email`), and from account.md ("consumes the link"); `pages.md` already says "confirm on click" for change-email. The cost is one click. Reversible.                                                                                                                                                                                                                | 13, 16, 47          |
| D3  | The token in a reset, verify or confirm link is read into state and removed from the address bar with a shallow `goto` (`dropTokenFromUrl`; SvelteKit deprecated `replaceState`), and these pages send `Referrer-Policy: no-referrer` (C8, C41).                                                                                                                                                                                                                                                                                                                                                                                                                                          | 13, 15 to 17        |
| D4  | The address for "Resend" is never carried in a URL (it is personal data). Register shows "Check your email" and Resend on the same page, where the address is still in the form. Login shows the same inline when the API answers 403 `requires_verification`. `/verify-email` without a token asks for the address.                                                                                                                                                                                                                                                                                                                                                                      | 11 to 13            |
| D5  | After sign-in or verification the console goes to `next` (a validated path) or `/workspaces`. The "last used workspace" redirect and "opens that workspace" (account.md) need the workspace home page, which Phase 2.1 builds, so they land with 2.1. The account guard sends an unfinished first run to `/welcome` on its own.                                                                                                                                                                                                                                                                                                                                                           | 10, 13, 47          |
| D6  | `Enter` on `/workspaces` and the connection step of `/welcome` lead to pages that Phase 2 and 3 build. Each is shown only when `pageExists` finds its page (as the shell does), so no control leads to a 404. The e2e legs that need the page are listed under Deferred closures and run in the slice that adds the page.                                                                                                                                                                                                                                                                                                                                                                 | 22, 28              |
| D7  | Impersonation is read-only (F2). Every Phase 1 write control asks `can()` first, so a staff member "viewing as" a user cannot change that user's password, email, preferences or keys, delete the account, or sign them out everywhere.                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 5, 6, 60            |
| D8  | Each inbox tab asks the API for its own rows (notifications.md, 2026-11-23): All and Unread send `deleted=exclude`, Pinned adds `pinned=true`, Archive sends `deleted=only` with `sort=deleted_at`, `direction=desc` and `pinned_first=false`. `include_deleted` is never sent. The list cache still hides a row an action moved out of its tab until the list is read again.                                                                                                                                                                                                                                                                                                             | 44, 45              |
| D9  | The login form keeps `LoginRequest`'s 8 to 128 password limit. The route doc says to enforce it, and a password under 8 characters cannot belong to any account, so refusing it reveals nothing and is not a credential failure (C11 covers wrong password and unknown account). An earlier draft of this plan dropped the limit; that was wrong.                                                                                                                                                                                                                                                                                                                                         | 11                  |
| D10 | `POST /auth/verify-email` returns an access token scoped to the new default workspace, not an account token (auth.md). `storeLogin` stores whatever it is given as the account token, and account routes refuse a workspace token, so verify-email cannot use it as is. `change-password` does not state its scope. One helper reads the token's `workspace_id` claim and, when it is set, exchanges the refresh token (single use) for an account pair with `POST /auth/refresh` and no `workspace_id`.                                                                                                                                                                                  | 9a, 13, 32          |
| D11 | `reset-password`, `change-email/confirm` and `logout/all` bump the user's auth version, so every token of that user is dead, this browser's included. The pages that finish those flows clear the local session cookies, then show sign-in. `change-password` returns a fresh pair, so that tab stays signed in.                                                                                                                                                                                                                                                                                                                                                                          | 15, 16, 32          |
| D12 | The avatar upload limit is 5 MB (`users.md`, with `413` and `415`). account.md's 1 MiB is stale and is corrected. `query_limit` is response-only on purpose (`users.md`: "not accepted in `PATCH /me/preferences`"), so the preferences page has no control for it and it is not a backend question; it seeds new queries when the query editor is built.                                                                                                                                                                                                                                                                                                                                 | 20, 34, 47          |
| D13 | A notification action answered 404 (the row is gone, or not in the state the action needs: restore and hard delete work only on archived rows) removes the row from the cache and shows no error. Mark all read leaves archived rows alone. The bell and inbox are hidden for a guest.                                                                                                                                                                                                                                                                                                                                                                                                    | 40, 42              |

## Task list: 55 slices, 8 verifications and 12 validations, 75 tasks

### Slices

#### 1.0 Groundwork shared by every Phase 1 page

1. **Add** `src/lib/api/auth.ts` wrappers for `register`, `verifyEmail`, `resendVerification`, `forgotPassword`, `resetPassword`, `confirmEmailChange`, `changePassword`, `requestEmailChange` and `logoutAll`, each typed by the generated operation and exported through `#lib/api/index.ts` (C2).
   - `verifyEmail` (201) and `changePassword` (200) return `TokenResponse`; the rest return nothing. A `verifyEmail` token is workspace-scoped (D10).
   - Touches: `src/lib/api/auth.ts`, `src/lib/api/index.ts`, `src/lib/api/auth.spec.ts`.
   - Done when the spec runs each wrapper against msw and a wrong field fails `pnpm check`.
2. **Add** `src/lib/api/users.ts` wrappers for `updateMe`, `deleteMe`, `getOnboarding`, `completeOnboarding`, `listAvatarOptions`, `uploadAvatar`, `removeAvatar`, `getPreferences`, `updatePreferences`, `listMyApiKeys` and `revokeApiKey`.
   - `updatePreferences` takes the partial and sends `{ "updates": partial }`, as `UpdatePreferencesRequest` requires (`PreferenceUpdates` has `minProperties: 1` and `additionalProperties: false`). It throws before the request on an empty object.
   - `updateMe` sends `UpdateProfileRequest` (`full_name` and `platform_avatar_slug`, both optional, nothing else). Choosing a platform avatar is this call; only a custom upload is multipart (`uploadAvatar`, field `file`).
   - Done when `users.spec.ts` covers each wrapper, the empty patch, and the `updates` envelope.
3. **Add** `src/lib/api/notifications.ts` wrappers for `listNotifications`, `getUnreadCount`, `markRead`, `markUnread`, `setPinned`, `archive`, `restore`, `hardDelete`, `emptyTrash` and `markAllRead`.
   - `listNotifications` returns `{ items, total, hasMore }` read from `X-Total-Count` and `X-Has-More`. `openapi.json` declares both headers, but the generator types bodies only, so the wrapper reads them from the raw `response`. A header that is missing or not a number gives `total: null` and `hasMore: null`, shown as Unknown and treated as "load more until an empty page" (C43).
   - Done when `notifications.spec.ts` covers a full page, the last page, and both headers missing.
4. **Add** `x-total-count` and `x-has-more` to `FORWARD_RESPONSE` in `src/routes/api/v1/[...path]/+server.ts`.
   - Gap: the proxy drops every response header outside its list, so the browser can never read the paging headers.
   - Done when `proxy.spec.ts` shows both headers pass through and an unlisted header (`set-cookie`) still does not.
5. **Add** the account actions to `src/lib/domain/access/actions.ts`: `account.profile`, `account.security`, `account.preferences`, `account.api_keys`, `account.delete` and `notifications.write`. The minimum is an account session; impersonation and guest refuse them (D7). Cite `account.md` next to each row.
   - Done when the new rows are in the table and the type of the table still satisfies `Record<…>` (`pnpm check`).
6. **Add** the rows for those actions to `src/lib/domain/access/can.spec.ts`: allowed for an account session, hidden for a guest, disabled with an impersonation blocker while impersonating.
7. **Add** `safeNext(raw)` to `src/lib/server/guards.ts` (read the file first, and reuse `toLogin`'s own check if it has one). It returns the path only when it starts with a single `/`, has no backslash, no scheme and no `//`, and otherwise returns `null`.
   - Done when `guards.spec.ts` rejects `//evil.test`, `/\evil`, `https://evil.test`, `javascript:x`, and keeps `/workspaces?x=1`.
8. **Add** `src/lib/features/account/keys.ts` (account-scope key builders through `scopedKey(ACCOUNT, "account", …)`) and `src/lib/features/account/messages.ts`, which implements `AreaMessages` for the auth and user codes. A code outside the map falls back to the common message (F4). It maps the auth strings the docs list: login `Account is inactive.` (an account-disabled message with a support path), `ACCOUNT_PENDING_VERIFICATION` and `ACCOUNT_NOT_VERIFIED`, verify-email `Verification is already in progress. Please retry shortly.` (409) and `Account already exists and is verified.` (400), reset `User not found.` (404), and change-password `Invalid current password.` (a field error on the current password) and `New password must be different from the current password.` (a field error on the new one). `User not found or inactive.` on those two routes ends the session.
   - Done when `keys.guard.spec.ts` stays green and `messages.spec.ts` shows an unknown code never shows its raw text.
9. **Extend** the e2e mock: `e2e/mock-api/handlers.ts` answers every operation of tasks 1 to 3 and `workspace-slots` and `POST /teams/workspaces`, over new fixtures in `src/lib/testing/api/fixtures/` (a pending registration, a user with a workspace slot, a user with none, 120 notifications with pinned, read, archived and unknown-kind rows).
   - Done when a smoke e2e reads each of them, and knip reports nothing unused.

9a. **Add** `Session.storeAccountTokens(tokens)` in `src/lib/server/session.ts` (D10), and make `verify-email` and `change-password` use it.

- It reads the access token's `workspace_id` claim. A null claim goes to `storeLogin`. A set claim discards that access token and exchanges the refresh token through the existing refresh path with no `workspace_id`, then stores the account pair.
- A refresh that fails ends the session quietly (`session_ended`), as any refresh does.
- Done when `session.spec.ts` shows a workspace-scoped pair ending as an account cookie with the new refresh token, an account-scoped pair stored as is, and workspace cookies dropped in both.

#### 1.1 Login, register, verify email, forgot and reset password, change-email confirm

10. **Add** `src/routes/(public)/login/+page.server.ts`: a signed-in visitor goes to `safeNext(url.searchParams.get("next")) ?? "/workspaces"` (D5).
11. **Add** `src/routes/(public)/login/+page.svelte`: a superforms form (SPA mode) over `zLoginRequest`, submitting through `signIn`. The 8 to 128 password limit stays (D9).
    - One message for every failure, wrong password or unknown account (C11). A 429 shows the wait from `retryAfter`. A 403 with `requires_verification` (code `ACCOUNT_PENDING_VERIFICATION` or `ACCOUNT_NOT_VERIFIED`) shows "Verify your email" with Resend inline, using the address already typed (D4). A 403 `Account is inactive.` shows the account-disabled message with the support path. A 503 says sign-in is unavailable and to try again.
    - One flight (`createIntentMutation`), the button disabled while it runs, the password cleared on failure, and no value logged.
    - On success `goto(next ?? "/workspaces", { invalidateAll: true })`.
    - Done when the browser spec covers success, wrong password and unknown account (same text and same markup), 429, and the requires-verification state, and passes axe.
12. **Add** `src/routes/(public)/register/+page.server.ts` and `+page.svelte`: a form action over `zRegisterRequest` that calls `register` and always returns the same "Check your email" state (the API does not reveal account state). That state holds Resend (a 60-second cooldown after each 202, as the doc expects; a 429 shows its own `retryAfter`) and the address stays out of the URL (D4). 422 field errors are placed with `fieldErrorsOf`; the page stops at 8 to 128 characters and 1 to 120 for the name.
    - Done when the spec shows the same screen for a new and an existing address, and Resend calls `resendVerification` once per press.
13. **Add** `src/routes/(public)/verify-email/+page.server.ts` and `+page.svelte` (D2, D3).
    - With `?token=`: the token moves into state and out of the address bar, and the page shows "Verify my email". The action calls `verifyEmail`, stores the pair with `storeAccountTokens` (task 9a, D10), and redirects to `/workspaces` (the account guard sends an unfinished first run to `/welcome`).
    - Without a token: "Check your email" and a form for the address with Resend.
    - A 400 invalid or expired token shows `ErrorState` with a way to ask for a new link. A 400 `Account already exists and is verified.` links to sign-in. A 409 (verification in progress) shows a short message and a Retry that is enabled after a few seconds. A 429 or 503 shows its wait or an unavailable message. A token that fails `^[A-Za-z0-9_-]{1,128}$` shows the invalid state with no request.
    - Done when the browser spec covers each of the three states, and `load` never calls the API.
14. **Add** `src/routes/(public)/forgot-password/+page.server.ts` and `+page.svelte`: one email field, the same "If an account exists, we sent a link" answer for every address, 429 with the wait.
15. **Add** `src/routes/(public)/reset-password/+page.server.ts` and `+page.svelte`: the token comes from `?token=` into state and out of the URL (D3), two password fields that must match (the match is client-only: `PasswordResetConfirm` is `token` and `new_password`, 8 to 128), and a button that calls `resetPassword`. A token that does not match `^[A-Za-z0-9_-]{1,128}$` shows `ErrorState` without a request. Success clears the local session cookies (D11) and shows "Every session was signed out" with a link to `/login`. A 400 (invalid, spent or superseded by a newer email) asks for the newest email or a new request. A 404 `User not found.` says the reset failed and points to support. A missing token shows `ErrorState`.
    - Done when the spec shows a mismatch blocked in the browser, a 400 for a spent token, and the token absent from `location.href` after load.
16. **Add** `src/routes/(public)/change-email/confirm/+page.server.ts` and `+page.svelte`: a button that calls `confirmEmailChange` with the token (D2, D3). On 204 it clears the local session cookies (D11) and shows the result with a link to `/login`; on 400 it says to restart the change from account settings.
17. **Add** `Referrer-Policy: no-referrer` for the three token pages in `src/hooks.server.ts` (or a `+layout.server.ts` `setHeaders` under `(public)` if the hook has no per-route place).
    - Done when `hooks.spec.ts` shows the header on `/verify-email`, `/reset-password` and `/change-email/confirm`, and not on other pages.
18. **Add** `e2e/auth.e2e.ts` against the mock: sign in, the single credential message for a wrong password and an unknown address, register then Check your email, verify with a token, forgot then the uniform answer, reset then sign-in, change-email confirm, and axe on each page at 390 and 1440 px.

#### 1.2 `/welcome` and the onboarding redirect

19. **Add** `src/lib/features/account/queries.ts`: `me`, `onboarding` and `preferences` queries on the account scope, each seeded from `load` (`seedFromLoad`) and invalidated through `keys.ts`.
20. **Add** `src/lib/features/account/AvatarPicker.svelte`: the platform set from `listAvatarOptions`, an upload for JPEG, PNG and WebP, and "Remove custom avatar". Choosing from the platform set calls `updateMe({ platform_avatar_slug })`; the upload is the multipart `POST /users/me/avatar`.
    - The file is checked for type and size (5 MB, D12) before it is sent, and the refusal says which limit failed; a 413 or 415 from the server shows the same messages. One flight, with an `AbortController` that is aborted on destroy.
    - Used by `/welcome` and `/account/profile`.
    - Done when the browser spec covers choosing, uploading a valid file, an oversize file, a wrong type, and removing, and passes axe.
21. **Add** `src/routes/(account)/welcome/+page.server.ts`: loads `getOnboarding`. When `completed_at` is set, it redirects to `/workspaces` (the guard already lets this page through for an unfinished user).
22. **Add** `src/routes/(account)/welcome/+page.svelte`.
    - Step `name`: a superforms form over the `PATCH /users/me` body (name 1 to 120) with `AvatarPicker` beside it; after the save the onboarding query is read again.
    - Step `connection`: a link to the new-connection form, shown only when `pageExists` finds it (D6); until then the step explains itself and Later stays available. It returns here after the form saves.
    - `Done`, shown when `complete` is true, calls `completeOnboarding`; a 409 `ONBOARDING_INCOMPLETE` goes to `detail.next_step`. `Later` leaves for `/workspaces` without calling it. Repeating Done is safe.
    - Done when the spec covers each step, a 409 landing on the step it names, and Later keeping `/welcome` for the next sign-in.
23. **Add** `e2e/welcome.e2e.ts`: an incomplete user lands on `/welcome` from sign-in, a 409 goes to `next_step`, Later leaves and the next sign-in returns, Done ends the first run.

#### 1.3 `/workspaces`

24. **Add** `getWorkspaceSlots` and `createWorkspace` to `src/lib/api/teams.ts` and `billing.ts` as the files' own wrappers, exported through the index, with `zCreateWorkspaceRequest` re-exported for the form.
25. **Add** `src/routes/(account)/workspaces/+page.server.ts`: loads `listWorkspaces` through `locals.session.client(ACCOUNT)`, and `src/lib/features/workspaces/{keys.ts,queries.ts}` seeded from it, with the scope in every key.
26. **Add** `src/lib/features/workspaces/WorkspaceList.svelte`: name, plan (`billing_tier`), role and subdomain for each workspace, inside `AsyncView` with an empty state that offers "New workspace". A role or tier from a newer server renders Unknown (C43).
27. **Add** `src/lib/features/workspaces/NewWorkspaceDialog.svelte`.
    - It reads `getWorkspaceSlots` first. With `workspace_slots_remaining === 0` it offers to buy a slot (a link to `/account/billing`, shown only when `pageExists` finds it) and sends nothing; otherwise a form over `zCreateWorkspaceRequest` calls `createWorkspace` through `createIntentMutation` with one idempotency key.
    - A 403 slot refusal from the server (a race with another tab) shows the same slot message and reads the slots again.
    - Success refreshes the workspace and slot queries and shows the new row.
    - Done when the spec covers a slot left, no slot, the race, a 422 name error and a duplicate submit (one request).
28. **Add** the Enter control to `WorkspaceList.svelte`, shown only when `pageExists("/w/[workspaceId]")` (D6). It calls `enterWorkspace(id)` and then goes to the workspace; a 403 removes the row from the cache and sets the `workspace_access_ended` notice.
    - Done when the browser spec (with the page set injected into `pageExists`) covers success, a 403 removal, and no Enter control when the page does not exist.
29. **Add** `e2e/workspaces.e2e.ts`: the list for the signed-in user, create with a slot, create with none, and axe at 390 and 1440 px.
30. **Restore** the two suites that Phase 0 left behind (`git show dd060e5:e2e/guards.e2e.ts` and `git show dd060e5:e2e/shell.e2e.ts`) and run them against `/workspaces`.
    - Keep each case whose area now has its page (signed out on `/workspaces`, incomplete onboarding, the shell at 1440, 900 and 390 px, axe). Remove each case that still has no page and record it under Deferred closures, so it comes back with its page and is not skipped.
    - Done when both files pass and the deferred list in this file names every removed case.

#### 1.4 Account profile, security, preferences, API keys

31. **Add** `src/routes/(account)/account/profile/+page.server.ts` and `+page.svelte`: display name over the `PATCH /users/me` body through `createIntentMutation`, and `AvatarPicker` from task 20. Controls are hidden or disabled by `can("account.profile")`. After a save the `me` query and the layout's `user` are refreshed so the header shows the new name.
32. **Add** `src/routes/(account)/account/security/+page.server.ts` and `+page.svelte`, with three form actions (D1) and two dialogs:
    - Change password: current (`old_password`), new (`new_password`) and a client-only confirmation, 8 to 128 characters. The action calls `changePassword` and stores the new pair with `storeAccountTokens` (D10, D11). The page says other devices were signed out. A 400 (same password) is a field error on the new password.
    - Change email: `current_password` (8 to 128) and `new_email` (up to 255); the action calls `requestEmailChange`. The page says a link went to the new address and the shown email does not change.
    - Sign out everywhere: `ConfirmDialog`; the action calls `logoutAll`, clears the local session whatever the answer (the refresh token is dead either way, D11) and goes to `/login`.
    - Each control follows `can("account.security")`. A wrong current password is a field error, not a session end.
    - Done when the spec covers each of the three, a 401 `Token has expired.` recovered once, and the impersonation blocker.
33. **Add** the delete-account dialog to the security page: `TypedConfirmDialog` with the account email as `expected` (exact, no trimming), `DELETE /users/me` through `deleteMe`, and afterwards the session cleared and `/login`.
    - The 409 (sole active owner of a workspace) carries no list in `openapi.json` or `users.md`, so the dialog names the blocking workspaces from `listWorkspaces` (rows whose `role` is `owner`) and says to transfer or delete them first, with a link when `pageExists`. A 409 with no owned row in the list shows the message without names.
    - `can("account.delete")` refuses it with an API key, a guest or an impersonation (the console never uses the first two).
    - Done when the spec covers the typed mismatch (button disabled), the 409 blocker, success, and a session that is cleared after 204.
34. **Add** `src/routes/(account)/account/preferences/+page.server.ts` and `+page.svelte`: `theme` (`light`, `dark`, `system`), `default_schema` (1 to 63 characters), `auto_save_queries`, `show_row_counts`, and the notification switches (`email`, `in_app`, `security_alerts`, `team_activity`, `schema_migrations`, `backup_alerts`, `billing_alerts`, `platform_updates`).
    - `query_limit` is response-only (D12), so the page has no control for it.
    - Submit sends only the changed keys, inside `updates` (nested `notifications` keys likewise), through `updatePreferences`; the button stays disabled with no change, so an empty `updates` is never sent.
    - Done when the spec shows only changed keys in the body and an unknown key from a newer server kept out of the form and out of the patch.
35. **Add** `src/lib/features/account/theme.svelte.ts`: applies `theme` from the preferences query with `setMode` or `resetMode` (`system` follows the OS), called from the root layout once the account session exists, and again after the preferences save. The preference wins over a stored local choice from the account menu, and the menu writes the preference when the person picks a theme there.
    - Done when the spec shows `system`, `light` and `dark` applied, and no flash change after a save.
36. **Add** `src/routes/(account)/account/api-keys/+page.server.ts` and `+page.svelte`: every active key (`ApiKeyItem`: `name`, `preview`, `scope`, `expires_at`, `last_used_at`, `workspace_id`) with the workspace it belongs to, whose name comes from `listWorkspaces` by `workspace_id` (Unknown for an id not in the list, since the item carries no name), a revoke `ConfirmDialog` naming the key and the workspace, and a note that keys are created in workspace settings (a link when `pageExists`). A key past `expires_at` stays in the list marked Expired and can still be revoked (the API keeps expired keys listed). A revoked key leaves the list, and a 404 on revoke removes it too (D13). No secret is ever shown here.
    - Done when the spec covers the empty list, a revoke, a 404 for a key already gone (removed, not an error), and the same key shown once.
37. **Add** `e2e/account.e2e.ts`: the four pages, with an edit saved on each, the delete-account typed confirmation (wrong text blocks, exact text enables), and axe at 390 and 1440 px.

#### 1.5 Notifications: bell, inbox tabs, paging, actions

38. **Add** `src/lib/features/notifications/keys.ts` and `queries.ts`: `unreadCount` on the account scope, and an infinite list keyed by the tab and filters (`unread_only`, `deleted`, `pinned`, `sort`, `workspace_id`, `kind`) with `offset` paging by `limit` and the `hasMore` of task 3.
39. **Add** `src/lib/features/notifications/kinds.ts`: the icon and tone for each `NotificationKind`, typed `satisfies Record<NotificationKind, …>` so a new kind fails `pnpm check`, and a neutral fallback for a kind from a newer server (account.md). Tone is never the only signal (C29).
40. **Add** `src/lib/features/notifications/actions.svelte.ts`: one `createIntentMutation` for each row action (read or unread, pin or unpin, archive, restore, delete permanently, empty archive, read all).
    - Each updates the cache at once and rolls back on failure, and each refreshes `unreadCount` when it settles.
    - Archive shows a toast for 5 seconds with Undo, which calls `restore`; the toast is gone when the page unmounts.
    - A 404 on any action removes the row without an error (D13). Restore and permanent delete are offered only on archived rows.
    - Controls follow `can("notifications.write")`.
    - Done when the spec covers a rollback, the undo, the undo after the 5 seconds (no control), and a duplicate press.
41. **Add** `src/lib/features/notifications/live.svelte.ts`: reads `unreadCount` on sign-in, on window focus, after every action (task 40), and when the workspace socket returns to `connected`. Listeners are added once and removed on destroy. It also reads the count when `ui_toast` arrives (through `dispatch`, task 37 of Phase 0).
    - Add the notifications keys to the `ui_toast` entry and to every migration, backup and billing event in `src/lib/features/realtime/invalidation.ts`, so those events refresh the count and the open list. The map stays `satisfies Record<WorkspaceEventName, …>`.
    - Done when the spec counts one listener after three mounts, none after destroy, and one refresh after a burst of events (the 250 ms debounce).
42. **Add** `src/lib/features/notifications/Bell.svelte` and mount it in `src/lib/features/shell/Header.svelte` when `pageExists("/(account)/notifications")`.
    - Hidden for a guest session (D13).
    - A badge with the unread count ("99+" above 99, hidden at 0) and an accessible name that includes it. A popover with the latest 10 (an `AsyncView`), "Mark all as read" and "View all".
    - A row marks itself read and goes to its `action_url` through `safeHref` (task 43).
    - Done when the browser spec covers loading, empty, error with Retry, a long list, keyboard use, focus return on close, and axe.
43. **Add** `safeHref(actionUrl)` to `src/lib/features/notifications/kinds.ts` (or its own file): returns the path only when it starts with a single `/` and holds no backslash (a browser reads `/\evil.test` as `//evil.test`) and no control character, and otherwise `null`, so a row with a hostile `action_url` is shown without a link.
44. **Add** `src/routes/(account)/notifications/+page.server.ts` and `+page.svelte`: the tabs All, Unread, Pinned and Archive (D8), the filters for workspace (from the workspace list) and kind, "N notifications" from `total` (Unknown when it is `null`), and "Load more" from `hasMore`. A row shows icon, title, body, time (`formatRelative`), read state and pin; click marks it read and follows `safeHref`.
    - The Pinned tab sends `pinned=true` and the Archive tab `deleted=only` (D8). The Archive tab offers "Delete permanently" per row and "Empty archive", both through `ConfirmDialog`.
    - Done when the spec covers each tab, paging to the last page, an unknown kind rendering, a row with no `action_url`, and a hostile `action_url` with no link.
45. **Record** three backend questions in `plan/rebuild/backend-questions.md`: whether `include_deleted=true` returns archived rows only or both, a `pinned` filter on `GET /notifications` (D8), and the `X-Total-Count` and `X-Has-More` headers, which `notifications.md` documents and `openapi.json` does not declare.
46. **Add** `e2e/notifications.e2e.ts`: the bell badge and popover, mark read, archive with Undo, the Archive tab with a permanent delete and Empty archive, paging past 50 rows, and axe at 390 and 1440 px.

#### Closing slices

47. **Correct** `plan/rebuild/account.md` for D2 (verify-email consumes on a click), D4 (Resend without carrying the address), D10 (verify-email returns a workspace-scoped token) and D12 (a 5 MB avatar limit, and `query_limit` is read-only), `plan/rebuild/pages.md` (task 1.3 "enter" closes with 2.1, and the restore of the guard and shell suites in 1.3), and `foundations.md` if the bell's place changed.
48. **Add** the e2e legs that were left out under Deferred closures to the plan's Phase 2 and 3 tasks (2.1 and 3.1), so each closes where its page is built.
49. **Run** `pnpm exec playwright test --trace off` once with `--repeat-each=2` on the five new e2e files to catch order and state leaks (the mock is shared).
50. **Add** a case to `src/lib/features/shell/nav.spec.ts` that every Phase 1 entry of the account sidebar (`workspaces`, `notifications`, `profile`, `security`, `preferences`, `api-keys`) now resolves to an existing page, and that `billing` stays hidden until its page exists.
51. **Update** the route ledger for the new pages and run `pnpm routes:check` (`scripts/check-route-ledger.mjs`), so every Phase 1 route is placed in `routes.md` with its operations.
52. **Run** `pnpm build` and `pnpm preview` once and sign in, register, and read `/workspaces` against the mock, because the form actions run only in the production build's server.
53. **Update** `plan/rebuild/pages.md` so tasks 1.1 to 1.5 point to this file and list their closing commit.
54. **Add** the German (`de`) text for every key the slices added, with no key in `en` that `de` lacks, and run `pnpm check:i18n`.

### Verification tasks

55. **Verify** that no Phase 1 request reaches `auth/*` through the proxy (tasks 1, 11 to 16, 32).
    - Check: `ALLOWED` in `proxy-allowlist.ts` is unchanged, every `auth/*` call is in a form action or `/api/session/*`, and no browser code calls `browserClient` for it.
    - Method: `trail grep "auth/"` and read each `+page.server.ts`.
56. **Verify** that a one-time token never survives in a URL, a log or Sentry (tasks 13, 15, 16, 17).
    - Check: the verify, reset and confirm tokens are read into state and removed with `history.replaceState`; no `console` call, `goto`, `localStorage` or Sentry call receives a token or a password; `Referrer-Policy` is set.
    - Method: read the three pages and `trail grep "token"` in the Phase 1 files.
57. **Verify** that credential answers never reveal whether an account exists (C11; tasks 11, 12, 14).
    - Check: login, register and forgot-password render the same markup for known and unknown addresses; the only distinction is the 403 `requires_verification`, which the API gives after the password is proved.
    - Method: trace each page's success and error branches to its messages.
58. **Verify** that `next` and `action_url` cannot redirect off the site (tasks 7, 10, 43).
    - Check: every `goto`, `redirect` and `href` fed by `next` or `action_url` passes `safeNext` or `safeHref`.
    - Method: `trail grep "next"` and `trail grep "action_url"`.
59. **Verify** that every account query and mutation names the account scope and that no workspace token is used (tasks 8, 19, 25, 38).
    - Check: every key starts with `scopeKey(ACCOUNT)`, and `keys.guard.spec.ts` covers the new folders.
    - Method: read each `keys.ts` and `queries.ts`.
60. **Verify** that impersonation and guests cannot reach a Phase 1 write (tasks 5, 6, 31 to 36, 40).
    - Check: each mutation control and each form action asks `can()` (or the server equivalent) before it sends, and the server action refuses an impersonation cookie without a request to the API. A 401 `Invalid current password.` must not end the session, and a 401 `User not found or inactive.` must.
    - Method: trace each control to `can.ts`, and each action to `locals.session.impersonation()`.
61. **Verify** that every form and row action has one flight and a visible failure (tasks 11, 12, 22, 27, 31 to 34, 40).
    - Check: a second press while pending sends nothing, the button shows the pending state, and the error is presented with `presentError` (a field error on its field, the rest on the form).
    - Method: read each submit path to `createIntentMutation` or the action's `fail()`.
62. **Verify** that every listener, timer and request started in tasks 20, 41 and 42 is torn down and does not start on the server (C18, C19).
    - Method: for each `addEventListener`, `subscribe`, `AbortController` and toast timer, trace it to its removal.

### Validation tasks

63. **Run** `pnpm exec vitest --run src/lib/api src/routes/api/v1` with the new cases for tasks 1 to 4.
    - Input: each auth, users and notifications wrapper; the paging headers present, absent and not numeric; `set-cookie` on a proxied answer.
    - Expected: the wrappers send the documented bodies, `total` and `hasMore` are parsed or `null`, `x-total-count` and `x-has-more` pass, `set-cookie` does not.
    - Validates: 1, 2, 3, 4, 55.
64. **Run** `pnpm exec vitest --run src/lib/domain/access src/lib/server`.
    - Input: the new `can()` rows for an account session, a guest and an impersonation; `safeNext` on `//evil.test`, `/\evil`, `https://evil.test`, `javascript:x` and `/workspaces?x=1`; `storeAccountTokens` with a workspace-scoped and an account-scoped pair.
    - Expected: allowed, hidden, disabled; the four hostile values give `null` and the path is kept; both pairs end as an account cookie.
    - Validates: 5, 6, 7, 9a, 58, 60.
65. **Run** `e2e/auth.e2e.ts`.
    - Input: wrong password and unknown address; register with a new and an existing address; verify with a good and a spent token; forgot with any address; reset with mismatched and matching passwords; change-email confirm.
    - Expected: one identical credential message; the same Check-your-email screen; a signed-in session and `/workspaces` (or `/welcome` for a new user); one uniform forgot answer; the mismatch blocked in the browser; the token absent from the address bar after load; axe clean.
    - Validates: 10 to 18, 56, 57.
66. **Run** `e2e/welcome.e2e.ts`.
    - Input: an incomplete user signs in; Done pressed early (409); Later; then Done after the steps are complete.
    - Expected: `/welcome` first; the page the 409 names; `/workspaces` with `/welcome` again at the next sign-in; the first run ends and `/welcome` redirects away.
    - Validates: 19 to 23.
67. **Run** `e2e/workspaces.e2e.ts` and the browser specs for tasks 27 and 28.
    - Input: create with a slot; create with none; a slot race (403); Enter on a workspace whose page exists and on one that returns 403.
    - Expected: the new row appears; the buy-a-slot message with no create request; the same message after the 403; the success path goes to the workspace; the 403 removes the row and sets the notice.
    - Validates: 24 to 29.
68. **Run** the restored `e2e/guards.e2e.ts` and `e2e/shell.e2e.ts` (task 30) against the real pages.
    - Expected: the kept cases pass at 1440, 900 and 390 px with axe, and the account menu spec "no staff link while the staff console has no page" still passes.
    - Validates: 30 and the Phase 0 closures 93 and 99 for the areas that now have pages.
69. **Run** `e2e/account.e2e.ts`.
    - Input: edit the name, change the password, request an email change, save a preference, revoke a key, and delete the account with wrong then exact text.
    - Expected: each saved and visible after reload; the password change replaces the session without signing this tab out; the email shown unchanged; the delete button disabled until the text matches exactly; `/login` after the delete.
    - Validates: 31 to 37, 60, 61.
70. **Run** `e2e/notifications.e2e.ts` and the browser specs for tasks 40 to 44.
    - Input: 120 rows with pinned, read, archived and unknown-kind rows; archive then Undo within 5 seconds and after; page to the last page; a row with a hostile `action_url`.
    - Expected: the badge matches the unread count; the row returns on Undo and not after 5 seconds; paging stops when `hasMore` is false; the hostile row has no link; unknown kind renders with the neutral icon.
    - Validates: 38 to 46, 58, 62.
71. **Run** the Phase 1 specs with `--sequence.shuffle`, and the five e2e files with `--repeat-each=2`.
    - Expected: green, with no open handles reported and no state carried between runs.
    - Validates: 49, 61, 62.
72. **Run** the preferences and theme specs (tasks 34 and 35) with a patch that holds only a changed key, an empty patch, and a theme change.
    - Expected: the body holds only the changed key, an empty patch is never sent, and the document theme changes at once.
    - Validates: 34, 35.
73. **Run** `pnpm build` then `pnpm test:e2e` for the whole Playwright suite against the production build.
    - Expected: green, which proves the form actions and the cookies work in the build and not only in dev.
    - Validates: 52 and every page task.
74. **Run** the whole suite: `pnpm check`, `pnpm lint`, `pnpm knip`, `pnpm test:unit`, `pnpm test:e2e`, `pnpm check:i18n`, `pnpm lint:i18n`, `pnpm api:check` and `pnpm routes:check`.
    - Expected: all green, and knip reports nothing unused.
    - Validates: every task.

Total: 55 slices, 8 verifications and 12 validations, 75 tasks.

### Deferred closures

These legs cannot pass until the page they need exists. Each is removed from the Phase 1 suites, not skipped, and added to the slice that builds the page (task 48).

| Leg                                                                                                | Needs                   | Closes in |
| -------------------------------------------------------------------------------------------------- | ----------------------- | --------- |
| Guard e2e: a non-member on `/w/<id>`, a malformed workspace id                                     | a page under `w/[ws]`   | 2.1       |
| Guard e2e: a missing connection redirects to the connections page with a notice                    | `/w/[ws]/connections`   | 3.1       |
| Guard e2e: a non-staff user on `/admin` gets 404; `/admin/support/session` without the cookie      | a page under `admin`    | Phase 10  |
| Shell e2e: the sidebar swaps on entering a connection; the slide panel is a bottom sheet at 390 px | a connection page       | 3.1       |
| `/workspaces` Enter e2e through the real page, and "last used workspace" after sign-in (D5)        | the workspace board     | 2.1       |
| `/welcome` connection step opens the new-connection form and returns (D6)                          | the connection form     | 3.x       |
| Account API keys: a link to workspace settings for creating a key                                  | workspace API keys page | 2.4       |

### As built

Phase 1 landed in `bf4a3d2` (1.1) and `849d285` (1.2 to 1.5), with the closing slices after. Where the build differs from the tasks above:

- **Task 7**: `safeNext` lives in `src/lib/features/auth/next.ts` with its spec, not in `guards.ts`, because the login page and its action share it.
- **Task 11**: the login form also has a named `login` action, so a form sent before the page's script loads signs in on the server and keeps `next`. Without it, an early submit posted to a page with no matching action. `e2e/auth.e2e.ts` covers it with JavaScript off.
- **Task 22**: Done is always shown. The API re-derives the steps and answers 409 with `next_step`, which focuses that step; hiding Done until `complete` would make that path reachable only in a race.
- **Task 24 and 27**: each create carries an `Idempotency-Key` (teams.md, 2026-11-23). When its answer is lost (no response, or a 5xx) the dialog says the outcome is unknown, locks the name and offers Try again once with the same key, so a retry returns the first workspace instead of spending a second slot. Enter repeats that attempt too. `409 IDEMPOTENCY_KEY_REUSED` has its own message.
- **Task 32**: the password and email forms start closed behind "Change password" and "Change email", each a native `<details>` so it opens without JavaScript; a form the server answered with an error renders open. Cancel drops the draft and returns focus to the opener; a finished change closes the form and shows its notice. The section titles became "Password" and "Email address".
- **Tasks 11 to 16 and 32**: superforms skips its browser check on a `novalidate` server-action form, so register, forgot, reset and the two security forms ran it only on the server. `checkBeforeSend` (`src/lib/features/forms/check-before-send.ts`) now runs it in `onSubmit`, and the form buttons keep focus on press (`keepFocus`) so a blur error cannot move them under the pointer. The e2e tests count POSTs and expect none for an invalid form.
- **Task 41**: the account area has no workspace socket, so the unread count refreshes on focus, on `online` and after each action there. In a workspace, socket events refresh it through `invalidation.ts`, which now names account-scoped targets.
- **Task 42**: the bell also shows in the workspace shell, and acts only when the person is not being viewed by staff (the workspace layout now returns `impersonating`).
- **Task 44**: every tab shows the first page's `X-Total-Count`, since the API counts with the tab's filters. The archive auto-paging that the first build needed is gone (D8).
- **Task 49 and 71**: the e2e mock keeps state per test behind `POST /__mock/reset`, and Playwright runs one worker, since two tests at once would reset each other's state.
- **Browser specs**: the component behaviour the tasks list (login, AvatarPicker, `/welcome`, the dialogs, the row actions, the bell) is covered by the e2e suites against the production build, plus unit specs for the pure parts (`preferencesPatch`, `avatarFileProblem`, `safeHref`, paging) and a browser spec for Enter (`list.svelte.spec.ts`).

### Solution archive

75. **Add** an entry to `.agents/resources/solution/` if building tasks 13 to 16 or 32 shows a token or a refresh that leaked across a redirect, a log or a scope (the same family as `auth-retry-refreshes-wrong-token-scope.md`), or if the tab filters (D8) proved wrong against the real API. Skip this task if neither happened.

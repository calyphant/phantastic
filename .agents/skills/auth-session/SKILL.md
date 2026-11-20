---
name: auth-session
description: Work on login, logout, token refresh, workspace entry, the `/api/session` routes, the `/api/v1` proxy and anything that touches cookies, bearer tokens or `hooks.server.ts`. Use when a request fails with 401 or 403, or when account and workspace tokens could be mixed.
---

# Auth and session

Read `src/docs/api/auth.md` and `teams.md`, then `.agents/resources/solution/auth-retry-refreshes-wrong-token-scope.md`.

## The model

- The API issues **account-scoped** tokens at login. A **workspace-scoped** token comes from `POST /auth/refresh` with a `workspace_id`. Account routes reject workspace tokens and workspace routes reject account tokens, both as a hard 403 (C5).
- `Scope` (`src/lib/api/scope.ts`) is `ACCOUNT` or `workspace(id)`. Every authenticated call names one.
- Cookies are set by the server only: `caly_account_access` (account), `caly_ws_<workspace id>` (one per workspace, at most five, so two tabs on two workspaces do not evict each other) and `caly_refresh`. All are httpOnly, `Secure` outside dev, `SameSite=Lax`. Browser code never reads or stores a token (C10).
- Next to each access token sits `caly_exp_<account|workspace id>`: the second it expires. The browser may read it. It is a time, not a secret, and lets the browser refresh ahead of expiry.
- A share-link guest is a third, weaker credential: `caly_guest_<workspace id>` (httpOnly), set by `POST /api/session/share` through `Session.openShareLink`. It is read-only access to one workspace, used only when the person has no token of their own for it; minting their own token deletes it. A refused guest session answers `401 guest_session_ended` and leaves the account session alone. `caly_share_<digest>` remembers which workspace a link was redeemed into, so reopening it resumes the session instead of consuming another use.
- `Session` (`src/lib/server/session.ts`) is created per request in `hooks.server.ts` as `locals.session`. It owns refresh, retry, sign in and sign out.

## Where each piece is

| Piece | File |
| --- | --- |
| Per-request session, refresh, retry | `src/lib/server/session.ts` |
| What a 401 means | `src/lib/server/auth-failure.ts` |
| Origin check, error responses | `src/lib/server/http.ts` |
| Browser allowlist for the proxy | `src/lib/server/proxy-allowlist.ts` |
| Sign in, sign out, workspace entry (browser side) | `src/lib/api/browser.ts` |
| The browser's refresh, one at a time across tabs | `src/lib/api/session-refresh.ts`, `src/lib/api/proxy-fetch.ts` |
| `POST /api/session/login`, `/logout`, `/refresh`, `/share` | `src/routes/api/session/*/+server.ts` |
| Token-attaching proxy | `src/routes/api/v1/[...path]/+server.ts` |
| Token-attaching WebSocket route | `src/routes/api/ws/[workspaceId]/+server.ts` |

## Rules

1. A request carries the token its scope needs. A workspace token is only sent for the workspace it was minted for (it carries a `workspace_id` claim). Never reuse one across workspaces (C5).
2. Refresh once. The retry is pinned to the token the refresh minted. Re-reading the cookie after a refresh of the other scope sends the stale token again (the archived bug).
3. Refreshes run one at a time, because a refresh rotates the single-use refresh token and a replayed one bumps `user_auth_version`, which revokes the whole session (C14).
   - `Session` is per request, so inside one request parallel callers share one refresh. That is all a server `load` needs (`fetchFor(scope)`, mode `refresh`).
   - Browser calls arrive as separate requests that cannot see each other, so the `/api/v1` proxy never refreshes (`fetchFor(scope, "defer")`). With no usable token it answers `401 token_refresh_required`. The browser then calls `POST /api/session/refresh` while holding a Web Lock shared by every tab (`refreshSession`), and sends the call again once. The endpoint spends nothing when another tab already renewed the token (`Session.ensure`).
   - The browser also refreshes before a call when `caly_exp_*` shows under 120 seconds left, and when a tab comes back into view (`keepSessionFresh`), so a navigation rarely finds a stale token.
   - Entering a workspace is the same call with a `workspace_id` (`enterWorkspace`).
   **Open risk:** a server `load` still refreshes outside the browser lock. If it meets a stale token at the same moment as a browser refresh, one of them replays. The window is small but not zero; closing it needs a short reuse grace window on the backend's refresh route.
4. Read the 401 detail before refreshing (C6):

   | Detail | Action |
   | --- | --- |
   | `Token has expired.` | refresh once, retry with the minted token |
   | `Token has been revoked.` | clear every cookie, sign in again, no refresh |
   | `Workspace token has been revoked.` | refresh with the same `workspace_id`; if that fails, clear and sign in again |
   | `Refresh token has been revoked.` | clear every cookie, sign in again |
   | any `401` from `POST /auth/refresh` itself | the refresh token is spent: clear every cookie, sign in again (a `403` there is about the workspace and keeps the session) |

   The strings are matched in one place (`auth-failure.ts`). When the backend exposes stable codes, match those there and nowhere else.
5. After the session ends the proxy answers `401` with `code: "session_ended"`. The browser wrapper tells the UI (`onSessionEnded`), which clears the query cache, workspace state and timers.
6. Staff API routes need an account-scoped token plus the platform role. Never gate them in the UI only (C7).
7. Login failures show one message for every cause (C11).
8. JSON endpoints under `/api/session` and writes through `/api/v1` check `Origin` (`sameOrigin`). SvelteKit's own CSRF check covers form posts only.
9. A redirect target (`next`) is a same-origin relative path. Validate it before use.
10. Never log or send to Sentry a token, refresh token or API key (C8). `Sentry.setUser` takes the internal id only. `src/lib/sentry-scrub.ts` enforces this for every event, breadcrumb and trace in both Sentry clients: it removes request payloads, cookies, credentials and query strings, and redacts share and invite tokens in paths. Add a new secret-bearing path segment there.
11. Workers runtime: no Node-only crypto, use Web Crypto (C22).
12. A new proxy prefix is added to the allowlist only when a screen needs the route. `auth/*` and `internal/*` are never proxied.

## Checklist for a change

- Which scope does each touched route need, and does the call site pass it?
- What happens on each row of the 401 table? `src/lib/server/session.spec.ts` is the home for these tests.
- After logout or `session_ended`, are the query cache, workspace stores and timers cleared?
- Does any new browser-facing server route spend the refresh token? It must not: use `defer` or `ensure`.
- Does the proxy still reject cross-site writes and unlisted paths?

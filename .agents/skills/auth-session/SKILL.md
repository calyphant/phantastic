---
name: auth-session
description: Work on login, logout, token refresh, workspace entry, route guards and anything that touches cookies, bearer tokens, `hooks.server.ts` or `src/lib/utils/auth-*`. Use when a request fails with 401 or 403, or when account and workspace tokens could be mixed.
---

# Auth and session

Read `src/docs/api/auth.md` first, then `.agents/resources/solution/auth-retry-refreshes-wrong-token-scope.md`.

## The model

- The API issues **account-scoped** tokens by default. A **workspace-scoped** token is requested by calling refresh with a `workspace_id`. Account routes reject workspace tokens and workspace routes reject account tokens, both as a hard 403 (C5).
- Cookies: `caly_account_access` (account), `caly_access` (current workspace), `caly_refresh`, `caly_remember`. `hooks.server.ts` reads them, decodes claims with `src/lib/utils/jwt.ts`, fills `event.locals`, and refreshes when no valid access token is left.
- `src/lib/utils/api-auth-failure.ts` builds the default `onAuthFailure` for the client. `src/lib/utils/auth-failure.ts` decides whether a status counts as recoverable.

## Rules

1. A request carries the token its route needs. Never reuse a workspace token against another workspace (C5).
2. Refresh once. The retry is pinned to the token the refresh minted; re-reading the cookie after a refresh of the other scope sends the stale token again (that is the archived bug).
3. Read the 401 detail before refreshing (C6):

   | Detail | Action |
   | --- | --- |
   | `Token has expired.` | refresh once |
   | `Token has been revoked.` | clear tokens, full re-login, no refresh |
   | `Workspace token has been revoked.` | refresh with the same `workspace_id`; if that fails, full re-login |
   | `Refresh token has been revoked.` | full re-login |

4. Parallel requests share one in-flight refresh. Look at `auth-refresh-timer.ts` and `auth-refresh-schedule.ts` before adding another timer.
5. Staff routes (`/admin/*`) need an account-scoped token plus the platform role. Never gate them in the UI only (C7).
6. Login failures show one message for every cause (C11).
7. Never log or send to Sentry a token, refresh token or API key (C8). Sentry `setUser` takes the internal id only.
8. New cookie code sets `Secure` on https and `SameSite=Lax`, and `httpOnly` wherever no browser code reads the value (C10). Do not add a new place that reads a token in the browser.

## Checklist for a change

- Which scope does each touched route need, and does the call site pass it?
- What happens on each row of the table above? Is there a test (`scripts/auth-session-recovery.test.ts` is the home for these)?
- After logout, are the query cache, workspace stores and timers cleared?

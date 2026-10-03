---
name: auth-retry-refreshes-wrong-token-scope
description: persistent 401 after refresh that only re-entering via the picker heals, because the recovery path refreshes the account token while the failing request needs the workspace token
tags: 401, auth, refresh, token, scope, workspace, account, retry, cookie, sveltekit
---

## Symptom

A workspace-scoped page shows its load error ("Couldn't load workspace data")
and a full-page refresh shows the same error again. Navigating back to the
picker (`/workspaces`) and re-entering the workspace fixes it until the next
token expiry.

## Root cause

Two scope mismatches compound, both invisible from reading any one file:

1. The default `onAuthFailure` handler refreshes the **account** token first
   and returns it. The account refresh succeeds, so the workspace refresh
   below it never runs — the workspace cookie (`caly_access`) stays expired.
2. The `ApiClient` retry discards the returned token and re-reads the token
   via `getAccessToken()`, which reads the still-stale workspace cookie. The
   retry resends the same expired token, gets a second 401, and the `_retried`
   guard surfaces the failure.

Server-side rendering masks it further: `hooks.server.ts` refreshes without a
workspace id (account token only), so the layout server load — which uses the
account token — succeeds and the shell renders around the failing
client-side fetch.

## Fix

- Refresh the **workspace** scope first when an active workspace id is set;
  fall back to the account refresh otherwise (`api-auth-failure.ts`).
- Retry with the freshly minted token explicitly (`token: newToken`) instead
  of re-reading the getter, pinning the retry to the scope that was actually
  refreshed (`api/client.ts`).
- Clear the module-global active workspace id when leaving the workspace
  layout, so account pages don't inherit a stale workspace scope.

## Where it recurs

- Any page whose `getAccessToken` getter reads one cookie while its recovery
  handler refreshes another (e.g. `readAccountAccessToken() ?? readAccessToken()`
  getters paired with workspace-only or account-only refresh handlers).
- Custom `onAuthFailure`/`onUnauthorized` handlers (workspaces picker,
  notifications store) that refresh a single scope — check the getter and the
  handler agree on scope.
- SSR paths that mint one scope's token and leave the other cookie stale;
  client recovery must cover the stale scope, not just the fresh one.

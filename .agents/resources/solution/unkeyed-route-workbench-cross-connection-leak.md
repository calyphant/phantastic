---
name: unkeyed-route-workbench-cross-connection-leak
description: switching connections reuses drafts, confirm tokens, SQL, or panel state from the previous connection → SvelteKit reuses the route component when only [connectionId] changes
tags: connectionId, SvelteKit, key, cross-connection, QueryDraftStore, AiPanel, SqlWorkbench
---

## Symptom

Navigating directly from `/w/[ws]/c/conn-a/query` to `/w/[ws]/c/conn-b/query` (or opening the shared `AiPanel` across connections) leaves the previous connection's tabs, pending confirmation token, active SQL, or in-flight results visible and can submit a confirm token or draft minted for `conn-a` against `conn-b`.

## Root cause

SvelteKit reuses mounted route and layout components when only dynamic route parameters change. A component that initializes `new QueryDraftStore(workspaceId, connectionId)` or local `$state` once at construction while reading `connectionId` reactively inside closures ends up holding `conn-a`'s draft/token/preview state while sending requests to `conn-b`.

## Fix

Wrap connection-scoped stateful workbenches and panels in `{#key connectionId}` at the route/layout boundary (`src/routes/w/[workspaceId]/c/[connectionId]/query/+page.svelte` for `SqlWorkbench` and `src/routes/w/[workspaceId]/c/[connectionId]/+layout.svelte` for `AiPanel`). That forces a clean teardown (aborting in-flight requests and clearing confirm holds) and fresh initialization for the new connection.

## Where it recurs

- `src/routes/w/[workspaceId]/c/[connectionId]/query/+page.svelte`
- `src/routes/w/[workspaceId]/c/[connectionId]/+layout.svelte`
- Any route component under `[workspaceId]` or `[connectionId]` that initializes stateful stores or confirm dialogs at setup time.

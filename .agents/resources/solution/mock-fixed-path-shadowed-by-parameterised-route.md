---
name: mock-fixed-path-shadowed-by-parameterised-route
description: a mock endpoint under a fixed path 404s because an earlier MSW handler's parameterised route matches the fixed segment first
tags: msw, mock-api, handler order, route collision, CONNECTION_NOT_FOUND, 404
---

## Symptom

A new mock endpoint under a fixed path returns 404 with a code that belongs to a
different endpoint — e.g. `GET /api/v1/migrations/environments` answered
`404 CONNECTION_NOT_FOUND`, and the page showed "This connection no longer exists."
even though the handler for the environments list existed and answered 200 when
called directly. The same failure hits every verb on the fixed path, not just GET.

## Root cause

MSW matches handlers in registration order, and a parameterised route matches a
fixed segment. The migration list handler is `GET /api/v1/migrations/:connection_id`,
so `/api/v1/migrations/environments` matches it with `connection_id = "environments"`,
and its `connectionOf` lookup 404s before the environments handler is ever tried.
The same collision exists for any fixed sub-path of a parameterised route:
`/migrations/promotion-runs/{id}` against `/migrations/{connection_id}/{migration_id}`,
and `POST /migrations/environments` against `POST /migrations/{connection_id}`.
The real API does not have this problem — SvelteKit and the backend route fixed
segments before parameters — so the symptom only appears against the mock, which
makes it look like the app or the backend is wrong.

## Fix

Register the fixed-path handlers before the parameterised ones in
`e2e/mock-api/handlers.ts`, with a comment saying why the order matters:

```ts
...promotionHandlers({ claimsOf, unauthorized }),
// After the promotion handlers, so `/migrations/environments` and
// `/migrations/promotion-runs/{id}` are not read as a connection id (task 64).
...migrationHandlers({ claimsOf, unauthorized }),
```

Verify with a direct curl against the mock server, not just through the app:
a 404 `CONNECTION_NOT_FOUND` on a fixed path means a parameterised handler caught
it first.

## Where it recurs

- Any new route under `/api/v1/migrations/` whose first segment is a fixed word
  (`environments`, `promotion-runs`, `governance`, …) — it must be registered
  before `migrationHandlers`, or it is silently swallowed by the list/get-migration
  routes.
- The same shape in the app itself: SvelteKit routes with a fixed segment under a
  `[param]` folder need the fixed route to win (the migrations layout guards the
  connection id with a UUID check for the same reason — see D9).

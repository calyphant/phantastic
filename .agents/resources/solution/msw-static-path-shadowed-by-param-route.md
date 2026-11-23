---
name: msw-static-path-shadowed-by-param-route
description: a mocked call to a fixed path such as DELETE /notifications/trash returns another route's answer (undefined data, a 404) → an earlier msw handler with a path parameter, DELETE /notifications/{id}, matched it first
tags: msw, mock, handler order, route, path parameter, trash, 404, undefined, e2e, vitest
---

**Symptom.** `emptyTrash(client)` resolved to `undefined` in a spec, and "Empty archive" in e2e
removed nothing, while every per-row action worked.

**Root cause.** msw tries handlers in the order they are registered and stops at the first match.
`DELETE /api/v1/notifications/:notification_id` matches `/api/v1/notifications/trash` with
`notification_id = "trash"`, so the per-row archive handler answered the empty-trash call. The real
API defines the fixed route first; the mock listed them the other way round.

**Fix.** Register the handler for the fixed path before the one with a parameter, with a comment
saying why (`e2e/mock-api/handlers.ts`, `src/lib/api/account-wrappers.spec.ts`).

**Where it recurs.** Any route family with a fixed segment beside a parameter: `/notifications/read-all`
next to `/notifications/{id}/read`, `/users/me` next to `/users/{id}`, `/connections/summary` next
to `/connections/{id}`. Check the order whenever a mocked fixed path answers like its sibling. It recurred in Phase 2: `GET /connections/summary` answered `404 CONNECTION_NOT_FOUND` on the board
until the workspace handlers were spread ahead of `getConnection` in `e2e/mock-api/handlers.ts`.

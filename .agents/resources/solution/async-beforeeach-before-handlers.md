---
name: async-beforeeach-before-handlers
description: a browser spec fails with "Unhandled request(s)" for a read its own handlers answer, in one test only → an awaited step in beforeEach ran before worker.use, and the previous test's still-mounted fixture fetched in that gap
tags: msw, unhandled request, beforeEach, vitest browser, page.viewport, resize, refetch, session refresh, flaky spec
---

## Symptom

`structure.svelte.spec.ts` failed one test with `Unhandled request(s)` for
`GET /tables/{id}/sensitive-columns` or `POST /api/session/refresh`, both of which `beforeEach`
installs. Run alone, the test passed; logging every request inside the test body showed none
unhandled.

## Root cause

`beforeEach` awaited `page.viewport(1280, 800)` first and called `worker.use(...)` after.
`vitest-browser-svelte` unmounts the previous test's component only at the next `render`, so the
previous fixture (its `QueryClient` and queries) was alive during the await, after
`worker.setup.ts` had reset the handlers. The resize woke its queries, they fetched with no
handler, and the 401 path asked for a session refresh, also with no handler. The report lands on
the following test.

## Fix

Install handlers before any awaited step in `beforeEach` (`worker.use(...)` first, then
`await page.viewport(...)`). The same holds for any await there: a timer, a `tick`, an import.

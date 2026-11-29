---
name: e2e-mock-socket-survives-reset
description: an e2e realtime test that waits for "socket open" then emits a frame times out about one run in a hundred in a multi-file run, never alone → the previous test's socket is still in the mock's hub, so the wait passes before this page connects and the frame goes to the old page
tags: playwright, e2e, flaky, websocket, socket, mock, reset, emit, realtime, stale peer, repeat-each
---

**Symptom.** "a lifecycle event refreshes the open connection at once" (`e2e/realtime.e2e.ts`)
failed at `toHaveCount(0, { timeout: 5_000 })` on `baseline-panel`: once in 150 runs of the five
connection files with `--repeat-each 2`, and never when the file ran alone. `workers: 1` was set
and nothing else was running. The trace showed `GET /__mock/ws/{id}` answering `open > 0` at
12.682, this page's own socket upgrading at 12.683, the emit at 12.688, and no
`GET /connections/{id}` after it.

**Root cause.** `e2e/mock-api/socket-hub.ts` keeps its peers in a module-level `Set` that
`POST /__mock/reset` did not touch. A socket from the previous test's page stays in the set until
its TCP close reaches the mock, which can be after the next test has reset and navigated. The
test's `socketOpen` wait counts every peer of the workspace, so it passed on the old peer, and
`emit` wrote the frame to that peer only. The new page never heard the event, and the fallback
poll (30 s) was past the 5 s wait.

**Fix.** `dropAll()` in `socket-hub.ts` destroys every peer and clears the set, and the
`/__mock/reset` handler in `e2e/mock-api/handlers.ts` calls it after `resetState()`. A test's
"socket open" now means its own page's socket. Raising the timeout would only have hidden it: the
frame was lost, not late. After the fix, 225 of 225 passed for the five files with
`--repeat-each 3`, and 80 of 80 for `realtime.e2e.ts` with `--repeat-each 20`.

**Where it recurs.** Any long-lived connection a mock holds across tests (sockets, SSE streams,
held-open long polls): reset must end them as well as the data. Any wait that counts connections
by workspace rather than by the current page has the same hole.

---
name: e2e-parallel-workers-share-mock-state
description: an e2e test that writes (archive, create, delete) fails about one run in two under --repeat-each, with a 404 or a missing toast → two Playwright workers reset and edit the one stateful mock at once
tags: playwright, e2e, flaky, workers, parallel, mock, msw, state, reset, repeat-each, 404
---

**Symptom.** "archive with Undo puts the row back" timed out waiting for the Undo button about one
run in two under `--repeat-each`. The trace showed `DELETE /notifications/n-010` answered 404,
although every test starts with `POST /__mock/reset`.

**Root cause.** `e2e/mock-api` keeps state in one Node process (accounts, workspaces,
notifications) so a write is visible to the next read. Playwright runs tests in several workers by
default; two copies of the test reset the mock and archived the same row within milliseconds, so
the second archive found it archived already and the API answered 404, which the console treats
as "gone" (D13) and shows no Undo for. The mock's request log (`MOCK_LOG=1`) showed two resets and
two logins side by side.

**Fix.** `workers: 1` in `playwright.config.ts`, with a comment saying why. Each test still resets
the mock in `beforeEach` (`resetMock` in `e2e/fixtures/session.ts`). Per-worker mocks would allow
parallel runs again, but would need one mock port per worker and a build per port, since the build
bakes `VITE_API_URL` in.

**Where it recurs.** Any shared backend double in e2e: a mock with state, a seeded database, a
fixture file the tests write. If tests are made parallel again, give each worker its own state
first.

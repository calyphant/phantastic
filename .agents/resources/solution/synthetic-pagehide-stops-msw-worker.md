---
name: synthetic-pagehide-stops-msw-worker
description: browser specs after one that dispatched `pagehide` on window fail with unhandled or "unknown" API answers → msw's worker client also listens to pagehide and stops mocking
tags: msw, pagehide, beforeunload, service worker, keepalive, vitest browser, shuffle, test leak
---

**Symptom.** In a Vitest browser spec file, every test that runs after one that did `window.dispatchEvent(new Event("pagehide"))` fails: requests are no longer answered by the msw handlers (claims come back as an unknown failure), and the order decides which tests fail, so `--sequence.shuffle` fails differently each run. Separately, a `keepalive: true` request is never seen by any msw handler at all.

**Root cause.** The msw browser worker's client listens for page lifecycle events on `window`; a synthetic `pagehide` tells it the page is going away and it stops forwarding requests to the handlers for the rest of the file. Chromium also never hands a `keepalive` request to a service worker, so msw cannot observe one in the browser project.

**Fix.** Never dispatch `pagehide` (or `beforeunload`) on `window` in a browser spec. Capture the code's own listener with `vi.spyOn(window, "addEventListener")` and call it directly, and check teardown with a `removeEventListener` spy (`src/lib/features/tables/row-lock.svelte.spec.ts`). Prove the `keepalive` flag at the API layer with a client whose `fetch` records the `Request` (`src/lib/api/tables.spec.ts`).

**Where it recurs.** Any spec of a `pagehide` or `beforeunload` path: the workspace socket's release, the connection heartbeat, unsaved-changes guards. Also: a test that leaves a lock or socket held lets its async cleanup request land in the next test's handlers, so release explicitly before the test ends.

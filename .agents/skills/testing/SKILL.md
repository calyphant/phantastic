---
name: testing
description: Write and run tests for the console. Use when adding features, fixing bugs, or asked to test. Covers Vitest (browser and server projects), `.svelte.ts` rune modules, msw API mocking, Playwright e2e and axe checks.
---

# Testing

## Where tests go

| Kind | File | Runner |
| --- | --- | --- |
| Svelte component | `Foo.svelte.spec.ts` next to it | Vitest `client` project (real Chromium via `vitest-browser-svelte`) |
| Pure logic, server code, API wrappers, rune modules | `foo.spec.ts` next to it | Vitest `server` project (node) |
| User flows | `e2e/*.e2e.ts` | Playwright against a production build |

The e2e mock (`e2e/mock-api`) also serves the workspace socket (`socket-hub.ts`): `POST /__mock/ws/emit` pushes a frame through the bridge, `POST /__mock/ws/close` closes with a code, and `GET /__mock/ws/{workspaceId}` reads the open count and what the browser sent. `e2e/realtime.e2e.ts` shows the pattern: wait for `open > 0` before emitting.

Commands: `pnpm test:unit`, `pnpm test:e2e`, `pnpm test`; `pnpm exec vitest --run <paths>` for a subset. Every test has an assertion (`requireAssertions` is on).

## Practices

- A bug fix starts with a failing test that reproduces it (C35).
- Test the state machine, not the pixels: feed a store or function responses and assert blockers, status mapping and teardown.
- An exhaustive status mapping gets a test per status plus the unknown fallback (A6).
- Mock at the network boundary: a fake `fetch`, or `msw` handlers shaped by the generated types and the examples in `openapi.json`, so mocks cannot drift from the schema. Do not mock the module under test or the generated client.
- Tighten stubs to the schema. A stub that accepts what the API would refuse hides bugs (`client-validation-weaker-than-api-limits`).
- Auth: cover each row of the 401 table in `src/lib/server/session.spec.ts` (`auth-session`). Never assert on token values in the browser.
- Streams: fake the reader and feed split frames, CRLF frames and an abort mid-frame. Assert teardown ran and a second subscription did not double-deliver (`realtime-streams`).
- Components: query by role and accessible name, not CSS classes. A component containing `superForm` needs `applyAction: false` in tests (`superforms-spa-form-defaults-and-blur-validation`).
- Do not skip, weaken or delete a test to get green.
- Navigation lists held as data get a test that every link resolves (`nav-links-to-pages-that-do-not-exist`).

## Run order

Run heavy commands one at a time: `pnpm check`, `pnpm lint`, `pnpm knip`, Vitest, then e2e alone (`e2e-run-disturbed-by-concurrent-commands`).

## Environment note

The Vitest `client` project and Playwright need Chromium. In a sandbox with a pre-installed browser, set `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium` and pass `--trace off` to Playwright.

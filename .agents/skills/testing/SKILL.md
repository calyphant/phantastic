---
name: testing
description: Write and run tests for phantastic. Use when adding features, fixing bugs, or asked to test. Covers Vitest unit tests, `.svelte.ts` rune modules, the scripted API contract checks in `scripts/`, and Playwright.
---

# Testing

## Where tests go

| Kind | File | Runner |
| --- | --- | --- |
| Pure logic, domain, viewmodels, utils | `foo.test.ts` next to the code | Vitest (`vitest.config.ts`, `src/**/*.test.ts`) |
| Rune modules (`*.svelte.ts` stores) | `foo.test.ts` next to the store | Vitest with the Svelte plugin (already in `vitest.config.ts`) |
| API contract of one route | `scripts/test-<domain>-<route>-contract.mjs` | `vite-node`, also run by `scripts/contracts.test.mjs` |
| Redirect table | `scripts/check-redirects.mjs` | `pnpm test:redirects` |
| User flows | Playwright `e2e/*.e2e.ts` (add when a flow needs a real browser) | `playwright` is installed |

Commands: `pnpm test` runs the chain of domain scripts. Prefer `pnpm exec vitest --run <paths>` for the files you changed, then the full set before finishing.

## Practices

- A bug fix starts with a failing test that reproduces it (C35).
- Test the state machine, not the pixels: a store test feeds responses and asserts blockers, status mapping and teardown (`detail-state.test.ts`, `series-state.test.ts` are the model).
- Assert on every status in an exhaustive mapping, including the unknown fallback (A6).
- Streams: fake the reader with split, CRLF and aborted frames (`realtime-streams`).
- Auth: cover each row of the 401 table (`auth-session`).
- Mock at the network boundary (a fake `fetch` returning the documented shape). Do not mock the API module under test.
- Every test has an assertion. Do not skip or weaken a test to get green.
- Scripts that read docs or routes break when files move: update them in the same commit.

## Environment note

Vitest needs no browser. Playwright uses the pre-installed Chromium (`/opt/pw-browsers/chromium`); pass `--trace off`.

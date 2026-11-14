---
name: e2e-run-disturbed-by-concurrent-commands
description: part-way through a Playwright run many unrelated tests start failing with 30 second timeouts and "Broken pipe" lines from workerd → other heavy commands (pnpm check, vitest, knip, lint, a second build) ran in the same checkout
tags: e2e, playwright, flaky, timeout, workerd, broken pipe, pnpm check, vitest, concurrent, build, preview, cpu
---

# One checkout, one heavy job at a time

## Symptom

Dozens of unrelated e2e tests time out after 30 seconds, and the preview server logs `Broken pipe` from workerd. The failures start part-way through a run and touch pages nobody changed. Re-running the same tests alone passes.

## Root cause

Playwright's web server builds the app and serves it with `wrangler`/`workerd` from this checkout. While it runs, `pnpm check` regenerates `.svelte-kit` and `src/paraglide`, a full Vitest run starts browsers, and `knip` or a second build compete for the CPU and rewrite the files the preview serves. The result is timeouts and dropped connections, not product bugs.

## Fix

- Run the e2e suite alone, with nothing else started in the checkout, until it finishes. Run it in the background and wait for it to end before starting anything else.
- Run `pnpm check`, `pnpm lint`, `pnpm knip` and Vitest first, one at a time, then e2e.
- Before a run, check that nothing already listens on the preview port (`ss -ltnp | grep 4173`) and stop a stale `wrangler pages dev` or `workerd`, or the run tests an old build.
- Report timeouts only after re-running the failing files alone.

## Where it recurs

- Any long job in this checkout: a second `pnpm build`, `vitest --browser`, `svelte-check`.
- A review that runs the whole gate in parallel to save time.

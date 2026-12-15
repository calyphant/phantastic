---
name: e2e-test-timeout-starves-topass-loop
description: an e2e test fails inside a toPass loop that never reaches its target, while the same steps pass by hand → the test's own 30 s timeout fires first and the loop only gets the seconds the preamble left it
tags: playwright, e2e, toPass, test timeout, test.setTimeout, tab order, keyboard, flaky, focus, axe
---

## Symptom

`expect(locator).toBeFocused() failed` inside a `toPass({ timeout: 10_000 })` loop, with the
call log adding `Test timeout of 30000ms exceeded` at the `toPass` line. The loop presses Tab
until a button gains focus; in isolation the same loop also fails after only ~5 attempts in
~2.4 s, although the button is enabled and a manual Tab trace reaches it on the 7th press. The
obvious reading — a broken tab order or a disabled control — is wrong.

## Root cause

Two timeouts race, and the shorter one wins silently. The `toPass` timeout (10 s) is the
polling budget, but the test timeout (Playwright's 30 s default, nothing in
`playwright.config.ts` raises it) counts from the start of the test, preamble included. This
test's preamble — navigating several Schema pages with an axe check on each — takes ~29 s on a
loaded machine, so the loop starts with ~1–3 s of test time left. `toPass` polls with growing
intervals (100, 250, 500, 1000 ms), so in that time it manages ~5 Tab presses; the target
needs 7. The test timeout fires mid-loop and Playwright reports the last `toBeFocused`
failure, which looks like a focus bug. A probe with an always-failing inner expect proves the
mechanism: it also stops after 5 attempts in ~2.3 s, and the identical loop passes once the
test timeout is raised.

## Fix

Raise the test's own budget, not the loop's: `test.setTimeout(60_000)` at the top of the test,
with a comment naming the measured preamble cost and the seven Tabs the loop needs. Do not
shrink the preamble (it is the test's purpose) and do not replace the loop with a plain
Tab-and-check loop just to fit the default budget — the `toPass` intervals are what make the
loop tolerate slow focus moves, and the test takes ~32 s even when healthy, so it needs the
headroom on any loaded machine.

## Where it recurs

Any e2e test whose preamble (axe runs, navigations, seeding) approaches the 30 s default and
ends in a polling loop: `schema-viewports.e2e.ts` is the instance. Suspect it whenever a
`toPass`/`poll` failure carries a `Test timeout of 30000ms exceeded` in the same frame, or
when a loop fails after suspiciously few attempts in isolation. Check the test's total
duration in the reporter: a test that takes ~30 s is out of budget, not out of patience.

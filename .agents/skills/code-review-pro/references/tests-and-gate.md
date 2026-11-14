# Lens: tests and the gate

Rules: C35, C36. Skill: `testing`.

Check:
- A bug fix has a test that fails without the fix. A new state module has a `*.spec.ts` beside it.
- An exhaustive mapping has a test per status plus the unknown fallback.
- Streams and pollers have a teardown test.
- A route or nav change comes with the test that its links still resolve.
- No skipped, weakened or deleted test to reach green. Report it if the diff does that.
- The gate commands in the report say passed, failed (with names) or not run (with why).

Do not flag: a pure move or rename with no behaviour change.

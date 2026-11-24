---
name: fixture-date-expires-with-the-clock
description: e2e or specs that passed yesterday fail today with no code change → a fixture holds a fixed timestamp (expires_at, valid_until) that the clock has now passed, and the code correctly treats it as over
tags: fixture, date, time, clock, expires_at, expiry, flaky, e2e, banner, Date.now, time bomb, support access
---

**Symptom.** Both banner tests in `e2e/support-access.e2e.ts` failed on every run with
`getByText(/Calyphant support has access until .../)` not found, although nothing in the banner,
the layout or the mock had changed since they last passed. The page looked like the banner was
broken.

**Root cause.** `grantsFor` in `src/lib/testing/api/fixtures/teams.ts` gave the active grant
`expires_at: "2026-11-23T20:00:00Z"`. `WorkspaceSupportBanner` hides a grant whose end has passed
(`Date.parse(g.expires_at) > Date.now()`), which is right. Once the real clock passed that
instant, the fixture stopped describing a live grant and the code did exactly what it should.
Reading the code finds nothing wrong, and the tests start failing on a date, not on a commit.

**Fix.** Date every fixture value whose meaning depends on "now" relative to `Date.now()` when the
fixture is built, for example `const hours = (n) => new Date(Date.now() + n * 3_600_000).toISOString()`,
then `expires_at: hours(12)`. Keep fixed dates only for values that are history (an expired or
revoked grant, a `created_at`), and for tests that freeze the clock with `vi.useFakeTimers()` or
Playwright's `page.clock`.

**Where it recurs.** Any fixture field compared with the current time: `expires_at` on grants,
share links, invites and API keys; sessions and token expiry; apply windows and locks;
`retry_after`; "is overdue" or "is recent" checks. When a test fails with no diff since its last
green run, compare the fixture's timestamps with `date -u` before debugging the component.

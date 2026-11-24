---
name: first-page-read-as-whole-list
description: a page says "all X conform", "none found" or a count that is too low for a large workspace → it judged the first page of a paginated list as the whole list and ignored `total`
tags: pagination, page, total, limit, offset, first page, conformance, security policy, empty state, partial, unknown, C43, C3
---

**Symptom.** Found in review on `settings/security`: under each policy toggle the page lists the
connections that would not meet it, and says "Every connection already meets it." when that list
is empty. A workspace with 150 connections, whose non-conforming ones are past the first 100, is
told everything conforms.

**Root cause.** The page read `listConnections(client, { limit: 100 })`, shared with the board as
`BOARD_CONNECTIONS`, and filtered `connections.data.items`. `PaginatedResponseConnectionResponse`
also carries `total`, which nothing read. With 100 connections or fewer every test and fixture
passes, so reading the code once finds nothing wrong: the filter is right, but only for the rows it
was given. An empty filter result over a partial read was shown as a fact (C43: show what was not
read as unknown).

**Fix.** Carry the total with any claim made from one page. `conformance(page, fails)` in
`src/lib/features/workspace/settings/conformance.ts` returns `{ failing, checked, total, complete }`
(`complete` is `checked >= total`). The page renders "Only the first N of M connections were
checked" when `complete` is false, and shows the "all conform" line only when it is true.
`conformance.spec.ts` covers a page with `total` 150.

**Where it recurs.** Any "none", "all", "0" or "everything is fine" message built from a list read
with a `limit`: summaries named from `BOARD_CONNECTIONS`, the audit support view over loaded rows
(it says so), member or invite counts from a page, "unused" or "unhealthy" scans. Check that the
code reads the response's `total` (or `hasMore`) before reporting an absence, or that it pages to
the end.

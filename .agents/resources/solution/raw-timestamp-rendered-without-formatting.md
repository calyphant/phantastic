---
name: raw-timestamp-rendered-without-formatting
description: A component interpolates a raw ISO timestamp string (e.g. "2026-07-04T09:18:12.013426+00:00") directly into UI text instead of formatting it, because there's no shared date-formatting utility to reach for.
tags: timestamp, date, iso, format, tolocalestring, display, ui
---

## Symptom

The UI shows a raw ISO 8601 string where a human-readable date/time belongs,
e.g. `applied 2026-07-04T09:18:12.013426+00:00` instead of something like
`applied Jul 4, 2026, 09:18 AM`.

## Root cause

There is no shared date-formatting utility in this codebase (no
`$lib/utils/date.ts` or similar). Every component that needs to render a
timestamp either remembers to write its own local `toLocaleString(...)`
helper, or — as here — just interpolates the raw field straight from the API
response (`{migration.applied_at}`) because that's the path of least
resistance and there's nothing to import instead.

## Fix

Add a local `formatTimestamp(iso: string | null | undefined): string`
function in the component (guard `null`/invalid dates, return the raw string
as a last-resort fallback rather than throwing), and use
`date.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })`
— this matches the convention already used in
`MigrationPromotionRunStatusPanel.svelte`. Keep the raw ISO value on the
`<time datetime="...">` attribute for machine-readability; only the visible
text should be formatted.

## Where it recurs

Grep for a field name ending in `_at` (`applied_at`, `created_at`,
`expires_at`, `rolled_back_at`, …) interpolated directly into a template
(`{row.some_at}`) without a surrounding `new Date(...)`/`toLocaleString(...)`
call nearby. `MigrationApprovalWidget.svelte` already does this correctly
inline (`new Date(data.expires_at).toLocaleString()`) — same fix, no local
named helper needed for a single use site.

Worth revisiting as a real fix rather than a repeated workaround: extracting
one shared `formatTimestamp` into `$lib/utils/` so new components have
something to import instead of re-deriving (or forgetting) this each time.

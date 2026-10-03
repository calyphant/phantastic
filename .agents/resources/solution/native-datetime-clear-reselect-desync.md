---
name: native-datetime-clear-reselect-desync
description: clearing a controlled date/time/datetime-local input to NULL breaks reselecting a value → one-way value binding desyncs from the DOM property
tags: datetime-local, date input, time input, reselect, NULL, clear, controlled input, value sync, picker, svelte
---

- **Symptom** — In the user's words: "when I enter null, I can[n't] reselect time". A native `<input type="date|time|datetime-local">` driven by one-way `value={...}` plus `oninput` accepts a programmatic clear to `""` (NULL), but the next picker interaction doesn't stick — the field can't be re-armed from NULL.
- **Root cause** — One-way value binding leaves the DOM *property* vs *attribute* desynced after the programmatic clear, so the browser doesn't treat the next picker selection as a fresh change and no usable input event/value round-trips back into state. The defect only appears on the clear → reselect path, never on first pick, so it reads as "the picker broke" rather than a binding bug.
- **Fix** — Don't drive native pickers with one-way `value` + manual write-back. Replace with an explicit selection-state component: parse the stored string into parts once, keep `parts` as the single source of truth, and have every picker gesture (day, month, time unit, Now) *commit* a freshly formatted backend string — with NULL as an explicit `null` state, never an empty string round-tripped through the DOM. (See `TemporalField.svelte` + `parseTemporalParts`/`formatTemporalParts` in `src/lib/utils/temporal-columns.ts`.) Key the component per row/column so stale selection state can't leak across rows.
- **Where it recurs** — Any controlled native picker input (`date`, `time`, `datetime-local`, `color`, `range`) that is ever cleared programmatically. If a "can't reselect after clear" report arrives, check the binding direction before touching the picker logic.

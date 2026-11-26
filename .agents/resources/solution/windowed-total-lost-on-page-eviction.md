---
name: windowed-total-lost-on-page-eviction
description: sparse grid jumps back to the top and shows a skeleton mid-scroll → its total was derived only from held pages, and eviction dropped every page that carried it
tags: virtual, window, eviction, total, createQueries, scroll reset, unmount, tanstack, grid, C28
---

**Symptom.** Scrolling far down a 100,000-row grid, the grid flashed a loading skeleton and came back at the top: `scrollTop` 0, `clientHeight` 0 on a stale scroll element, and the window asking for pages 0 and 1 again. Page 100,000 never drew.

**Root cause.** `createRowsWindow` (`src/lib/features/tables/rows-window.svelte.ts`) derived `total` from whichever held page had data. A fast scroll replaced every held page at once: the old pages were evicted (removed from the cache) and the new ones were still pending, so for a tick no held page had data and `total` became `null`. The grid reads `total === null` as "loading", unmounts the `DataTable`, and remounts it with a fresh scroll element at the top, which then asks for the first pages.

**Fix.** Keep the last known total in state (`knownTotal`) and fall back to it when no held page has data; clear it only when the shape (filters, sort, table) changes, since only then is the old total wrong. A value that drives whether a stateful child is mounted must not depend on cache entries the same component evicts.

**Where it recurs.** Any derived "loaded or not" flag computed from a bounded cache window (infinite lists that drop old pages, LRU-held query sets): check what the flag reads while the window is fully replaced, and keep the last answer until the key changes. Covered by `grid-read.svelte.spec.ts`.

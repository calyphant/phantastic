---
name: virtualizer-scroll-container-without-inline-height
description: a virtualised grid renders every row and freezes the tab in Vitest browser tests → class-only overflow-auto/max-h-* isn't loaded in isolated component tests, so TanStack Virtual measures the full tbody height and mounts all 50k rows
tags: virtual, tanstack, svelte-virtual, vitest browser, freeze, hang, overflow, max-height, tailwind, ResultsGrid, DataTable, C28
---

**Symptom.** Rendering `ResultsGrid.svelte` with 50,000 rows in a Vitest browser spec (`*.svelte.spec.ts`) hangs Chromium until the runner times out (469s on a 15s test timeout). With 200 rows, the test finishes quickly and fails with `expected 200 to be less than 100` for `document.querySelectorAll("tbody tr").length`.

**Root cause.** `vite.config.ts` does not import `src/routes/layout.css` in the `client` Vitest project's `setupFiles`. When a virtualised scroll container relies solely on Tailwind classes (`overflow-auto max-h-96`), computed styles fall back to `overflow: visible; max-height: none`. TanStack Virtual's `observeElementRect` then measures the expanded `tbody` height (`rows.length * rowHeight`, e.g. `1,600,000px` for 50k rows) as the visible viewport and mounts every single `<tr>` synchronously, locking up the browser thread.

**Fix.** Set inline `style:overflow="auto"` and `style:max-height="24rem"` (matching `DataTable.svelte`'s `style:overflow="auto"` and `style:height={height}`) on the bound scroll element so the viewport stays bounded with or without Tailwind CSS loaded:

```svelte
<div
  bind:this={scrollEl}
  class="relative min-h-0 max-h-96 flex-1 overflow-auto rounded-md border"
  style:overflow="auto"
  style:max-height="24rem"
  role="region"
  aria-label={m.query_results_tab()}
>
```

**Where it recurs.** Any new virtualised list, log viewer, or grid built on `createRowVirtualizer` (`src/lib/components/data-table/virtual.svelte.ts`).

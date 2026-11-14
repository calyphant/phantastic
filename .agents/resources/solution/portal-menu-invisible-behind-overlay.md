---
name: portal-menu-invisible-behind-overlay
description: dropdown trigger works and clicks register but no menu visibly appears → portaled menu renders under a higher-z overlay
tags: portal, dropdown, select, combobox, popover, z-index, invisible menu, drawer, modal, bits-ui, shadcn
---

- **Symptom** — In the user's words: clicking the month/year dropdown "seems as a layer is on top" — the trigger responds and "random click was clicking but not visually appearing". No console error; the menu is open in the DOM, just not visible.
- **Root cause** — shadcn/bits `Select.Content` (and `Combobox`/`Popover` content) portals to `<body>` with a default `z-50` (tailwind = 50). The row drawer sits at `z-index: 500` and modal backdrops at `400` (see `--z-*` in `src/routes/layout.css`), so the menu opens *behind* the overlay that spawned it. Reading the picker component once never reveals this — the stacking conflict lives in a different file's CSS.
- **Fix** — Override the content layer where the picker is used, e.g. `<Select.Content class="z-[700] max-h-60">`. `tailwind-merge` (via `cn()`) keeps `z-[700]` over the default `z-50`; pick a value above the highest overlay in that context but below toasts (`9999`). Cap height too — uncontained long lists (years, minutes) are the follow-up complaint on the same menu.
- **Where it recurs** — Any portaled menu inside `RowDrawer` (500), `.modal-backdrop` (400), or future overlays. Before debugging an "invisible but interactive" menu, compare the portal content's z against the `--z-*` scale in `src/routes/layout.css`. Custom portal panels (see `SearchSelect.svelte`) must set the same elevated z explicitly.

---
name: portal-menu-invisible-behind-overlay
description: a dropdown opens but no menu appears, or a sticky header stays on top of an open drawer or sheet → a primitive's raw z-50 sits on a different stacking scale from the app's --z-* layers
tags: portal, dropdown, select, combobox, popover, sheet, drawer, dialog, header, z-index, invisible menu, layer, bits-ui, shadcn
---

- **Symptom** — Two faces of one cause. (1) In the user's words: clicking the month/year dropdown "seems as a layer is on top"; the trigger responds and "random click was clicking but not visually appearing". No console error; the menu is open in the DOM, just not visible. (2) The sidebar drawer opens below 1024 px, but the app's sticky header stays above it and covers the drawer's own heading, and stays clickable while the drawer is modal.
- **Root cause** — shadcn-svelte primitives ship a raw `z-50` on every portaled surface (dialog, sheet and alert-dialog backdrops and panels, popover, select, menus, tooltip), while the app layers its own chrome with the `--z-*` scale in `src/routes/layout.css` (`sticky 200`, `overlay 300`, `modal 400`, ...). Two scales never agree: a menu at 50 opens under a modal at 400, and a header at 200 sits over a sheet at 50. Reading either component alone never shows it; the conflict lives between files.
- **Fix** — Put the primitives on the scale, once, instead of overriding z where each one is used (the old fix here, `class="z-[700]"` per call site, had to be repeated by every caller and drifted):
  - backdrops `z-(--z-overlay)`, dialog, sheet and alert-dialog panels `z-(--z-modal)`;
  - popover, select, dropdown, context and hover-card content `z-(--z-dropdown)`, which sits above `modal` (450) because a portaled menu may open from inside a modal, and only one is open at a time;
  - tooltips `z-(--z-tooltip)`; app chrome stays below `overlay` (the header at `z-(--z-sticky)`).
  - `src/lib/components/ui/z-layers.spec.ts` fails on any raw `z-50` or higher, or an arbitrary `z-[n]`, in `src/lib` and `src/routes`.
- **Where it recurs** — A newly added shadcn primitive (it arrives with `z-50`: run `z-layers.spec.ts` after `shadcn add`), a custom portal panel, or a new fixed or sticky bar. Before debugging an "invisible but interactive" surface or chrome that covers a modal, compare every involved element's layer against the `--z-*` scale.

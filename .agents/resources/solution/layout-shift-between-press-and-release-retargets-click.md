---
name: layout-shift-between-press-and-release-retargets-click
description: a click on a header does nothing in a browser spec run with other files, but works alone → focus on mousedown filled a bar above it, the bar grew a line without the stylesheet, and the release landed on another element, so the click went to their common ancestor
tags: click, mousedown, mouseup, pointerup, focus, layout shift, retarget, browser spec, stylesheet, vitest browser, sort, header, formula bar
---

**Symptom.** `grid-read.svelte.spec.ts` clicked a column header to sort and `state.sort` stayed
`null`. The file passed alone and failed in the full `vitest --run`. A capture listener showed
`pointerdown` and `mousedown` on the header, then `pointerup` on the formula bar's `fx` cell and
`click` on the grid frame: the header had moved 18px down between press and release.

**Root cause.** `mousedown` focuses the header, the focus moves the active cell, and the
formula bar's name box goes from empty to "label". In the full run the spec page had no
stylesheet, so the bar's `h-8 flex` did nothing: its divs stacked as blocks and the filled name
box added a text line, pushing the grid down. The browser sends `click` to the nearest common
ancestor of the press and release targets, so no header handler ran. With the stylesheet the
bar is a fixed 32px row and nothing moves, which is why the page looked fine.

**Fix.** Anything above the grid whose content changes on focus keeps its geometry inline, the
way the grid's scroll and row geometry already is: the formula bar sets `display: flex`,
`height: 32px` and `overflow: hidden` with `style:` directives (`features/tables/grid/Grid.svelte`).

**Where it recurs.** Any element above a click target whose content changes on `focus` or
`pointerdown` (a status line, a name box, a hint that appears on focus). Check it with a capture
listener for `pointerdown`, `pointerup` and `click` that logs each target and the target's
`getBoundingClientRect()`: a moved rect between down and up is this pattern.

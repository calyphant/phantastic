---
name: sticky-headers-see-through-gaps-and-collision
description: rows scroll visibly through gaps above stuck headers and column-head rows collide with section bars because sticky offsets inside a padded scroll container are not exact
tags: sticky, position sticky, thead, table header, scroll container, padding, gap, z-index, css, collapsible
---

## Symptom

User report, verbatim: "the tables are scrolling the nodes/edge away and
are visibly passing under the table head as if the table is floating with
a lil gap at the top of it" and "the scrolling stuffs are showing as
scrolling past the sections and through the gaps as if the section is
just a banner on top of the scroll." Two visible defects: content shows
through transparent strips around stuck headers, and the column-head row
either freezes mid-gap or slides over/under a neighboring section bar
instead of travelling with its own section.

## Root cause

Two independent mechanisms, both in one scroll container
(`SimulationDetailsModal.svelte` `.insp-body`):

1. **See-through gaps.** Stuck bars had transparent-adjacent surroundings:
   the scroll container's own padding strips (top/side) don't scroll, but
   row content scrolls visibly through them past any stuck element that
   doesn't cover them. A transparent `<h4>` subhead plus body padding
   reads exactly as "rows passing under a floating banner with a margin
   gap". Opacity of the bar alone is not enough — the padding strips
   around it must be covered too.
2. **thead/bar collision.** A sticky `<thead>` at `top: 0` occupies the
   same stuck slot as the sticky section bar above it. Any other fixed
   offset freezes the head row early (leaving a hole rows show through)
   or overlaps the neighboring section. The offset is only ever correct
   when it equals the bar height exactly — which requires the bar height
   to be deterministic, i.e. fixed rather than padding-driven, with the
   label forced single-line so font/zoom settings can't change it.

## Fix

- One variable owns the geometry: `--insp-section-h: 2.5rem` on the
  scroll container. Section bars get exactly that `height` (no vertical
  padding, single-line ellipsis labels), and sectioned tables get
  `thead th { position: sticky; top: var(--insp-section-h); }`. Docking
  is then exact by construction, and later sections paint over earlier
  ones for a clean push-off. Global `border-box` (this repo's reset)
  keeps border-inclusive heights honest; `rem` units keep it zoom-safe.
- Bars go full-bleed into the container padding
  (`margin-inline: -1.125rem; padding-inline: 1.125rem`) with an upward
  `box-shadow: 0 -0.75rem 0 var(--surface)` that paints over the top
  padding strip without changing layout (so the resting gap is
  preserved). Bars `z-index` above theads, theads above rows.
- Collapse via `$state` booleans on buttons (`aria-expanded`), not
  native `<details>`, so collapse survives tab switches and filtering;
  collapsed bars keep the same height class so offsets stay valid.

## Where it recurs

Any scroll container combining sticky group headers with sticky column
heads — inspector tables, timeline lane headers, log viewers. When rows
show through near a stuck header, check (a) transparency of the bar
_and_ of the container padding strips around it, and (b) whether the
stuck offset is derived from the bar's real height or a guess. Verify
the stacked case (two groups stuck at once), the collapsed case, and
200%-zoom for height drift.

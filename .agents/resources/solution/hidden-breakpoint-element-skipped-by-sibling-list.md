---
name: hidden-breakpoint-element-skipped-by-sibling-list
description: an item is missing from a page at some widths → two sections share one list and each assumes the other shows it, but one of them is hidden by a breakpoint
tags: responsive, breakpoint, hidden, slice, dedupe, tailwind, matchMedia, list, layout
---

# An element hidden at one width, and a sibling that skips its item

## Symptom

At desktop width a list looks complete. At a narrow width one item (usually the first) shows nowhere. A test at one viewport passes.

## Root cause

Two sections share one list and each assumes the other renders item 0. The page passes `items.slice(1)` to the second section "because the first already shows the first item", or filters out what is "already featured". The first section is hidden at some widths (`hidden`, `sm:hidden`, `max-lg:hidden`, or a `matchMedia` branch), so the item is dropped by both.

## Fix

Make the element that owns the item visible at every width (put it in the flow below the breakpoint and position it only above), or compute the dedupe from what actually renders. Cover the width in a test: assert the item exists at a phone viewport and at a desktop one.

## Where it recurs

Any `slice(1)`, `filter(not in featured)` or "already shown above" comment next to a component that hides something by breakpoint. Dashboards that show a "latest" card plus a "recent" list are the usual shape.

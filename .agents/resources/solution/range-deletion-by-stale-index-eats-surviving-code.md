---
name: range-deletion-by-stale-index-eats-surviving-code
description: a scripted bulk removal drops a block it was not asked to remove and leaves its body orphaned → ranges deleted by original index after later ranges were already removed
tags: script, deletion, index-shift, e2e, test-removal, range
---

## Symptom

After a script removed named tests from `e2e/migrations.e2e.ts`, the test count
came out one short (20 instead of 21) and the file held an orphaned fragment:
the body of "shows the branches canvas with series status badges" with no
`test(` opener, referencing an undefined `canvas`. The removed test was never
in the script's name list.

## Root cause

The script computed every block as an `(top, end)` range on the ORIGINAL
line numbers, then deleted them with `del out[top:end]` in reverse order,
believing earlier indexes stay valid. They do not stay valid in the way the
code assumed: deleting a later range shrinks the array, so an earlier range
whose `end` reached into the already-deleted region now reaches PAST it.
The diagnostics block's range ended at the canvas test's opener; after the
diagnostics and force-log ranges were deleted, the next earlier range's
`end` landed inside the canvas test's body, eating its opener and first
lines while leaving the rest. The same shape bites any "delete several
ranges by index" loop: reverse order only protects ranges that lie entirely
before every deleted range, and a range ending at a deleted boundary does
not.

## Fix

Remove by set, not by index: collect the line numbers of every range to
remove into one set computed on the original file, then keep the lines
whose index is not in the set. No deletion ever shifts another range,
because no deletion happens while ranges are being applied. Also end each
block where the NEXT block's comment-adjusted top begins, not at its raw
start, so a removed block cannot swallow the next block's leading comment.

## Where it recurs

Any script that deletes, splices, or rewrites several line ranges in one
file — test splitters, codemods, migration scripts. If it deletes by index,
check whether a range's `end` can point into a region an earlier deletion
already removed; if in doubt, build the result from a keep-set instead.

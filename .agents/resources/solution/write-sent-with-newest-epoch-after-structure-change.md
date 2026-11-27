---
name: write-sent-with-newest-epoch-after-structure-change
description: a row write planned on the old structure is accepted after a schema change → the write sent the epoch from the latest `GET .../pk`, so the server's stale-schema check saw a current client
tags: epoch, base_schema_epoch, STALE_SCHEMA, structureChanged, stale, grid, write, D9, C12
---

**Symptom.** The grid showed "The table's structure changed", yet pressing Enter in a cell that was already open (or clicking Undo in the toast, or Confirm in an open bulk edit) wrote the row. No `409 STALE_SCHEMA` came back.

**Root cause.** `grid.epochs` (`src/lib/features/tables/grid/grid-state.svelte.ts`) was derived from the current `pk` query. A socket event refetched `pk`, the epoch moved from 7 to 8, `structureChanged` turned true, and `epochs` moved to 8 as well. The row panel and the delete dialogs checked `structureChanged`. The inline save, Undo and the bulk-edit Confirm did not, and they sent `base_schema_epoch: 8`. The server compares that epoch to its own, so an edit planned on epoch 7 passed as current. The epoch protects nothing when the client always sends the newest epoch it has read.

**Fix.** `epochs` is `null` while `structureChanged` is true, so a write path that misses the guard sends nothing rather than the wrong epoch. Every write path also checks the blocker and `structureChanged` before it sends (`writeRefusal()` in `TableEditor.svelte`, `held` in `BulkEditPanel.svelte`). Covered by `write-gates.svelte.spec.ts`.

**Where it recurs.** Any request that carries a "planned against" version (epochs, `row_version`, an ETag, a migration's base epoch): the version must come from what the person saw when they planned the change, never from a cache that a background refetch can move. Check each path that can send it, not only the main form.
